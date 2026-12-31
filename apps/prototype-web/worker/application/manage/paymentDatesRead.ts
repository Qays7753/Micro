/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 3
 * (مواصفة المنطق §2.2/§2.4/§2.5/§2.6/§2.7 والأمر §4.2/§4.3): قراءة
 * «مواعيد الدفع» — القائمة بمصدرها ومجموعاتها ورأس «يبقى بعدها».
 *
 * المصدران في قائمة واحدة (§2.2):
 *  - مواعيد أضافها المستخدم: الدفعات المفتوحة — المشتقّة من الموعد (PS-1)
 *    والمجسَّدة صفوفاً؛ المدفوعة والمتخطاة لا تظهر؛ وما بعد stopped_on لا
 *    يُشتق (PS-10: الإيقاف لا يحذف ما دُفع — صفوفه باقية كما هي).
 *  - ديون مفتوحة عليك لها due_on (مورّد، التزام سابق، مبلغ مستدان) وحدها
 *    بلا كتابة ثانية؛ بلا تاريخ لا تظهر هنا (L8)، ورد المستحق للزبون
 *    (customer_refund) لا يظهر في هذا الإصدار.
 *
 * «قادم» و«اليوم» و«فات موعده» تُحسب من التاريخ ولا تُخزَّن (§2.4) —
 * المجموعات: فات موعدها، وهذا الأسبوع، ولاحقاً هذا الشهر، والشهر القادم
 * (أفق القراءة نهاية الشهر التالي). «يحتاجك» (§2.7): الدفعة (موعد) تظهر
 * قبل موعدها بثلاثة أيام وتبقى حتى تُدفع أو تُتخطى — فالتي فات موعدها
 * وبقيت مفتوحة تبقى ظاهرة؛ قائمة مستقلة (needsYou) من صفوف المواعيد
 * المفتوحة داخل النافذة، وبلا إشعار خارجي. الديون خارجها: لا «تخطي»
 * لها فصياغة «حتى تُدفع أو تُتخطى» لا تشملها.
 *
 * «يبقى بعدها» (§2.5): رصيدك الآن − كل ما هو مفتوح ويستحق حتى آخر الشهر
 * الحالي ومعه ما فات موعده — لا مبيعات متوقعة ولا ديون لك. سالب =
 * «ينقصك {المبلغ}». صندوق غير معروف الرصيد: يُخفى الرصيد والباقي ويبقى
 * «عليك حتى {التاريخ}» (L10). الأرقام كلها من موديول القراءة الواحد
 * (computeManageFigures — الرصيد والمتبقي) والنصوص من المنسّق نفسه.
 *
 * 2.6 بعد انقطاع: الموعد الشهري الذي فاتت منه عدة دفعات يسأل سؤالاً
 * واحداً مجمّعاً — overdueScheduleGroups ( missed ≥ 2)؛ «دفعتها كلها» =
 * عملية لكل دفعة بتاريخ اليوم (سياق العودة R-26) وتاريخ الاستحقاق يبقى
 * على الدفعة — يبنيها مسار الحفظ، وهنا القراءة وحدها.
 *
 * Posture: قراءة فقط — لا كتابة في القراءات أبداً (الدفعات المستقبلية
 * تُشتق نقياً، وتُجسَّد صفوفها عند التفاعل وحده في paymentSchedules.ts).
 */
import type postgres from "postgres";
import {
  localDateMonthEnd,
  localDatePlusDays,
  localDatePlusMonthsClamped,
} from "../../../../../src/domain/shared/index.js";
import { scheduleDueDatesThrough } from "../../../../../src/domain/manage/payments.js";
import type { PaymentRepeat } from "../../../../../src/domain/manage/payments.js";
import { computeManageFigures, moneyFigure, type ManageFiguresResponse } from "./readModel.js";

/** مجموعة السطر (§2.4 من التاريخ — لا تُخزَّن): فات موعدها/هذا الأسبوع/
 * لاحقاً هذا الشهر/الشهر القادم. */
export type PaymentDatesBucket = "overdue" | "this_week" | "later_this_month" | "next_month";

