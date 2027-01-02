/**
 * أمر «راجع فلوسك» 29/12/2026 — ر2 («دفعتها كلها»، §2.6): الفعل الواحد في
 * السيرفر لسداد عدة دفعات فائتة لموعد واحد — في معاملة واحدة وبـrequest_id
 * واحد: عملية مصروف لكل دفعة، بتصنيف الموعد، ومبلغ الدفعة من السيرفر لا
 * من الشاشة، وبتاريخ اليوم. تاريخ الاستحقاق يبقى على الدفعة.
 *
 * لماذا: 3 دفعات إيجار فائتة تحتاج اليوم 3 طلبات حفظ — إن فشل الثاني
 * يبقى نصفها. هنا كل شيء ينجح أو يُرجع كله (R-12): الدفعة التي أُغلقت من
 * جهاز آخر ترفض المجموعة كلها بـE-OCCURRENCE-STATE ولا يُحفظ أي شيء،
 * وضغطتان لا تدفعان مرتين (الرد المخزون يعاد حرفياً — R-25).
 *
 * لا نسخ لمنطق المخطط: كل دفعة مخطط expense.ts القائم نفسه مع
 * paymentOccurrence (PS-3/PS-4) يُركَّب عبر applyManageOperationInTx —
 * الكاتب الواحد للسجل يبقى، وكل عملية صفّها §3.7 الخاص كما كان مسار
 * /expense يكتبها، وإغلاق الدفعة داخل معاملة العملية نفسها كما هو.
 */
import type postgres from "postgres";
import { reject, requireContext } from "../../../../../src/domain/manage/operations/support.js";
import { planExpense } from "../../../../../src/domain/manage/operations/expense.js";
import {
  applyManageOperationInTx,
  claimIdempotencyReservation,
  withinTransaction,
  type ManageSql,
  optionsOfPlan,
  requestHashOfBasis,
  storeReservedResponse,
} from "./operationHandler.ts";

/** مدخلات الفعل — الموعد وقائمة تواريخ دفعاته والصندوق (المبلغ من السيرفر). */
export interface PayScheduleOccurrencesInput {
  /* سياق العملية بنمط المجال نفسه (unknown حتى يفحصه requireContext —
   * المسار يمرر جسم الطلب الخام كما في كل عملية). */
  projectId?: unknown;
  createdByAccountId?: unknown;
  requestId?: unknown;
  today?: unknown;
  scheduleId: unknown;
  dueOns: unknown;
  box: unknown;
}

/** نتيجة الفعل المخزونة مع رد التكرار (تعاد حرفياً عند إعادة الإرسال). */
export interface PayScheduleOccurrencesResult {
  operations: Array<{ operationId: string; kind: string }>;
  /** w.negative_box إن أنزلت المجموعة الصندوق تحت الصفر (من المخطط نفسه). */
  warnings?: string[];
}

export type PayScheduleOccurrencesOutcome =
  | { outcome: "applied"; result: PayScheduleOccurrencesResult }
  | { outcome: "replay"; result: PayScheduleOccurrencesResult }
  | { outcome: "conflict"; reason: string };

/** المدخلات المتحققة: موعد هذا المشهد وتواريخ دفعات فريدة مرتبة وصندوق. */
function validatedDueOns(input: PayScheduleOccurrencesInput): string[] {
  if (typeof input.scheduleId !== "string" || input.scheduleId.length === 0) reject("E-AMOUNT");
  if (input.box !== "cash" && input.box !== "account") reject("E-AMOUNT");
  if (!Array.isArray(input.dueOns) || input.dueOns.length === 0) reject("E-AMOUNT");
  const seen = new Set<string>();
  for (const dueOn of input.dueOns) {
    if (typeof dueOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) reject("E-AMOUNT");
    if (seen.has(dueOn)) reject("E-AMOUNT");
    seen.add(dueOn);
  }
  return [...seen].sort();
}

/** الفعل الواحد: معاملة واحدة (قفل المشروع ← حجز المفتاح ← الخطوات)،
 * وكل رفض يرجعها كلها بما فيها الحجز. */
