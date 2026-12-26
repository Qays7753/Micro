/**
 * #37 (أمر المرحلة 2-أ «أساس المالية»): الشاشات ما بتستلم المدخلات
 * الأصلية — تفاصيل الحركة ترجّع حقل inputs = payload المحفوظ (ولسطر
 * تصحيح قديم قبل إصلاح #4: payload.inputs)، والمستحق السابق يُضمّ له
 * الاسم والمبلغ من العمودين لأن حمولته بلا منهما.
 *
 * هذا الملف يثبت نصف الخادم وحلقة القبول كاملة على PostgreSQL حقيقية:
 * «لكل نوع: افتح التعديل واحفظ بدون تغيير ← نفس الأرصدة ونفس المعلومات
 * تماماً» — لكل نوع قابل للتصحيح اليوم:
 *  1. أنشئ العملية بقيم مميزة (مبلغ وتوصيل ونوع دفع ومصدر وصندوق
 *     واسم وتصنيف وملاحظة وتاريخ).
 *  2. اقرأ التفاصيل: inputs تحمل الحقول المحفوظة نفسها (لا نصوص العرض
 *     ولا أعمدة مختزلة — المصروف amount_minor فيه الإجمالي، وinputs.amountFils
 *     المبلغ وحده: جذر #36).
 *  3. صحّح بها كما ترسلها الشاشة فعلاً (ما ترسله كل شاشة في correct=
 *     mode) — ثم: الأرصدة كما كانت بالضبط (لكل صندوق وAR/AP/PRE)،
 *     وinputs النسخة الجديدة تطابق القديمة، وINV-1/INV-2 بعدها.
 *
 * ما يبقى 2-ج لا يُختبر هنا: نموذج «مستحق سابق» (#5) وتصحيح تحصيل أو
 * سداد «مستحق سابق» (#6) — للمستحق السابق يُثبت حقل inputs (الاسم
 * والمبلغ من العمودين) بلا حلقة تصحيح.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  fileSqlUrl,
  ledgerState,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { readOperationDetails } from "../application/manage/operationDetails.ts";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

const AMMAN_TODAY = "2026-12-26";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function newProject(boxes: SetupBoxSlot[]) {
  const projectId = crypto.randomUUID();
  const owner = `m237-owner-${Math.random().toString(36).slice(2, 10)}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

type Ctx = { projectId: string; owner: string };

/** لقطة الأرصدة: كل صندوق + حسابات AR/AP/PRE — للتطابق قبل/بعد. */
async function balanceSnapshot(
  sql: postgres.Sql,
  projectId: string,
): Promise<{ boxes: Record<string, number>; accounts: Record<string, number> }> {
  const boxes = (await sql`
    SELECT k.kind, COALESCE(SUM(p.delta_minor), 0)::bigint AS total
    FROM ledger_posting p
    JOIN box k ON k.id = p.ref_id AND k.project_id = p.project_id
    WHERE p.project_id = ${projectId} AND p.account = 'BOX'
    GROUP BY k.kind`) as Array<{ kind: string; total: string | number }>;
  const accounts = (await sql`
    SELECT account, COALESCE(SUM(delta_minor), 0)::bigint AS total
    FROM ledger_posting WHERE project_id = ${projectId} AND account IN ('AR', 'AP', 'PRE')
    GROUP BY account`) as Array<{ account: string; total: string | number }>;
  return {
    boxes: Object.fromEntries(boxes.map(row => [String(row.kind), Number(row.total)])),
    accounts: Object.fromEntries(accounts.map(row => [String(row.account), Number(row.total)])),
  };
}

/** حلقة القبول: إنشاء ← قراءة inputs ← تصحيح بما ترسله الشاشة ←
 * أرصدة كما كانت وinputs الجديدة تطابق القديمة وINV-1/INV-2. */