/** سطر واحد في القائمة: موعد أو دين مؤرَّخ. */
export interface PaymentDatesRow {
  source: "schedule" | "debt";
  name: string;
  dueOn: string;
  amountFils: number;
  amountText: string;
  bucket: PaymentDatesBucket;
  /** source = schedule: معرّف الموعد وتكراره وتصنيفه (نموذج المصروف). */
  scheduleId?: string;
  repeat?: PaymentRepeat;
  category?: string;
  /** source = debt: الخط في «لمين عليك» (PS-6: يبقى بالتاريخ نفسه). */
  lineId?: string;
  kind?: string;
}

/** رأس الصفحة (§2.5): الرصيد و«عليك حتى» و«يبقى بعدها». */
export interface PaymentDatesHeader {
  today: string;
  /** آخر الشهر الحالي بصيغة R-21 (dd/mm/yyyy) — «عليك حتى {التاريخ}». */
  monthEnd: string;
  monthEndText: string;
  /** null عند صندوق غير معروف (L10: يُخفى الرصيد والباقي). */
  balanceFils: number | null;
  balanceText: string | null;
  /** كل ما هو مفتوح ويستحق حتى آخر الشهر الحالي مع ما فات موعده. */
  dueUntilMonthEndFils: number;
  dueUntilMonthEndText: string;
  remainsAfterFils: number | null;
  remainsAfterText: string | null;
  /** سالب = «ينقصك {المبلغ}». */
  negative: boolean;
  unknownBalance: boolean;
}

/** 2.6: موعد فاتت منه عدة دفعات — سؤال واحد مجمّع. */
export interface OverdueScheduleGroup {
  scheduleId: string;
  name: string;
  category: string;
  missedCount: number;
  missed: Array<{ dueOn: string; amountFils: number; amountText: string }>;
}

export interface PaymentDatesResponse {
  header: PaymentDatesHeader;
  rows: PaymentDatesRow[];
  overdueScheduleGroups: OverdueScheduleGroup[];
  /** §2.7 «يحتاجك»: دفعات الموعد المفتوحة التي اقترب موعدها (قبل
   * الاستحقاق بثلاثة أيام فأقل) أو فاته وبقيت مفتوحة — تبقى حتى تُدفع
   * أو تُتخطى؛ مصدرها «schedule» وحده (الديون بلا تخطٍّ فلا تدخل). */
  needsYou: PaymentDatesRow[];
  /** أمر «مواعيد الدفع» 30/12/2026 (د2): يوجد موعد نشط (لم يُوقف قبل
   * اليوم) — الحقل الواحد الذي يميّز «دفعت كل مواعيد هذا الشهر» (مواعيد
   * موجودة ولا شيء يستحق حتى آخر الشهر) عن «لا مواعيد دفع» (§3.4). */
  hasSchedules: boolean;
}

function bucketOf(dueOn: string, today: string, weekEnd: string, monthEnd: string): PaymentDatesBucket {
  if (dueOn < today) return "overdue";
  if (dueOn <= weekEnd) return "this_week";
  if (dueOn <= monthEnd) return "later_this_month";
  return "next_month";
}

/** أفق القائمة: نهاية الشهر التالي (مجموعة «الشهر القادم» آخرها). */
function nextMonthEndOf(today: string): string | null {
  const nextMonthFirst = localDatePlusMonthsClamped(`${today.slice(0, 7)}-01`, 1);
  return nextMonthFirst === null ? null : localDateMonthEnd(nextMonthFirst.slice(0, 7));
}

/** أ2 (أمر «اسأل مايكرو» 31/12/2026): ما تحتاجه «مواعيد الدفع» من القاعدة —
 * قراءة واحدة لمرة واحدة، ثم الحساب خالص فوقها (paymentDatesOf)؛ الحساب
 * والأرقام كما كانت حرفياً والمكان وحده تغيّر. */
export interface PaymentDatesData {
  datedLines: Array<{ id: string; kind: string; counterparty_name: string | null; due_on: string }>;
  schedules: Array<{
    id: string;
    name: string;
    amount_minor: string | number;
    first_due_on: string;
    repeat: string;
    category: string;
    stopped_on: string | null;
  }>;
  occurrences: Array<{ schedule_id: string; due_on: string; amount_minor: string | number; status: string }>;
}

