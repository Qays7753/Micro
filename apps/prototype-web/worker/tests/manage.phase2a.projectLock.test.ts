/**
 * M-28 (أمر المرحلة 2-أ «أساس المالية» 26/12/2026): عمليتان ماليتان في
 * اللحظة نفسها على المشروع نفسه — باتصالين منفصلين — لا تتركان رصيداً
 * سالباً ولا دفعة مقدمة عالقة على طلب مُسلَّم.
 *
 * الجذر (كما في الأمر): كل عملية تقرأ الرصيد/الحالة ثم تكتب بلا قفل على
 * المشروع؛ الضغط المزدوج على الزر نفسه آمن (مفتاح idempotency واحد)، لكن
 * جهازين أو نافذتين — طلبان بمفاتيح مختلفة — ليسا كذلك:
 *  - دفعة مقدمة (OP-PREPAYMENT) مع تسليم (OP-DELIVER): التحليلات لا تتقاطع
 *    (الدفعة تقفل صندوقاً وتقرأ حالة الطلب بلا قفل؛ التسليم يقفل صف الطلب
 *    ويقرأ مجموع الدفعات بلا قفل) فكلاهما يرى حالة قديمة: التسليم يسجّل Q5
 *    بلا دفعة (AR كامل) والدفعة تسجّل Q4 بعدها — فتبقى الدفعة «عالقة»
 *    (PRE ≠ 0) على طلب مُسلَّم ولن تُحسب أبداً.
 *  - تحصيلان (OP-COLLECT) من صندوقين مختلفين (نقد وحساب) على الدين نفسه:
 *    كل تحصيل يقفل صندوقه وحده فلا يتقاطعان، وكلاهما يقرأ المتبقي كاملاً
 *    فيحصّله مرتين — الدين يصبح سالباً (AR < 0).
 *
 * الحل (الحرفي من الأمر): أول جملة داخل sql.begin في applyManageOperation —
 * قبل حجز مفتاح التكرار وقبل أي قراءة يُبنى عليها القرار — قفل صف المشروع
 * FOR NO KEY UPDATE؛ فيقف العملياتُ كلُّها على المشروع في طابور واحد: الخاسر
 * ينتظر ثم يعيد قراءة الحالة المرتكزة فيرى أثر الفائز (Q5 فيرفض الدفعة
 * بـE-SALE-STATE، أو خطاً مغلقاً فيرفض التحصيل الثاني بـE-NO-OPEN-BALANCE).
 * والكتابات التي لا تمر من الدالة وتمس الطلب (updateSaleFields في
 * saleEdits.ts) تأخذ القفل نفسه بالترتيب نفسه: المشروع أولاً.
 *
 * القبول (الحرفي): 25 تكراراً لكل حالة باتصالين منفصلين — لا رصيد سالب
 * ولا دفعة مقدمة عالقة على طلب مُسلَّم. البرهان بالعكس قبل الإصلاح: على
 * الكود قبل M-28 يفشل الاختبار بالعَلَمَين نفسيهما (PRE ≠ 0 على طلب مسلَّم
 * وAR < 0 بعد تحصيلين).
 *
 * Posture: العامل الحقيقي وPostgreSQL حقيقية (harness لكل ملف)، وكل تكرار
 * يفتح اتصالين مستقلين (scopedClient بـmax:1) — اتصالان منفصلان كما في
 * الإثبات. كل تكرار ينتهي بقيد INV-1/INV-2 (assertLedgerCoreInvariants).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import {
  accountTotal,
  fileSqlUrl,
  ledgerState,
  linesWithOutstanding,
  resultOf,
  runPlan,
  scopedClient,
  setupProject,
} from "./manage.v2.helpers.ts";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { assertLedgerCoreInvariants } from "../../../../src/domain/manage/invariants/index.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

/** 25 تكراراً لكل حالة — كما في القبول الحرفي. */
const REPS = 25;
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
  const owner = `m28-owner-${Math.random().toString(36).slice(2, 10)}`;
  await withSql(sql => setupProject(sql, { projectId, owner, today: AMMAN_TODAY, boxes }));
  return { projectId, owner };
}

/** The count of active (non-reversed) Q5 entries of one sale — the §3.4
 * delivered-iff test. */