async function roundTrip(
  ctx: Ctx,
  options: {
    label: string;
    /** ينشئ العملية ويعيد معرّفها. */
    create: (sql: postgres.Sql) => Promise<string>;
    /** تحقق من inputs المقروءة (قبل التصحيح). */
    expectInputs: (inputs: Record<string, unknown>) => void;
    /** مدخلات التصحيح كما تبنيها الشاشة من inputs المقروءة. */
    correctInputs: (inputs: Record<string, unknown>) => Record<string, unknown>;
    /** ما تراه الشاشة فعلاً (الافتراضي inputs نفسها) — سطر التصحيح قبل
     * إصلاح #4 يخزن ما أُرسل حرفياً: بلا توصيل صفر ولا الاسم المحقون،
     * فالمساواة على إسقاط الشاشة لا على البايتات. */
    formView?: (details: Awaited<ReturnType<typeof readOperationDetails>>) => unknown;
  },
): Promise<void> {
  await withSql(async sql => {
    const operationId = await options.create(sql);
    const before = await readOperationDetails(sql, ctx.projectId, operationId, AMMAN_TODAY);
    expect(before.inputs, `${options.label}: حقل inputs موجود`).not.toBeNull();
    options.expectInputs(before.inputs!);
    const balances = await balanceSnapshot(sql, ctx.projectId);

    /* التصحيح بما ترسله الشاشة (R-25: مفتاح جديد لكل محاولة). */
    const outcome = await runPlan(sql, () =>
      planCorrect({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: `m237-correct-${Math.random().toString(36).slice(2, 10)}`,
        today: AMMAN_TODAY,
        operationId,
        inputs: options.correctInputs(before.inputs!),
      }),
    );
    const newId = resultOf(outcome, "applied").operationId;

    /* نفس الأرصدة بالضبط — الحفظ بلا تغيير لا يغيّر شيئاً. */
    expect(await balanceSnapshot(sql, ctx.projectId), `${options.label}: الأرصدة كما كانت`).toEqual(balances);
    /* نفس المعلومات: ما تراه الشاشة من النسخة الجديدة كما كان. */
    const view =
      options.formView ?? ((details: Awaited<ReturnType<typeof readOperationDetails>>) => details.inputs);
    const after = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
    expect(view(after), `${options.label}: معلومات النسخة الجديدة كما كانت`).toEqual(view(before));
    await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
  });
}

/** طلب مسلَّم باسم وسعر — يفتح خط AR للمتابعة (تحصيل/إعدام). */
async function deliveredSaleWithRemainder(
  sql: postgres.Sql,
  ctx: Ctx,
  priceFils: number,
  customerName: string,
): Promise<string> {
  const created = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `m237-sale-${Math.random().toString(36).slice(2, 10)}`,
      today: AMMAN_TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: priceFils }],
      finalPriceFils: priceFils,
      customerName,
      plannedDeliveryOn: AMMAN_TODAY,
    }),
  );
  const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
  await runPlan(sql, () =>
    planDeliver({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: `m237-deliver-${Math.random().toString(36).slice(2, 10)}`,
      today: AMMAN_TODAY,
      saleId,
    }),
  );
  return saleId;
}