export async function loadPaymentDatesData(sql: postgres.Sql, projectId: string): Promise<PaymentDatesData> {
  /* الديون المؤرَّخة المفتوحة (§2.2): by_me بلا customer_refund. */
  const datedLines = (await sql`
    SELECT id, kind, counterparty_name, due_on::text AS due_on
    FROM balance_line
    WHERE project_id = ${projectId} AND due_on IS NOT NULL AND direction = 'by_me'
      AND kind <> 'customer_refund'`) as unknown as PaymentDatesData["datedLines"];
  const schedules = (await sql`
    SELECT id, name, amount_minor, first_due_on::text AS first_due_on, repeat, category, stopped_on::text AS stopped_on
    FROM payment_schedule WHERE project_id = ${projectId}
    ORDER BY first_due_on, name`) as unknown as PaymentDatesData["schedules"];
  const occurrences = (await sql`
    SELECT schedule_id, due_on::text AS due_on, amount_minor, status
    FROM payment_occurrence WHERE project_id = ${projectId}`) as unknown as PaymentDatesData["occurrences"];
  return { datedLines, schedules, occurrences };
}

/** قراءة «مواعيد الدفع» كاملة: القائمة والرأس والمجموعات المجمّعة. */
export async function readPaymentDates(
  sql: postgres.Sql,
  projectId: string,
  today: string,
): Promise<PaymentDatesResponse> {
  const figures = await computeManageFigures(sql, projectId, today, "month");
  const data = await loadPaymentDatesData(sql, projectId);
  return paymentDatesOf(figures, data, today);
}

/** أ2: الحساب الخالص لـ«مواعيد الدفع» فوق أرقام اللوحة (المتبقي لكل سطر)
 * وبيانات المواعيد — بلا استعلام. */
