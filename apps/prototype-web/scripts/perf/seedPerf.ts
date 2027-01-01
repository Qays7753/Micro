/**
 * أمر «حدود الخطة المجانية» (البند 1): بذرة مشاريع القياس.
 *
 * تملأ قاعدة الاختبار بثلاثة مشاريع — صغير (200 عملية)، متوسط (5,000)،
 * كبير (30,000) — لكل منها طلبات (مفتوحة ومتأخرة ومسلَّمة وملغاة)، وديون
 * (لنا وعلينا وسوابق)، ومنتجات بمكوناتها، وصندوقان (الحد الأقصى الذي يسمح
 * به النطاق اليوم: نقد + حساب، MANAGE_MAX_BOXES_PER_KIND = 1)، وتاريخ سنتين.
 *
 * كل عملية تُكتب بالمخطط الحقيقي (planX) وبمعالج العمليات الحقيقي
 * (applyManageOperation) — نفس ما يمرّ من المسار، بلا كتابة مباشرة في جداول
 * القيود. «اليوم» لكل عملية هو تاريخها التاريخي (كما في بذرة أرقام
 * «اسأل مايكرو»)، فتمتد القيود على سنتين تنتهي بيوم البذرة.
 *
 * البذرة حتمية: مولّد أرقام عشوائية ببذرة ثابتة، وتواريخ نسبية ثابتة،
 * فإعادتها من صفر تعطي الأعداد نفسها (القبول: قياسان متتاليان يعطيان عدد
 * الاستعلامات والصفوف نفسه).
 *
 * يُبنى بحزمة esbuild (انظر freeLimits.mjs) لأنه يستورد TypeScript من
 * العامل والنطاق.
 */
import type postgres from "postgres";
import { applyManageOperation } from "../../worker/application/manage/operationHandler.ts";
import type { ManageOperationOutcome } from "../../worker/application/manage/operationHandler.ts";
import { saveProduct } from "../../worker/application/manage/products.ts";
import { createPaymentSchedule } from "../../worker/application/manage/paymentSchedules.ts";
import { planSetup, type SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planOwnerDeposit, planOwnerWithdrawal } from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import type { OperationPlan } from "../../../../src/domain/manage/operations/support.js";

export type ProjectSize = "small" | "medium" | "large";

export const SIZE_OPERATIONS: Record<ProjectSize, number> = {
  small: 200,
  medium: 5_000,
  large: 30_000,
};

/** Two years of history, ending on the seed day. */
export const HISTORY_DAYS = 730;