describe("#37 — inputs في تفاصيل الحركة والحفظ بلا تغيير لا يغيّر شيئاً", () => {
  it(
    "مصروف جزئي بمصدر المال الشخصي وتوصيل وتصنيف ومورد وملاحظة (#9/#36): inputs بالمبلغ وحده والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "مصروف جزئي",
        create: async sql =>
          resultOf(
            await runPlan(sql, () =>
              planExpense({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-exp-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                amountFils: 10_000,
                deliveryCostFils: 2_000,
                category: "gas",
                payment: { type: "partial", paidFils: 5_000 },
                source: "personal",
                supplierName: "أحمد",
                effectiveOn: AMMAN_TODAY,
                note: "ملاحظة المصروف",
              }),
            ),
            "applied",
          ).operationId,
        expectInputs: inputs => {
          /* #36: المبلغ 10 لا الإجمالي 12 — التوصيل 2 وحده. */
          expect(inputs.amountFils).toBe(10_000);
          expect(inputs.deliveryCostFils).toBe(2_000);
          /* #9: نوع الدفع والمدفوع والمصدر والمورد والتصنيف مفتاحاً. */
          expect(inputs.payment).toEqual({ type: "partial", paidFils: 5_000 });
          expect(inputs.source).toBe("personal");
          expect(inputs.supplierName).toBe("أحمد");
          expect(inputs.category).toBe("gas");
          expect(inputs.effectiveOn).toBe(AMMAN_TODAY);
          expect(inputs.note).toBe("ملاحظة المصروف");
        },
        correctInputs: inputs => ({
          amountFils: inputs.amountFils,
          category: inputs.category,
          deliveryCostFils: inputs.deliveryCostFils,
          payment: inputs.payment,
          supplierName: inputs.supplierName,
          source: inputs.source,
          effectiveOn: inputs.effectiveOn,
          note: inputs.note,
        }),
      });
    },
  );

  it(
    "مصروف مدفوع كاملاً ومصروف آجل (كل نوع دفع — #9): inputs بنوع الدفع والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      for (const payment of [{ type: "full" } as const, { type: "credit" } as const]) {
        const ctx = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
        await roundTrip(ctx, {
          label: `مصروف ${payment.type}`,
          create: async sql =>
            resultOf(
              await runPlan(sql, () =>
                planExpense({
                  projectId: ctx.projectId,
                  createdByAccountId: ctx.owner,
                  requestId: `m237-exp-${Math.random().toString(36).slice(2, 10)}`,
                  today: AMMAN_TODAY,
                  amountFils: 7_000,
                  category: "transport",
                  payment,
                  ...(payment.type === "full" ? { source: "cash" } : { supplierName: "مؤسسة النقل" }),
                  effectiveOn: AMMAN_TODAY,
                }),
              ),
              "applied",
            ).operationId,
          expectInputs: inputs => {
            expect(inputs.payment).toEqual(payment);
            expect(inputs.category).toBe("transport");
            if (payment.type === "credit") expect(inputs.supplierName).toBe("مؤسسة النقل");
          },
          correctInputs: inputs => ({
            amountFils: inputs.amountFils,
            category: inputs.category,
            payment: inputs.payment,
            ...(inputs.supplierName === undefined ? {} : { supplierName: inputs.supplierName }),
            ...(inputs.source === undefined ? {} : { source: inputs.source }),
            effectiveOn: inputs.effectiveOn,
          }),
          /* حقل التوصيل: غيابه = صفر — الشاشة تفرغه في الحالتين. */
          formView: details => ({
            ...(details.inputs ?? {}),
            deliveryCostFils: details.inputs?.deliveryCostFils ?? 0,
          }),
        });
      }
    },
  );

  it(
    "مستحق سابق: inputs يضم الاسم والمبلغ من العمودين (نموذجه #5 يبقى 2-ج)",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
      await withSql(async sql => {
        const operationId = resultOf(
          await runPlan(sql, () =>
            planAddPriorBalance({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-prior-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              direction: "to_me",
              counterpartyName: "سامي",
              amountFils: 100_000,
            }),
          ),
          "applied",
        ).operationId;
        const details = await readOperationDetails(sql, ctx.projectId, operationId, AMMAN_TODAY);
        expect(details.inputs).not.toBeNull();
        /* الحمولة المحفوظة {direction, originOn} بلا اسم ولا مبلغ —
         * يضمّهما #37 من العمودين فتعبّئهما الشاشة. */
        expect(details.inputs!.direction).toBe("to_me");
        expect(details.inputs!.counterpartyName).toBe("سامي");
        expect(details.inputs!.amountFils).toBe(100_000);
        await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
      });
    },
  );

  it(
    "تحصيل من النقد وآخر حركة من الحساب (#10): inputs.box = النقد والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "تحصيل",
        create: async sql => {
          await deliveredSaleWithRemainder(sql, ctx, 100_000, "سامي");
          const collectId = resultOf(
            await runPlan(sql, () =>
              planCollect({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-collect-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                amountFils: 40_000,
                box: "cash",
                counterpartyName: "سامي",
                effectiveOn: AMMAN_TODAY,
                note: "تحصيل أول",
              }),
            ),
            "applied",
          ).operationId;
          /* آخر حركة من الحساب — حتى يثبت أن التعديل لا يأخذ آخر صندوق
           * بل صندوق الحركة نفسها من inputs (#10). */
          await runPlan(sql, () =>
            planOwnerDeposit({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-dep-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              amountFils: 20_000,
              box: "account",
              source: { type: "personal" },
              effectiveOn: AMMAN_TODAY,
            }),
          );
          return collectId;
        },
        expectInputs: inputs => {
          expect(inputs.box).toBe("cash");
          expect(inputs.amountFils).toBe(40_000);
          expect(inputs.counterpartyName).toBe("سامي");
          expect(inputs.note).toBe("تحصيل أول");
        },
        /* كما ترسلها الشاشة: المبلغ والصندوق والتاريخ والملاحظة — الاسم
         * يحقنه الخادم من الأصل. */
        correctInputs: inputs => ({
          amountFils: inputs.amountFils,
          box: inputs.box,
          effectiveOn: inputs.effectiveOn,
          note: inputs.note,
        }),
        /* حقول الشاشة وحدها: المبلغ والصندوق والتاريخ والملاحظة والاسم —
         * من inputs أولاً وإلا عمود الاسم (سطر تصحيح قبل #4 لا يكرر
         * الاسم؛ وبعده يحقن الخادم balanceLineId للهدف نفسه — الشاشة
         * تتجاهله فلا يدخل المقارنة). */
        formView: details => ({
          amountFils: details.inputs?.amountFils,
          box: details.inputs?.box,
          effectiveOn: details.inputs?.effectiveOn,
          note: details.inputs?.note,
          counterpartyName: details.inputs?.counterpartyName ?? details.name,
        }),
      });
    },
  );

  it(
    "سداد من الحساب على التزام سابق: inputs بالصندوق والاسم والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "سداد",
        create: async sql => {
          await runPlan(sql, () =>
            planAddPriorBalance({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-prior-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              direction: "by_me",
              counterpartyName: "مؤسسة الكهرباء",
              amountFils: 50_000,
            }),
          );
          return resultOf(
            await runPlan(sql, () =>
              planPay({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-pay-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                amountFils: 50_000,
                box: "account",
                counterpartyName: "مؤسسة الكهرباء",
                effectiveOn: AMMAN_TODAY,
              }),
            ),
            "applied",
          ).operationId;
        },
        expectInputs: inputs => {
          expect(inputs.box).toBe("account");
          expect(inputs.amountFils).toBe(50_000);
          expect(inputs.counterpartyName).toBe("مؤسسة الكهرباء");
        },
        correctInputs: inputs => ({
          amountFils: inputs.amountFils,
          box: inputs.box,
          effectiveOn: inputs.effectiveOn,
        }),
        /* كالتحصيل: حقول الشاشة وحدها والاسم من inputs أو من العمود. */
        formView: details => ({
          amountFils: details.inputs?.amountFils,
          box: details.inputs?.box,
          effectiveOn: details.inputs?.effectiveOn,
          note: details.inputs?.note,
          counterpartyName: details.inputs?.counterpartyName ?? details.name,
        }),
      });
    },
  );

  it(
    "إيداع قرض باسم وسحب شخصي (#10): inputs بالمصدر/النوع والاسم والصندوق والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "إيداع قرض",
        create: async sql =>
          resultOf(
            await runPlan(sql, () =>
              planOwnerDeposit({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-dep-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                amountFils: 30_000,
                box: "cash",
                source: { type: "borrowed", name: "خالد" },
                effectiveOn: AMMAN_TODAY,
                note: "قرض من خالد",
              }),
            ),
            "applied",
          ).operationId,
        expectInputs: inputs => {
          expect(inputs.box).toBe("cash");
          expect(inputs.source).toEqual({ type: "borrowed", name: "خالد" });
          expect(inputs.note).toBe("قرض من خالد");
        },
        correctInputs: inputs => ({
          amountFils: inputs.amountFils,
          box: inputs.box,
          source: inputs.source,
          effectiveOn: inputs.effectiveOn,
          note: inputs.note,
        }),
      });
      await roundTrip(ctx, {
        label: "سحب شخصي",
        create: async sql =>
          resultOf(
            await runPlan(sql, () =>
              planOwnerWithdrawal({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-wd-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                amountFils: 8_000,
                box: "account",
                type: { type: "personal" },
                effectiveOn: AMMAN_TODAY,
              }),
            ),
            "applied",
          ).operationId,
        expectInputs: inputs => {
          expect(inputs.box).toBe("account");
          expect(inputs.type).toEqual({ type: "personal" });
        },
        correctInputs: inputs => ({
          amountFils: inputs.amountFils,
          box: inputs.box,
          type: inputs.type,
          effectiveOn: inputs.effectiveOn,
        }),
      });
    },
  );

  it(
    "تحويل من الحساب إلى النقد ثم العكس (#38): inputs بالاتجاهين والحفظ بلا تغيير يبقي الرصيدين",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      for (const direction of [
        { fromBox: "account", toBox: "cash" } as const,
        { fromBox: "cash", toBox: "account" } as const,
      ]) {
        await roundTrip(ctx, {
          label: `تحويل ${direction.fromBox}→${direction.toBox}`,
          create: async sql =>
            resultOf(
              await runPlan(sql, () =>
                planTransfer({
                  projectId: ctx.projectId,
                  createdByAccountId: ctx.owner,
                  requestId: `m237-tr-${Math.random().toString(36).slice(2, 10)}`,
                  today: AMMAN_TODAY,
                  fromBox: direction.fromBox,
                  toBox: direction.toBox,
                  amountFils: 15_000,
                  effectiveOn: AMMAN_TODAY,
                }),
              ),
              "applied",
            ).operationId,
          expectInputs: inputs => {
            /* #38: الاتجاه من inputs لا من صندوق أول قيد (LIMIT 1
             * على قيدين قد يعكسه). */
            expect(inputs.fromBox).toBe(direction.fromBox);
            expect(inputs.toBox).toBe(direction.toBox);
            expect(inputs.amountFils).toBe(15_000);
          },
          correctInputs: inputs => ({
            fromBox: inputs.fromBox,
            toBox: inputs.toBox,
            amountFils: inputs.amountFils,
            effectiveOn: inputs.effectiveOn,
          }),
        });
      }
    },
  );

  it(
    "دفعة مقدمة على طلب مفتوح (#10): inputs بالصندوق والتاريخ والحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "دفعة مقدمة",
        create: async sql => {
          const created = await runPlan(sql, () =>
            planSaleCreate({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-sale-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 80_000 }],
              finalPriceFils: 80_000,
              customerName: "ليلى",
              plannedDeliveryOn: "2026-12-30",
            }),
          );
          const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
          return resultOf(
            await runPlan(sql, () =>
              planPrepayment({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-prepay-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                saleId,
                amountFils: 20_000,
                box: "cash",
                effectiveOn: AMMAN_TODAY,
              }),
            ),
            "applied",
          ).operationId;
        },
        expectInputs: inputs => {
          expect(inputs.box).toBe("cash");
          expect(inputs.amountFils).toBe(20_000);
          expect(typeof inputs.saleId).toBe("string");
        },
        correctInputs: inputs => ({
          saleId: inputs.saleId,
          amountFils: inputs.amountFils,
          box: inputs.box,
          effectiveOn: inputs.effectiveOn,
        }),
      });
    },
  );

  it("توصيل طلب مدفوع من الحساب (#10): inputs بالمصدر والحفظ بلا تغيير", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await roundTrip(ctx, {
      label: "تكلفة توصيل",
      create: async sql => {
        const saleId = await deliveredSaleWithRemainder(sql, ctx, 60_000, "نور");
        return resultOf(
          await runPlan(sql, () =>
            planSaleDeliveryCost({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-dcost-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              saleId,
              amountFils: 3_000,
              source: "account",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;
      },
      expectInputs: inputs => {
        expect(inputs.source).toBe("account");
        expect(inputs.amountFils).toBe(3_000);
        expect(typeof inputs.saleId).toBe("string");
      },
      correctInputs: inputs => ({
        saleId: inputs.saleId,
        amountFils: inputs.amountFils,
        source: inputs.source,
        effectiveOn: inputs.effectiveOn,
      }),
    });
  });

  it(
    "مرتجع برد فوري إلى النقد (طريقة الرد من inputs — #10): الحفظ بلا تغيير",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await roundTrip(ctx, {
        label: "مرتجع برد فوري",
        create: async sql => {
          const saleId = await deliveredSaleWithRemainder(sql, ctx, 90_000, "هند");
          return resultOf(
            await runPlan(sql, () =>
              planReturn({
                projectId: ctx.projectId,
                createdByAccountId: ctx.owner,
                requestId: `m237-ret-${Math.random().toString(36).slice(2, 10)}`,
                today: AMMAN_TODAY,
                saleId,
                amountFils: 10_000,
                refund: { mode: "now", box: "cash" },
                effectiveOn: AMMAN_TODAY,
              }),
            ),
            "applied",
          ).operationId;
        },
        expectInputs: inputs => {
          /* طريقة الرد محفوظة في inputs — الشاشة تتعبّى منها. */
          expect(inputs.refund).toEqual({ mode: "now", box: "cash" });
          expect(inputs.amountFils).toBe(10_000);
          expect(typeof inputs.saleId).toBe("string");
        },
        correctInputs: inputs => ({
          saleId: inputs.saleId,
          amountFils: inputs.amountFils,
          refund: inputs.refund,
          effectiveOn: inputs.effectiveOn,
        }),
      });
    },
  );

  it("إعدام باقي خط مفتوح: inputs بالمبلغ والحفظ بلا تغيير", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await roundTrip(ctx, {
      label: "إعدام",
      create: async sql => {
        await deliveredSaleWithRemainder(sql, ctx, 70_000, "رامي");
        const lines = (await sql`
            SELECT l.id FROM balance_line l
            WHERE l.project_id = ${ctx.projectId} AND l.direction = 'to_me' LIMIT 1`) as Array<{
          id: string;
        }>;
        return resultOf(
          await runPlan(sql, () =>
            planWriteOff({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m237-wo-${Math.random().toString(36).slice(2, 10)}`,
              today: AMMAN_TODAY,
              balanceLineId: String(lines[0]!.id),
              amountFils: 5_000,
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;
      },
      expectInputs: inputs => {
        expect(inputs.amountFils).toBe(5_000);
        expect(typeof inputs.balanceLineId).toBe("string");
      },
      /* كما ترسلها شاشة الإعدام: المبلغ وحده — الخط يحقنه الخادم. */
      correctInputs: inputs => ({ amountFils: inputs.amountFils }),
      /* الشاشة تعرض المبلغ وحده — الخط يبقى مربوطاً بالأصل. */
      formView: details => ({ amountFils: details.inputs?.amountFils }),
    });
  });
});