export function paymentDatesOf(
  figures: Pick<ManageFiguresResponse, "balanceLines" | "flags" | "totalBalance">,
  data: PaymentDatesData,
  today: string,
): PaymentDatesResponse {
  const monthEnd = localDateMonthEnd(today.slice(0, 7)) ?? today;
  const weekEnd = localDatePlusDays(today, 6) ?? today;
  const horizon = nextMonthEndOf(today) ?? monthEnd;

  const { datedLines } = data;
  const outstandingByLine = new Map(figures.balanceLines.map(line => [line.id, line.outstandingFils]));

  const rows: PaymentDatesRow[] = [];
  let dueUntilMonthEndFils = 0;

  for (const line of datedLines) {
    const outstanding = outstandingByLine.get(String(line.id)) ?? 0;
    if (outstanding <= 0 || line.due_on > horizon) continue;
    rows.push({
      source: "debt",
      lineId: String(line.id),
      kind: line.kind,
      name: line.counterparty_name ?? "",
      dueOn: line.due_on,
      amountFils: outstanding,
      amountText: moneyFigure(outstanding).text,
      bucket: bucketOf(line.due_on, today, weekEnd, monthEnd),
    });
    if (line.due_on <= monthEnd) dueUntilMonthEndFils += outstanding;
  }

  /* المواعيد: تعريفها ودفعاتها المجسَّدة — والمفتوحة منها (مجسَّدة أو
   * مشتقّة PS-1) حتى الأفق؛ وما بعد stopped_on لا يُشتق (PS-10). */
  const { schedules, occurrences } = data;
  const occurrenceBy = new Map(occurrences.map(o => [`${o.schedule_id}|${o.due_on}`, o] as const));

  const missedBySchedule = new Map<string, { dueOn: string; amountFils: number; amountText: string }[]>();

  for (const schedule of schedules) {
    const repeat = schedule.repeat === "monthly" ? "monthly" : "none";
    const stoppedOn = schedule.stopped_on;
    const derivedThrough = stoppedOn !== null && stoppedOn < horizon ? stoppedOn : horizon;
    const derived = scheduleDueDatesThrough(schedule.first_due_on, repeat, derivedThrough);
    const seen = new Set<string>();
    for (const dueOn of derived) {
      seen.add(dueOn);
      const row = occurrenceBy.get(`${schedule.id}|${dueOn}`);
      if (row !== undefined && row.status !== "open") continue;
      const amountFils = row === undefined ? Number(schedule.amount_minor) : Number(row.amount_minor);
      pushScheduleRow(rows, {
        scheduleId: String(schedule.id),
        name: String(schedule.name),
        repeat,
        category: String(schedule.category),
        dueOn,
        amountFils,
        bucket: bucketOf(dueOn, today, weekEnd, monthEnd),
      });
      if (dueOn <= monthEnd) dueUntilMonthEndFils += amountFils;
      if (dueOn < today) {
        const missed = missedBySchedule.get(String(schedule.id)) ?? [];
        missed.push({ dueOn, amountFils, amountText: moneyFigure(amountFils).text });
        missedBySchedule.set(String(schedule.id), missed);
      }
    }
    /* صفوف مفتوحة جُسِّدت خارج الاشتقاق (مثلاً بعد تعديل first_due_on)
     * داخل الأفق: حالتها الحقيقة تظهر كما هي. */
    for (const o of occurrences) {
      if (String(o.schedule_id) !== String(schedule.id) || o.status !== "open" || seen.has(o.due_on)) {
        continue;
      }
      if (o.due_on > horizon) continue;
      if (stoppedOn !== null && o.due_on > stoppedOn) continue;
      const amountFils = Number(o.amount_minor);
      pushScheduleRow(rows, {
        scheduleId: String(schedule.id),
        name: String(schedule.name),
        repeat,
        category: String(schedule.category),
        dueOn: o.due_on,
        amountFils,
        bucket: bucketOf(o.due_on, today, weekEnd, monthEnd),
      });
      if (o.due_on <= monthEnd) dueUntilMonthEndFils += amountFils;
      if (o.due_on < today) {
        const missed = missedBySchedule.get(String(schedule.id)) ?? [];
        missed.push({ dueOn: o.due_on, amountFils, amountText: moneyFigure(amountFils).text });
        missedBySchedule.set(String(schedule.id), missed);
      }
    }
  }

  rows.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.name.localeCompare(b.name));

  /* §2.7 «يحتاجك»: نافذة الثلاثة أيام قبل الاستحقاق — وما دخلها يبقى ما
   * دام مفتوحاً حتى لو فات موعده (الصفوف لا تحوي إلا المفتوح أصلاً:
   * المدفوعة والمتخطاة استُبعدت فوق)، بلا إشعار خارجي في هذا الإصدار. */
  const needsYouThrough = localDatePlusDays(today, 3) ?? today;
  const needsYou = rows.filter(row => row.source === "schedule" && row.dueOn <= needsYouThrough);

  /* 2.6: سؤال واحد مجمّع للموعد الذي فاتت منه عدة دفعات (missed ≥ 2). */
  const overdueScheduleGroups: OverdueScheduleGroup[] = [];
  for (const schedule of schedules) {
    const missed = missedBySchedule.get(String(schedule.id)) ?? [];
    if (missed.length < 2) continue;
    overdueScheduleGroups.push({
      scheduleId: String(schedule.id),
      name: String(schedule.name),
      category: String(schedule.category),
      missedCount: missed.length,
      missed,
    });
  }

  /* رأس الصفحة (§2.5): الرصيد من موديول القراءة الواحد؛ صندوق مجهول
   * يخفي الرصيد والباقي ويبقى «عليك حتى» (L10). */
  const unknownBalance = figures.flags.unknownBalance;
  const balanceFils = unknownBalance ? null : figures.totalBalance.fils;
  const remainsAfterFils = unknownBalance ? null : (balanceFils ?? 0) - dueUntilMonthEndFils;
  const header: PaymentDatesHeader = {
    today,
    monthEnd,
    monthEndText: formatDateR21(monthEnd),
    balanceFils,
    balanceText: balanceFils === null ? null : moneyFigure(balanceFils).text,
    dueUntilMonthEndFils,
    dueUntilMonthEndText: moneyFigure(dueUntilMonthEndFils).text,
    remainsAfterFils,
    remainsAfterText: remainsAfterFils === null ? null : moneyFigure(remainsAfterFils).text,
    negative: remainsAfterFils !== null && remainsAfterFils < 0,
    unknownBalance,
  };

  /* د2: موعد نشط واحد يكفي لتمييز «دفعت كل مواعيد هذا الشهر» — والموقوف
   * (في اليوم أو قبله) ليس موعداً قائماً: إيقاف آخر موعد اليوم يظهر
   * «لا مواعيد دفع» الصادقة لا «دفعت كل مواعيد هذا الشهر». ما دُفع منه
   * باقٍ في الصفوف كما هو (PS-10). */
  const hasSchedules = schedules.some(
    schedule => schedule.stopped_on === null || schedule.stopped_on > today,
  );

  return { header, rows, overdueScheduleGroups, needsYou, hasSchedules };
}