export async function payScheduleOccurrences(
  sql: ManageSql,
  input: PayScheduleOccurrencesInput,
): Promise<PayScheduleOccurrencesOutcome> {
  /* التحقق الأولي (المدخلات) قبل أي معاملة — رفضه 400 بلا أي صف.
   * المخططات نفسها تعيد التحقق داخل المعاملة (loadState). */
  const ctx = requireContext(input);
  const scheduleId = input.scheduleId as string;
  const box = input.box as "cash" | "account";
  const dueOns = validatedDueOns(input);

  /* بصمة التكرار: نية الفعل كاملة بلا أي معرّف مولَّد في الخادم — المدخلات
   * الخام نفسها (الموعد والتواريخ والصندوق) تعطي البصمة نفسها؛ المبالغ من
   * السيرفر فلا تدخل البصمة (R-25: النية لا المشتقات). */
  const requestHash = await requestHashOfBasis({
    projectId: ctx.projectId,
    createdByAccountId: ctx.createdByAccountId,
    kind: "OP-PAY-SCHEDULE-OCCURRENCES",
    today: ctx.today,
    intent: { scheduleId, dueOns, box },
  });

  return withinTransaction(sql, async tx => {
    /* M-28: قفل المشروع أولاً — نفس ترتيب كل كتابة في المشروع. */
    await tx`SELECT 1 FROM project WHERE id = ${ctx.projectId} FOR NO KEY UPDATE`;
    const claim = await claimIdempotencyReservation(
      tx,
      ctx.projectId,
      ctx.requestId,
      requestHash,
      Date.now(),
    );
    if (claim.outcome === "replay") {
      return { outcome: "replay", result: claim.result as PayScheduleOccurrencesResult };
    }
    if (claim.outcome === "conflict") {
      return { outcome: "conflict", reason: claim.reason };
    }

    /* تعريف الموعد ودفعاته المجسَّدة — مبلغ كل دفعة من السيرفر: المجسَّدة
     * المفتوحة بمبلغها، وغير المجسَّدة بمبلغ الموعد. (المخطط نفسه يتحقق من
     * صلاحية الموعد ويغلق الدفعة داخل معاملته — لا نسخ لمنطقه هنا.) */
    const schedules = (await tx`
      SELECT name, amount_minor, category
      FROM payment_schedule
      WHERE id = ${scheduleId} AND project_id = ${ctx.projectId}`) as Array<{
      name: string;
      amount_minor: string | number;
      category: string;
    }>;
    const schedule = schedules[0];
    if (schedule === undefined) reject("E-OCCURRENCE-STATE");
    const occurrences = (await tx`
      SELECT due_on::text AS due_on, amount_minor, status
      FROM payment_occurrence
      WHERE project_id = ${ctx.projectId} AND schedule_id = ${scheduleId}`) as Array<{
      due_on: string;
      amount_minor: string | number;
      status: string;
    }>;
    const occurrenceBy = new Map(occurrences.map(o => [String(o.due_on), o] as const));

    /* عملية لكل دفعة — مخطط expense.ts القائم نفسه مع paymentOccurrence؛
     * فشل أي واحدة يرجع المعاملة كلها بما فيها ما قبلها. */
    const operations: Array<{ operationId: string; kind: string }> = [];
    const warnings = new Set<string>();
    for (const dueOn of dueOns) {
      const row = occurrenceBy.get(dueOn);
      const amountFils = row === undefined ? Number(schedule.amount_minor) : Number(row.amount_minor);
      const plan = planExpense({
        projectId: ctx.projectId,
        createdByAccountId: ctx.createdByAccountId,
        requestId: ctx.requestId,
        today: ctx.today,
        amountFils,
        category: String(schedule.category),
        payment: { type: "full" },
        source: box,
        effectiveOn: ctx.today,
        paymentOccurrence: { scheduleId, dueOn },
      });
      const result = await applyManageOperationInTx(tx, plan.write, optionsOfPlan(plan));
      operations.push({ operationId: result.operationId, kind: result.kind });
      const data = result.data as { warnings?: string[] } | undefined;
      for (const warning of data?.warnings ?? []) warnings.add(warning);
    }

    const result: PayScheduleOccurrencesResult = {
      operations,
      ...(warnings.size > 0 ? { warnings: [...warnings] } : {}),
    };
    await storeReservedResponse(tx, ctx.projectId, ctx.requestId, result);
    return { outcome: "applied", result };
  });
}