/** mulberry32 — a tiny deterministic PRNG. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ammanDate(ms: number): string {
  // Amman is UTC+3 year-round; the day boundary at 03:00Z ≈ the app's clock.
  return new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
}

function plusDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export interface SeedResult {
  projectId: string;
  owner: string;
  operations: number;
  sales: number;
  balanceLines: number;
  products: number;
  boxes: number;
  rejected: number;
  today: string;
  firstDay: string;
}

const CATEGORIES = ["rent", "gas", "materials_packaging", "tools", "wages", "other", "subscriptions"] as const;
const CUSTOMERS = ["رنا", "سارة", "عمر", "ليان", "هلا", "خالد", "مريم", "يوسف", "نور", "سمير", "بكر", "لينا"];
const SUPPLIERS = ["مخبز الحكيم", "بكداش", "مخزن النور", "معرض الأدوات", "مطاحن الشام", "محطة الوقود"];

interface OpenLine {
  id: string;
  outstanding: number;
}

export async function seedProject(
  sql: postgres.Sql,
  input: {
    projectId: string;
    owner: string;
    size: ProjectSize;
    today: string;
    /** عدد العمليات المستهدف — الافتراضي مقاس البند 1؛ الاختبارات تصغّره. */
    target?: number;
  },
): Promise<SeedResult> {
  const target = input.target ?? SIZE_OPERATIONS[input.size];
  const random = prng(20270101 + input.size.length * 7919 + target);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const between = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  const round500 = (fils: number): number => Math.max(500, Math.round(fils / 500) * 500);

  const firstDay = plusDays(input.today, -(HISTORY_DAYS - 1));
  const ctx = { projectId: input.projectId, createdByAccountId: input.owner };
  let requestCounter = 0;
  const applied = async (make: () => OperationPlan, today: string): Promise<ManageOperationOutcome> => {
    const plan = make();
    return applyManageOperation(sql, plan.write, {
      ...(plan.loadState !== undefined ? { loadState: plan.loadState } : {}),
      ...(plan.extraWrites !== undefined ? { extraWrites: plan.extraWrites } : {}),
      ...(plan.resultData !== undefined ? { resultData: plan.resultData } : {}),
      ...(plan.revisionEntries !== undefined ? { revisionEntries: plan.revisionEntries } : {}),
      ...(plan.companion !== undefined ? { companion: plan.companion } : {}),
      ...(plan.postWriteGuard !== undefined ? { postWriteGuard: plan.postWriteGuard } : {}),
    });
  };
  let rejected = 0;
  let operations = 0;
  const tryApply = async (make: () => OperationPlan, today: string): Promise<ManageOperationOutcome | null> => {
    const started = Date.now();
    try {
      const outcome = await applied(make, today);
      if (outcome.outcome === "applied") operations += 1;
      const elapsed = Date.now() - started;
      if (elapsed > 2000) console.log(`[seed-slow] ${input.size} ${make().write.kind ?? "?"} took ${elapsed}ms at ${today}`);
      return outcome;
    } catch {
      rejected += 1;
      return null;
    }
  };
  const rid = (): string => {
    requestCounter += 1;
    return `perf-${input.size}-${requestCounter}`;
  };
  /** أحدث سطر دين من نوعه (المخططات لا تُعيد معرّف السطر في نتيجتها). */
  const newestLine = async (kind: string): Promise<string | undefined> => {
    const rows = await sql`SELECT l.id FROM balance_line l JOIN operation o ON o.id = l.origin_operation_id
      WHERE l.project_id = ${input.projectId} AND l.kind = ${kind}
      ORDER BY o.created_at DESC LIMIT 1`;
    return (rows[0] as { id: string } | undefined)?.id;
  };
  const saleLine = async (saleId: string): Promise<string | undefined> => {
    const rows = await sql`SELECT id FROM balance_line WHERE project_id = ${input.projectId}
      AND sale_id = ${saleId} AND kind = 'sale_remainder' LIMIT 1`;
    return (rows[0] as { id: string } | undefined)?.id;
  };

  // 1. OP-SETUP: two boxes with known openings (cash + account).
  const boxes: SetupBoxSlot[] = [
    { kind: "cash", opening: { openingFils: 5_000_000 } },
    { kind: "account", opening: { openingFils: 20_000_000 } },
  ];
  await sql`INSERT INTO project (id, name, owner_account_id, created_at)
            VALUES (${input.projectId}, ${`مشروع ${input.size}`}, ${input.owner}, now())
            ON CONFLICT (id) DO NOTHING`;
  await applied(
    () => planSetup({ ...ctx, requestId: rid(), today: firstDay, projectName: `مشروع ${input.size}`, boxes }),
    firstDay,
  );
  await sql`UPDATE project SET created_at = ${`${firstDay} 06:00:00+00`} WHERE id = ${input.projectId}`;
  operations += 1;

  // 2. Products with components (known cost → profit figures).
  const products: Array<{ id: string; price: number }> = [];
  const productNames = [
    "كيك شوكولاتة", "كيك فانيليا", "خبز عربي", "خبز توست", "معجنات جبنة", "معجنات زعتر",
    "كرواسون", "بطاطا بالفرن", "صحن فطور", "قهوة عربية", "شاي بالحليب", "عصير برتقال",
  ];
  for (const name of productNames) {
    const id = crypto.randomUUID();
    const price = round500(between(1_500, 12_000));
    await saveProduct(sql, {
      projectId: input.projectId,
      productId: id,
      name,
      unitPriceFils: price,
      components: [
        { name: "دقيق", costFils: Math.round(price * 0.15) },
        { name: "سكر", costFils: Math.round(price * 0.1) },
      ],
    });
    products.push({ id, price });
  }

  // 3. Opening debts (prior balances) on the first days.
  const openReceivables: OpenLine[] = [];
  const openPayables: OpenLine[] = [];
  const priorLines = async (): Promise<void> => {
    for (let i = 0; i < 6; i += 1) {
      const direction = i % 2 === 0 ? "to_me" : "by_me";
      const amount = round500(between(2_000, 40_000));
      const day = plusDays(firstDay, i);
      const outcome = await tryApply(
        () =>
          planAddPriorBalance({
            ...ctx,
            requestId: rid(),
            today: day,
            direction,
            counterpartyName: direction === "to_me" ? pick(CUSTOMERS) : pick(SUPPLIERS),
            amountFils: amount,
            originOn: plusDays(day, -between(1, 30)),
          }),
        day,
      );
      void outcome;
      const lineId = await newestLine(direction === "to_me" ? "prior_receivable" : "prior_payable");
      if (lineId !== undefined) {
        (direction === "to_me" ? openReceivables : openPayables).push({ id: lineId, outstanding: amount });
      }
    }
  };
  await priorLines();

  // 3b. Payment schedules (the home screen's «مواعيد الدفع» and their save).
  for (const [name, category, repeat] of [
    ["إيجار المحل", "rent", "monthly"],
    ["اشتراك إنترنت", "subscriptions", "monthly"],
    ["رخصة سنوية", "other", "none"],
  ] as const) {
    await createPaymentSchedule(sql, {
      projectId: input.projectId,
      scheduleId: crypto.randomUUID(),
      name,
      amountFils: 15_000,
      firstDueOn: plusDays(firstDay, 10),
      repeat,
      category,
    });
  }

  // 4. The history: operations spread over two years. The loop stops on the
  // REAL operation count (a plan may write companion operation rows too).
  const salesByDay: Array<{ saleId: string; day: string; price: number }> = [];
  let day = firstDay;
  let iterations = 0;
  const perDay = Math.max(1, Math.round((target * 0.8) / HISTORY_DAYS));
  const operationCount = async (): Promise<number> =>
    Number(((await sql`SELECT COUNT(*)::int AS n FROM operation WHERE project_id = ${input.projectId}`)[0] as { n: number }).n);
  let analyzedAt = 0;
  while (operations < target && iterations < HISTORY_DAYS + 2) {
    iterations += 1;
    const realCount = await operationCount();
    if (realCount >= target) break;
    /* إحصاءات المخطط: الإدخال الكثيف يسبق تحليل autovacuum فيتخذ المخطط
     * (بلا إحصاءات) خططًا متداخلة تأخذ دقائق؛ التحليل الدوري هنا يعادل ما
     * يفعله autovacuum في الإنتاج ببطء (الوضع بلا إحصاءات مقيس وموثّق). */
    if (realCount - analyzedAt >= 1000) {
      await sql`ANALYZE operation, ledger_entry, ledger_posting, balance_line, sale`;
      analyzedAt = realCount;
    }
    for (let n = 0; n < perDay && operations < target; n += 1) {
      const roll = random();
      if (roll < 0.46) {
        /* Sale: create (+ deliver now, on credit, partially, or leave open). */
        const product = pick(products);
        const quantity = between(1, 5);
        const price = product.price * quantity;
        const customerName = pick(CUSTOMERS);
        const mode = random();
        const planned = mode < 0.08 ? plusDays(day, between(1, 20)) : day;
        const created = await tryApply(
          () =>
            planSaleCreate({
              ...ctx,
              requestId: rid(),
              today: day,
              lines: [{ description: "بند", productId: product.id, quantityMilli: quantity * 1000, unitPriceFils: product.price }],
              plannedDeliveryOn: planned,
              finalPriceFils: price,
              customerName,
            }),
          day,
        );
        const saleId = (created?.outcome === "applied" ? (created.result as { data?: { saleId?: string } }).data?.saleId : undefined);
        if (saleId === undefined) continue;
        salesByDay.push({ saleId, day, price });
        if (mode < 0.08) continue; // open (scheduled) order
        if (mode < 0.11) continue; // overdue order (planned for that day, never delivered)
        if (mode < 0.14) {
          await tryApply(() => planCancelSale({ ...ctx, requestId: rid(), today: plusDays(day, 1), saleId }), plusDays(day, 1));
          continue;
        }
        const collection =
          mode < 0.6
            ? { amountFils: price, box: pick(["cash", "account"] as const) }
            : mode < 0.75
              ? { amountFils: Math.round(price / 2), box: pick(["cash", "account"] as const) }
              : undefined;
        const delivered = await tryApply(
          () => planDeliver({ ...ctx, requestId: rid(), today: day, saleId, ...(collection ? { collection } : {}) }),
          day,
        );
        if (delivered !== null && collection === undefined) {
          const lineId = await saleLine(saleId);
          if (lineId !== undefined) openReceivables.push({ id: lineId, outstanding: price });
        } else if (delivered !== null && collection !== undefined && collection.amountFils < price) {
          const lineId = await saleLine(saleId);
          if (lineId !== undefined) openReceivables.push({ id: lineId, outstanding: price - collection.amountFils });
        }
        if (delivered !== null && random() < 0.03) {
          await tryApply(
            () => planReturn({ ...ctx, requestId: rid(), today: plusDays(day, 1), saleId, amountFils: Math.round(price / 4), refund: { mode: "later" } }),
            plusDays(day, 1),
          );
        } else if (delivered !== null && random() < 0.03) {
          await tryApply(
            () => planPriceCorrection({ ...ctx, requestId: rid(), today: plusDays(day, 1), saleId, newPriceFils: Math.max(500, price - 500) }),
            plusDays(day, 1),
          );
        }
      } else if (roll < 0.62) {
        /* Expense: cash / account / personal / credit / partial. */
        const amount = round500(between(500, 25_000));
        const category = pick(CATEGORIES);
        const mode = random();
        if (mode < 0.25) {
          const supplierName = pick(SUPPLIERS);
          const outcome = await tryApply(
            () =>
              planExpense({
                ...ctx,
                requestId: rid(),
                today: day,
                amountFils: amount,
                category,
                payment: { type: "credit" },
                supplierName,
              }),
            day,
          );
          void outcome;
          const lineId = await newestLine("supplier");
          if (lineId !== undefined) openPayables.push({ id: lineId, outstanding: amount });
        } else if (mode < 0.35) {
          const supplierName = pick(SUPPLIERS);
          const paid = Math.round(amount / 2);
          const outcome = await tryApply(
            () =>
              planExpense({
                ...ctx,
                requestId: rid(),
                today: day,
                amountFils: amount,
                category,
                payment: { type: "partial", paidFils: paid },
                source: "cash",
                supplierName,
              }),
            day,
          );
          void outcome;
          const lineId = await newestLine("supplier");
          if (lineId !== undefined) openPayables.push({ id: lineId, outstanding: amount - paid });
        } else {
          await tryApply(
            () =>
              planExpense({
                ...ctx,
                requestId: rid(),
                today: day,
                amountFils: amount,
                category,
                payment: { type: "full" },
                source: mode < 0.8 ? "cash" : mode < 0.9 ? "account" : "personal",
              }),
            day,
          );
        }
      } else if (roll < 0.72 && openReceivables.length > 0) {
        /* Collect from an open receivable. */
        const index = Math.floor(random() * openReceivables.length);
        const line = openReceivables[index]!;
        const amount = random() < 0.5 ? line.outstanding : Math.max(500, Math.round(line.outstanding / 2));
        const outcome = await tryApply(
          () => planCollect({ ...ctx, requestId: rid(), today: day, balanceLineId: line.id, amountFils: amount, box: pick(["cash", "account"] as const) }),
          day,
        );
        if (outcome !== null) {
          line.outstanding -= amount;
          if (line.outstanding <= 0) openReceivables.splice(index, 1);
        }
      } else if (roll < 0.8 && openPayables.length > 0) {
        /* Pay an open payable. */
        const index = Math.floor(random() * openPayables.length);
        const line = openPayables[index]!;
        const amount = random() < 0.5 ? line.outstanding : Math.max(500, Math.round(line.outstanding / 2));
        const outcome = await tryApply(
          () => planPay({ ...ctx, requestId: rid(), today: day, balanceLineId: line.id, amountFils: amount, box: pick(["cash", "account"] as const) }),
          day,
        );
        if (outcome !== null) {
          line.outstanding -= amount;
          if (line.outstanding <= 0) openPayables.splice(index, 1);
        }
      } else if (roll < 0.86) {
        /* Owner money: deposit or withdrawal. */
        const amount = round500(between(1_000, 30_000));
        if (random() < 0.6) {
          await tryApply(
            () => planOwnerDeposit({ ...ctx, requestId: rid(), today: day, amountFils: amount, source: { type: "personal" }, box: "cash" }),
            day,
          );
        } else {
          await tryApply(
            () => planOwnerWithdrawal({ ...ctx, requestId: rid(), today: day, amountFils: amount, type: { type: "personal" }, box: "account" }),
            day,
          );
        }
      } else if (roll < 0.92) {
        /* Transfer between the two boxes. */
        const amount = round500(between(1_000, 10_000));
        const cashToAccount = random() < 0.5;
        await tryApply(
          () =>
            planTransfer({
              ...ctx,
              requestId: rid(),
              today: day,
              fromBox: cashToAccount ? "cash" : "account",
              toBox: cashToAccount ? "account" : "cash",
              amountFils: amount,
            }),
          day,
        );
      } else if (roll < 0.96 && openReceivables.length > 0) {
        /* Write off part of an old receivable. */
        const index = Math.floor(random() * openReceivables.length);
        const line = openReceivables[index]!;
        const amount = Math.max(500, Math.round(line.outstanding / 4));
        const outcome = await tryApply(
          () => planWriteOff({ ...ctx, requestId: rid(), today: day, balanceLineId: line.id, amountFils: amount }),
          day,
        );
        if (outcome !== null) {
          line.outstanding -= amount;
          if (line.outstanding <= 0) openReceivables.splice(index, 1);
        }
      } else if (salesByDay.length > 0) {
        /* Prepayment on a recent open sale. */
        const sale = salesByDay[Math.max(0, salesByDay.length - between(1, 10))]!;
        await tryApply(
          () => planPrepayment({ ...ctx, requestId: rid(), today: day, saleId: sale.saleId, amountFils: 500, box: "cash" }),
          day,
        );
      }
    }
    day = plusDays(day, 1);
  }

  const counts = await sql`
    SELECT
      (SELECT COUNT(*)::int AS n FROM operation WHERE project_id = ${input.projectId}) AS operations,
      (SELECT COUNT(*)::int AS n FROM sale WHERE project_id = ${input.projectId}) AS sales,
      (SELECT COUNT(*)::int AS n FROM balance_line WHERE project_id = ${input.projectId}) AS balance_lines,
      (SELECT COUNT(*)::int AS n FROM product WHERE project_id = ${input.projectId}) AS products,
      (SELECT COUNT(*)::int AS n FROM box WHERE project_id = ${input.projectId}) AS boxes`;
  const c = counts[0] as { operations: number; sales: number; balance_lines: number; products: number; boxes: number };
  return {
    projectId: input.projectId,
    owner: input.owner,
    operations: c.operations,
    sales: c.sales,
    balanceLines: c.balance_lines,
    products: c.products,
    boxes: c.boxes,
    rejected,
    today: input.today,
    firstDay,
  };
}

/** Today in Amman (the same day boundary the worker's clock uses). */
export function ammanToday(): string {
  return ammanDate(Date.now());
}
