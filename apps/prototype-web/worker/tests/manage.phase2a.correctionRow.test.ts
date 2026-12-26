/**
 * #4 (أمر المرحلة 2-أ «أساس المالية» — مع #50): تعديل أي حركة بيحفظ
 * سطرها بمعلومات قديمة — سطر operation للتصحيح كان يُكتب قبل حساب
 * العملية الجديدة فيأخذ صندوق وسطر واسم وتصنيف الأصل، بلا ملاحظة ولا
 * تكلفة توصيل، وحمولته {operationId, inputs} لا مدخلات العملية الفرعية.
 *
 * الإصلاح كما في الأمر: بعد اشتغال revisionEntries (داخل المعاملة
 * نفسها) يُحدَّث سطر التصحيح من subPlan.write: box_id, sale_id,
 * balance_line_id, counterparty_name, category, note, amount_minor,
 * delivery_cost_minor, effective_on, payload (الحمولة = مدخلات العملية
 * الفرعية؛ والربط بالأصل محفوظ بعمود corrects_operation_id) — وتُرفع نسخ
 * قيم الأصل.
 *
 * القبول: على الخادم لكل نوع يقبل التصحيح اليوم: عدّل كل حقل وتأكد أن
 * السجل والتفاصيل تعرض الجديد و«النسخ السابقة» القديم. والقبول الإضافي
 * (رابط موعد الدفع): مصروف أغلق موعد دفع عُدّل مرتين متتاليتين — الموعد
 * يبقى مدفوعاً ومرتبطاً بآخر نسخة وبمبلغها (قبل #4 كانت حمولة سطر
 * التصحيح {operationId, inputs} فتضيع الإشارة عند التعديل الثاني وتبقى
 * الدفعة مفتوحة).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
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
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planSaleDeliveryCost } from "../../../../src/domain/manage/operations/saleDeliveryCost.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { createPaymentSchedule } from "../application/manage/paymentSchedules.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

const AMMAN_TODAY = "2026-12-26";
const AMMAN_YESTERDAY = "2026-12-25";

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
  const owner = `m24-owner-${Math.random().toString(36).slice(2, 10)}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

type Ctx = { projectId: string; owner: string };

function rid(prefix: string): string {
  return `m24-${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/** تصحيح عملية بمدخلات جديدة — يعيد معرّف سطر التصحيح (النسخة الحالية). */
async function correct(
  sql: postgres.Sql,
  ctx: Ctx,
  operationId: string,
  inputs: Record<string, unknown>,
): Promise<string> {
  return resultOf(
    await runPlan(sql, () =>
      planCorrect({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: rid("correct"),
        today: AMMAN_TODAY,
        operationId,
        inputs,
      }),
    ),
    "applied",
  ).operationId;
}

/** طلب باسم وسعر (مسلَّم أو مفتوح). */
async function sale(
  sql: postgres.Sql,
  ctx: Ctx,
  priceFils: number,
  customerName: string,
  delivered: boolean,
  plannedDeliveryOn = AMMAN_TODAY,
): Promise<string> {
  const created = await runPlan(sql, () =>
    planSaleCreate({
      projectId: ctx.projectId,
      createdByAccountId: ctx.owner,
      requestId: rid("sale"),
      today: AMMAN_TODAY,
      lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: priceFils }],
      finalPriceFils: priceFils,
      customerName,
      plannedDeliveryOn,
    }),
  );
  const saleId = String((resultOf(created, "applied").data as { saleId: string }).saleId);
  if (delivered) {
    await runPlan(sql, () =>
      planDeliver({
        projectId: ctx.projectId,
        createdByAccountId: ctx.owner,
        requestId: rid("deliver"),
        today: AMMAN_TODAY,
        saleId,
      }),
    );
  }
  return saleId;
}

/** أول خط to_me مفتوح للمشروع (بقية تسليم). */
async function firstOpenLine(sql: postgres.Sql, ctx: Ctx): Promise<string> {
  const rows = (await sql`
    SELECT l.id FROM balance_line l
    LEFT JOIN ledger_posting p ON p.project_id = l.project_id AND p.account = 'AR' AND p.ref_id = l.id
    WHERE l.project_id = ${ctx.projectId} AND l.direction = 'to_me'
    GROUP BY l.id HAVING COALESCE(SUM(p.delta_minor), 0) > 0 LIMIT 1`) as Array<{ id: string }>;
  return String(rows[0]!.id);
}