function pushScheduleRow(
  rows: PaymentDatesRow[],
  input: {
    scheduleId: string;
    name: string;
    repeat: PaymentRepeat;
    category: string;
    dueOn: string;
    amountFils: number;
    bucket: PaymentDatesBucket;
  },
): void {
  rows.push({
    source: "schedule",
    scheduleId: input.scheduleId,
    repeat: input.repeat,
    category: input.category,
    name: input.name,
    dueOn: input.dueOn,
    amountFils: input.amountFils,
    amountText: moneyFigure(input.amountFils).text,
    bucket: input.bucket,
  });
}

/** PS-11: «موعداً مفتوحاً مقترحاً» — دفعة مفتوحة بالتصنيف نفسه تستحق
 * خلال 10 أيام (L11: بعد 4 أيام — الخيار ظاهر وغير محدد؛ لا إغلاق
 * تلقائي). أقرب استحقاق أولاً؛ null حين لا شيء. */
export async function readExpenseOccurrenceSuggestion(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  category: string,
): Promise<{
  occurrence: {
    scheduleId: string;
    name: string;
    dueOn: string;
    amountFils: number;
    amountText: string;
  } | null;
}> {
  const through = localDatePlusDays(today, 10) ?? today;
  const schedules = (await sql`
    SELECT id, name, amount_minor, first_due_on::text AS first_due_on, repeat, stopped_on::text AS stopped_on
    FROM payment_schedule
    WHERE project_id = ${projectId} AND category = ${category}
    ORDER BY first_due_on, name`) as Array<{
    id: string;
    name: string;
    amount_minor: string | number;
    first_due_on: string;
    repeat: string;
    stopped_on: string | null;
  }>;
  const occurrences = (await sql`
    SELECT schedule_id, due_on::text AS due_on, amount_minor, status
    FROM payment_occurrence WHERE project_id = ${projectId}`) as Array<{
    schedule_id: string;
    due_on: string;
    amount_minor: string | number;
    status: string;
  }>;
  const occurrenceBy = new Map(occurrences.map(o => [`${o.schedule_id}|${o.due_on}`, o] as const));

  let best: { dueOn: string; scheduleId: string; name: string; amountFils: number } | null = null;
  for (const schedule of schedules) {
    const repeat = schedule.repeat === "monthly" ? "monthly" : "none";
    const horizon =
      schedule.stopped_on !== null && schedule.stopped_on < through ? schedule.stopped_on : through;
    for (const dueOn of scheduleDueDatesThrough(schedule.first_due_on, repeat, horizon)) {
      if (dueOn < today || dueOn > through) continue;
      const row = occurrenceBy.get(`${schedule.id}|${dueOn}`);
      if (row !== undefined && row.status !== "open") continue;
      const amountFils = row === undefined ? Number(schedule.amount_minor) : Number(row.amount_minor);
      if (best === null || dueOn < best.dueOn) {
        best = { dueOn, scheduleId: String(schedule.id), name: String(schedule.name), amountFils };
      }
    }
  }
  if (best === null) return { occurrence: null };
  return {
    occurrence: {
      scheduleId: best.scheduleId,
      name: best.name,
      dueOn: best.dueOn,
      amountFils: best.amountFils,
      amountText: moneyFigure(best.amountFils).text,
    },
  };
}

/** R-21 نص→نص صرف (مقطعا التاريخ يعاد ترتيبهما) — كعرض التقويم. */
function formatDateR21(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  return match === null ? isoDate : `${match[3]}/${match[2]}/${match[1]}`;
}