async function activeDeliveries(sql: postgres.Sql, projectId: string, saleId: string): Promise<number> {
  const rows = (await sql`
    SELECT COUNT(*)::bigint AS n FROM ledger_entry e
    JOIN operation o ON o.id = e.operation_id
    WHERE o.project_id = ${projectId} AND o.sale_id = ${saleId} AND e.entry_type = 'Q5'
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
    n: string | number;
  }>;
  return Number(rows[0]!.n);
}

describe("M-28 — عمليتان متزامنتان باتصالين منفصلين (25 تكراراً لكل حالة)", () => {
  it(
    "دفعة مقدمة مع تسليم: لا دفعة عالقة على طلب مُسلَّم (PRE = 0 دائماً)",
    { timeout: 120_000 },
    async () => {
      for (let i = 0; i < REPS; i += 1) {
        const ctx = await newProject([{ kind: "cash", opening: { openingFils: 0 } }]);
        // طلب باسم و سعر (سعر نهائي 100.00) خطة تسليمه اليوم — كما في الإثبات.
        const saleId = await withSql(async sql => {
          const outcome = await runPlan(sql, () =>
            planSaleCreate({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-sale-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              lines: [{ description: "طلب", quantityMilli: 1000, unitPriceFils: 100_000 }],
              finalPriceFils: 100_000,
              customerName: "محمد",
              plannedDeliveryOn: AMMAN_TODAY,
            }),
          );
          return String((resultOf(outcome, "applied").data as { saleId: string }).saleId);
        });

        // اتصالان منفصلان: دفعة مقدمة 50.00 من الأول، تسليم من الثاني،
        // في اللحظة نفسها. الخاسر الصادق يُرفض برمز §11 — يُلتقط ولا يُرمى.
        const connPrepay = scopedClient(dbUrl);
        const connDeliver = scopedClient(dbUrl);
        const outcomes = await Promise.allSettled([
          runPlan(connPrepay, () =>
            planPrepayment({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-prepay-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              saleId,
              amountFils: 50_000,
              box: "cash",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          runPlan(connDeliver, () =>
            planDeliver({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-deliver-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              saleId,
            }),
          ),
        ]);
        await connPrepay.end();
        await connDeliver.end();

        // التسليم ناجح دائماً (طلب جديد صحيح) — إما وحده أو بعد الدفعة.
        const deliverSettled = outcomes[1]!;
        expect(deliverSettled.status, `التكرار ${i}: التسليم نفسه يجب أن ينجح`).toBe("fulfilled");
        expect(
          deliverSettled.status === "fulfilled" ? deliverSettled.value.outcome : undefined,
          `التكرار ${i}`,
        ).toBe("applied");

        await withSql(async sql => {
          // العَلَم الأول: الطلب مُسلَّم فعلاً (Q5 فعّالة).
          expect(await activeDeliveries(sql, ctx.projectId, saleId), `التكرار ${i}`).toBe(1);
          // العَلَم الثاني (جوهر البند): لا دفعة مقدمة عالقة — PRE صفر
          // دائماً: إما دُفعت قبل التسليم فاستهلكها التسليم، أو رُفضت
          // بـE-SALE-STATE بعد التسليم. قبل M-28: التسليم يستهلك صفراً
          // والدفعة تُسجَّل بعده فتبقى PRE = +50.00 عالقة للأبد.
          expect(await accountTotal(sql, ctx.projectId, "PRE"), `التكرار ${i}`).toBe(0);
          await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
        });
      }
    },
  );

  it(
    "تحصيلان (نقد وحساب) على الدين نفسه: لا رصيد سالب (AR ≥ 0 وكل خط ≥ 0)",
    { timeout: 120_000 },
    async () => {
      for (let i = 0; i < REPS; i += 1) {
        const ctx = await newProject([
          { kind: "cash", opening: { openingFils: 0 } },
          { kind: "account", opening: { openingFils: 0 } },
        ]);
        // مستحق سابق «سامي» 100.00 (to_me) — الدين الذي يُحصَّل مرتين.
        await withSql(sql =>
          runPlan(sql, () =>
            planAddPriorBalance({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-prior-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              direction: "to_me",
              counterpartyName: "سامي",
              amountFils: 100_000,
            }),
          ),
        );

        // اتصالان منفصلان: تحصيل 100.00 نقداً من الأول و100.00 من الحساب
        // من الثاني، في اللحظة نفسها، على الاسم نفسه.
        const connCash = scopedClient(dbUrl);
        const connAccount = scopedClient(dbUrl);
        await Promise.allSettled([
          runPlan(connCash, () =>
            planCollect({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-collect-cash-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              amountFils: 100_000,
              box: "cash",
              counterpartyName: "سامي",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
          runPlan(connAccount, () =>
            planCollect({
              projectId: ctx.projectId,
              createdByAccountId: ctx.owner,
              requestId: `m28-collect-account-${i}-${crypto.randomUUID()}`,
              today: AMMAN_TODAY,
              amountFils: 100_000,
              box: "account",
              counterpartyName: "سامي",
              effectiveOn: AMMAN_TODAY,
            }),
          ),
        ]);
        await connCash.end();
        await connAccount.end();

        await withSql(async sql => {
          // العَلَم (جوهر البند): لا رصيد سالب. قبل M-28 كلا التحصيلين
          // يقرأ المتبقي 100.00 فيحصّله — AR = 100 − 100 − 100 = −100.
          // بعده: التحصيلان في طابور واحد؛ الثاني يرى الخط مغلقاً
          // فيُرفض بـE-NO-OPEN-BALANCE وAR = 0.
          expect(await accountTotal(sql, ctx.projectId, "AR"), `التكرار ${i}`).toBeGreaterThanOrEqual(0);
          for (const line of await linesWithOutstanding(sql, ctx.projectId)) {
            expect(line.outstanding, `التكرار ${i}: الخط ${line.id}`).toBeGreaterThanOrEqual(0);
          }
          await assertLedgerCoreInvariants(await ledgerState(sql, ctx.projectId));
        });
      }
    },
  );
});