/** نوع صندوق السطر من عمود box_id نفسه (لا من القيود — سطر التصحيح
 * يحمل قيد عكس الأصل وقيد العملية الجديدة فالاشتقاق بـLIMIT 1 لا يصلح). */
async function boxKindOf(sql: postgres.Sql, ctx: Ctx, operationId: string): Promise<string | null> {
  const rows = (await sql`
    SELECT k.kind FROM operation o JOIN box k ON k.id = o.box_id AND k.project_id = o.project_id
    WHERE o.project_id = ${ctx.projectId} AND o.id = ${operationId}`) as Array<{ kind: string }>;
  return rows[0] === undefined ? null : String(rows[0].kind);
}

/** سطر العملية الخام من القاعدة — الأعمدة نفسها التي يحدثها #4. */
async function rawRow(sql: postgres.Sql, ctx: Ctx, operationId: string): Promise<Record<string, unknown>> {
  const rows = (await sql`
    SELECT o.kind, o.effective_on::text AS effective_on, o.box_id, o.sale_id::text AS sale_id,
           o.balance_line_id::text AS balance_line_id, o.counterparty_name, o.category, o.note,
           o.amount_minor, o.delivery_cost_minor, o.payload
    FROM operation o WHERE o.project_id = ${ctx.projectId} AND o.id = ${operationId}`) as Array<
    Record<string, unknown>
  >;
  return rows[0]!;
}

describe("#4 — سطر التصحيح يحمل معلومات العملية الجديدة (لكل نوع يقبل التصحيح)", () => {
  it(
    "مصروف: تعديل كل حقل — السطر والتفاصيل بالجديد والنسخة السابقة بالقديم",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await withSql(async sql => {
        const original = resultOf(
          await runPlan(sql, () =>
            planExpense({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: rid("exp"),
              today: AMMAN_TODAY,
              amountFils: 10_000,
              category: "gas",
              payment: { type: "full" },
              source: "cash",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;

        const newId = await correct(sql, ctx, original, {
          amountFils: 12_000,
          category: "transport",
          payment: { type: "partial", paidFils: 4_000 },
          source: "personal",
          supplierName: "أحمد",
          effectiveOn: AMMAN_YESTERDAY,
          note: "ملاحظة جديدة",
        });

        /* السطر الخام: الأعمدة الجديدة لا الأصل. */
        const row = await rawRow(sql, ctx, newId);
        expect(row.counterparty_name).toBe("أحمد"); /* كان NULL (الأصل بلا مورد) */
        expect(row.category).toBe("transport"); /* كان gas */
        expect(row.note).toBe("ملاحظة جديدة"); /* كان NULL */
        expect(Number(row.amount_minor)).toBe(12_000); /* كان 10_000 */
        expect(row.effective_on).toBe(AMMAN_YESTERDAY);
        expect(String(row.payload)).toContain('"category":"transport"');

        /* التفاصيل: inputs = مدخلات العملية الفرعية (لا {operationId, inputs}). */
        const details = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
        expect(details.inputs).toMatchObject({
          amountFils: 12_000,
          category: "transport",
          payment: { type: "partial", paidFils: 4_000 },
          source: "personal",
          supplierName: "أحمد",
          note: "ملاحظة جديدة",
        });
        expect((details.inputs as Record<string, unknown>).operationId).toBeUndefined();
        expect(details.category).toBe("transport");
        expect(details.name).toBe("أحمد");
        expect(details.note).toBe("ملاحظة جديدة");

        /* النسخ السابقة: القديم كما كان. */
        expect(details.previousVersions).toHaveLength(1);
        expect(details.previousVersions[0]!.inputs).toMatchObject({
          amountFils: 10_000,
          category: "gas",
        });
        expect(details.previousVersions[0]!.category).toBe("gas");
        await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
      });
    },
  );

  it("تحصيل: تعديل المبلغ والصندوق — السطر بصندوق التحصيل الجديد", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await withSql(async sql => {
      await sale(sql, ctx, 100_000, "سامي", true);
      const original = resultOf(
        await runPlan(sql, () =>
          planCollect({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("col"),
            today: AMMAN_TODAY,
            amountFils: 40_000,
            box: "cash",
            counterpartyName: "سامي",
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;

      const newId = await correct(sql, ctx, original, {
        amountFils: 25_000,
        box: "account",
        effectiveOn: AMMAN_TODAY,
      });

      const details = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
      /* box_id من التحصيل الجديد (الحساب) لا من الأصل (النقد). */
      expect(await boxKindOf(sql, ctx, newId)).toBe("account");
      expect(details.inputs).toMatchObject({ amountFils: 25_000, box: "account" });
      expect((details.inputs as Record<string, unknown>).operationId).toBeUndefined();
      expect(details.previousVersions[0]!.inputs).toMatchObject({ amountFils: 40_000, box: "cash" });
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("سداد على التزام سابق: تعديل المبلغ والصندوق والاسم", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await withSql(async sql => {
      await runPlan(sql, () =>
        planAddPriorBalance({
          projectId: ctx.projectId,
          createdByAccountId: ctx.owner,
          requestId: rid("prior"),
          today: AMMAN_TODAY,
          direction: "by_me",
          counterpartyName: "مؤسسة الكهرباء",
          amountFils: 50_000,
        }),
      );
      const original = resultOf(
        await runPlan(sql, () =>
          planPay({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("pay"),
            today: AMMAN_TODAY,
            amountFils: 50_000,
            box: "account",
            counterpartyName: "مؤسسة الكهرباء",
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;

      const newId = await correct(sql, ctx, original, {
        amountFils: 30_000,
        box: "cash",
        effectiveOn: AMMAN_TODAY,
      });
      const details = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
      expect(await boxKindOf(sql, ctx, newId)).toBe("cash");
      expect(details.inputs).toMatchObject({ amountFils: 30_000, box: "cash" });
      expect((details.inputs as Record<string, unknown>).operationId).toBeUndefined();
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("إيداع وسحب: تعديل النوع والاسم والصندوق — السطر باسم الطرف الجديد", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await withSql(async sql => {
      const deposit = resultOf(
        await runPlan(sql, () =>
          planOwnerDeposit({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("dep"),
            today: AMMAN_TODAY,
            amountFils: 20_000,
            box: "cash",
            source: { type: "personal" },
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;
      const newDeposit = await correct(sql, ctx, deposit, {
        amountFils: 30_000,
        box: "account",
        source: { type: "borrowed", name: "خالد" },
        effectiveOn: AMMAN_TODAY,
        note: "قرض",
      });
      const row = await rawRow(sql, ctx, newDeposit);
      /* counterparty_name من النوع الجديد (سلفة باسم) — كان NULL (شخصي). */
      expect(row.counterparty_name).toBe("خالد");
      expect(row.note).toBe("قرض");
      const depositDetails = await readOperationDetails(sql, ctx.projectId, newDeposit, AMMAN_TODAY);
      expect(await boxKindOf(sql, ctx, newDeposit)).toBe("account");
      expect(depositDetails.variant).toBe("borrowed");
      expect(depositDetails.inputs).toMatchObject({
        amountFils: 30_000,
        box: "account",
        source: { type: "borrowed", name: "خالد" },
      });
      expect((depositDetails.inputs as Record<string, unknown>).operationId).toBeUndefined();

      const withdrawal = resultOf(
        await runPlan(sql, () =>
          planOwnerWithdrawal({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("wd"),
            today: AMMAN_TODAY,
            amountFils: 8_000,
            box: "cash",
            type: { type: "personal" },
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;
      const newWithdrawal = await correct(sql, ctx, withdrawal, {
        amountFils: 9_000,
        box: "cash",
        type: { type: "loan_given", name: "سعيد" },
        effectiveOn: AMMAN_TODAY,
      });
      const wRow = await rawRow(sql, ctx, newWithdrawal);
      expect(wRow.counterparty_name).toBe("سعيد");
      const wDetails = await readOperationDetails(sql, ctx.projectId, newWithdrawal, AMMAN_TODAY);
      expect(wDetails.variant).toBe("loan_given");
      expect((wDetails.inputs as Record<string, unknown>).operationId).toBeUndefined();
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("تحويل: تعديل المبلغ — السجل بالمبلغ الجديد", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await withSql(async sql => {
      const original = resultOf(
        await runPlan(sql, () =>
          planTransfer({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("tr"),
            today: AMMAN_TODAY,
            fromBox: "account",
            toBox: "cash",
            amountFils: 15_000,
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;
      const newId = await correct(sql, ctx, original, {
        fromBox: "account",
        toBox: "cash",
        amountFils: 25_000,
        effectiveOn: AMMAN_TODAY,
      });
      const row = await rawRow(sql, ctx, newId);
      expect(Number(row.amount_minor)).toBe(25_000);
      const details = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
      expect(details.inputs).toMatchObject({ amountFils: 25_000, fromBox: "account", toBox: "cash" });
      expect((details.inputs as Record<string, unknown>).operationId).toBeUndefined();
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it("إعدام: تعديل المبلغ — السطر بالمبلغ الجديد", { timeout: 60_000 }, async () => {
    const ctx = await newProject([
      { kind: "cash", opening: { openingFils: 0 } },
      { kind: "account", opening: { openingFils: 0 } },
    ]);
    await withSql(async sql => {
      await sale(sql, ctx, 70_000, "رامي", true);
      const lineId = await firstOpenLine(sql, ctx);
      const original = resultOf(
        await runPlan(sql, () =>
          planWriteOff({
            projectId: ctx.projectId,
            createdByAccountId: ctx.owner,
            requestId: rid("wo"),
            today: AMMAN_TODAY,
            balanceLineId: lineId,
            amountFils: 5_000,
            effectiveOn: AMMAN_TODAY,
          }),
        ),
        "applied",
      ).operationId;
      const newId = await correct(sql, ctx, original, { amountFils: 3_000 });
      const row = await rawRow(sql, ctx, newId);
      expect(Number(row.amount_minor)).toBe(3_000);
      expect(String(row.balance_line_id)).toBe(lineId);
      const details = await readOperationDetails(sql, ctx.projectId, newId, AMMAN_TODAY);
      expect(details.inputs).toMatchObject({ amountFils: 3_000 });
      expect((details.inputs as Record<string, unknown>).operationId).toBeUndefined();
      await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
    });
  });

  it(
    "دفعة مقدمة وتوصيل طلب ومرتجع (الأنواع المربوطة بالطلب): السطر بمراجع الطلب الجديدة وحمولة مدخلاتها",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([
        { kind: "cash", opening: { openingFils: 0 } },
        { kind: "account", opening: { openingFils: 0 } },
      ]);
      await withSql(async sql => {
        /* دفعة مقدمة: طلب مفتوح، تعديل المبلغ والصندوق. */
        const openSale = await sale(sql, ctx, 80_000, "ليلى", false, "2026-12-30");
        const prepay = resultOf(
          await runPlan(sql, () =>
            planPrepayment({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: rid("prepay"),
              today: AMMAN_TODAY,
              saleId: openSale,
              amountFils: 20_000,
              box: "cash",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;
        const newPrepay = await correct(sql, ctx, prepay, {
          saleId: openSale,
          amountFils: 25_000,
          box: "account",
          effectiveOn: AMMAN_TODAY,
        });
        const prepayRow = await rawRow(sql, ctx, newPrepay);
        expect(String(prepayRow.sale_id)).toBe(openSale);
        const prepayDetails = await readOperationDetails(sql, ctx.projectId, newPrepay, AMMAN_TODAY);
        expect(await boxKindOf(sql, ctx, newPrepay)).toBe("account");
        expect(prepayDetails.inputs).toMatchObject({ amountFils: 25_000, box: "account" });
        expect((prepayDetails.inputs as Record<string, unknown>).operationId).toBeUndefined();

        /* توصيل طلب مسلَّم: تعديل المبلغ والمصدر. */
        const deliveredSale = await sale(sql, ctx, 60_000, "نور", true);
        const dcost = resultOf(
          await runPlan(sql, () =>
            planSaleDeliveryCost({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: rid("dcost"),
              today: AMMAN_TODAY,
              saleId: deliveredSale,
              amountFils: 3_000,
              source: "account",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;
        const newDcost = await correct(sql, ctx, dcost, {
          saleId: deliveredSale,
          amountFils: 4_000,
          source: "personal",
          effectiveOn: AMMAN_TODAY,
        });
        const dcostRow = await rawRow(sql, ctx, newDcost);
        expect(Number(dcostRow.amount_minor)).toBe(4_000);
        expect(dcostRow.category).toBe("sale_delivery");
        const dcostDetails = await readOperationDetails(sql, ctx.projectId, newDcost, AMMAN_TODAY);
        expect(dcostDetails.inputs).toMatchObject({ amountFils: 4_000, source: "personal" });
        expect((dcostDetails.inputs as Record<string, unknown>).operationId).toBeUndefined();

        /* مرتجع: تعديل المبلغ وطريقة الرد. */
        const ret = resultOf(
          await runPlan(sql, () =>
            planReturn({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: rid("ret"),
              today: AMMAN_TODAY,
              saleId: deliveredSale,
              amountFils: 10_000,
              refund: { mode: "later" },
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          "applied",
        ).operationId;
        const newRet = await correct(sql, ctx, ret, {
          saleId: deliveredSale,
          amountFils: 8_000,
          refund: { mode: "now", box: "cash" },
          effectiveOn: AMMAN_TODAY,
        });
        const retRow = await rawRow(sql, ctx, newRet);
        expect(Number(retRow.amount_minor)).toBe(8_000);
        const retDetails = await readOperationDetails(sql, ctx.projectId, newRet, AMMAN_TODAY);
        expect(retDetails.inputs).toMatchObject({ amountFils: 8_000, refund: { mode: "now", box: "cash" } });
        expect((retDetails.inputs as Record<string, unknown>).operationId).toBeUndefined();
        await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
      });
    },
  );

  it(
    "قبول #4 الإضافي (رابط موعد الدفع): مصروف أغلق موعداً عُدّل مرتين — الموعد يبقى مدفوعاً بآخر نسخة وبمبلغها",
    { timeout: 60_000 },
    async () => {
      const ctx = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
      await withSql(async sql => {
        const scheduleId = crypto.randomUUID();
        await createPaymentSchedule(sql, {
          projectId: ctx.projectId,
          scheduleId,
          name: "فاتورة الإنترنت",
          amountFils: 10_000,
          firstDueOn: AMMAN_TODAY,
          repeat: "none",
          category: "utilities",
        });

        const original = resultOf(
          await runPlan(sql, () =>
            planExpense({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: rid("exp"),
              today: AMMAN_TODAY,
              amountFils: 10_000,
              category: "utilities",
              payment: { type: "full" },
              source: "cash",
              effectiveOn: AMMAN_TODAY,
              paymentOccurrence: { scheduleId, dueOn: AMMAN_TODAY },
            }),
          ),
          "applied",
        ).operationId;

        /* التعديل الأول: المبلغ 12. */
        const first = await correct(sql, ctx, original, {
          amountFils: 12_000,
          category: "utilities",
          payment: { type: "full" },
          source: "cash",
          effectiveOn: AMMAN_TODAY,
        });
        /* التعديل الثاني: المبلغ 14 — حمولة سطر التعديل الأول (بعد #4)
         * تحمل paymentOccurrence في مستواها الأول فيجدها loadOriginal. */
        const second = await correct(sql, ctx, first, {
          amountFils: 14_000,
          category: "utilities",
          payment: { type: "full" },
          source: "cash",
          effectiveOn: AMMAN_TODAY,
        });

        const occurrences = (await sql`
          SELECT status, operation_id::text AS operation_id, amount_minor
          FROM payment_occurrence WHERE project_id = ${ctx.projectId} AND schedule_id = ${scheduleId}`) as Array<{
          status: string;
          operation_id: string | null;
          amount_minor: string | number;
        }>;
        expect(occurrences).toHaveLength(1);
        expect(occurrences[0]!.status).toBe("paid");
        expect(occurrences[0]!.operation_id).toBe(second);
        expect(Number(occurrences[0]!.amount_minor)).toBe(14_000);
        await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
      });
    },
  );
});
