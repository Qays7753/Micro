/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): من الوحدات إلى الصفوف —
 * مفاتيح التقسيم (يوم ويوم أسبوع وأسبوع يبدأ الأحد وشهر، نوع مصروف، الاسم
 * الموحّد، المنتج، الصندوق، العملية، الطلب، الموعد)، وما يفتحه كل صف،
 * والترتيب (الزمني بتسلسل الوقت وباقيه الأكبر أولاً، ثم sort إن طُلب)،
 * والمتوسط اليومي لكل دلو زمني بعدد أيامه داخل النافذة المقروءة.
 */
import type { AskGroupBy, AskMeasure, AskRow, AskValue } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { divFils } from "../../../../../../src/domain/manage/money/index.js";
import { daysInclusive } from "../../../../../../src/domain/manage/figures/index.js";
import {
  localDateDayNumber,
  localDateMonthEnd,
  localDatePlusDays,
  localDateWeekdayIndex,
} from "../../../../../../src/domain/shared/index.js";
import { topProductEntries } from "../../manage/readModel.js";
import type { AskSort } from "./askValidate.js";
import type { AskCall } from "./askCall.js";
import {
  nameKey,
  opOf,
  personMatches,
  rowOf,
  sumUnits,
  type Group,
  type SumBy,
  type Unit,
} from "./askUnits.js";

export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const TIME_GROUPS: ReadonlySet<AskGroupBy> = new Set(["day", "week", "month", "weekday"]);

export interface Keyed {
  key: string | null;
  label: string | null;
}

/** آخر نسخة من العملية: المعدَّلة ومعها أصلها صف واحد بمبلغها الحالي. */
function lastVersionOf(call: AskCall, operationId: string): string {
  const seen = new Set<string>();
  let id = operationId;
  while (!seen.has(id)) {
    seen.add(id);
    id = call.d.reversedBy.get(id) ?? id;
  }
  return id;
}

/** صفوف العمليات: الملغاة (مجموعها صفر) ليست صفاً، ولكل صف نوع مصروفه. */
export function operationGroups(groups: readonly Group[], by: SumBy): Group[] {
  return groups.filter(g => sumUnits(g.units, by) !== 0);
}

/** نوع المصروف في صف عملية، من أحدث وحداتها. */
export function categoryOfGroup(g: Group): string | null {
  return g.units.reduce<string | null>((last, u) => u.category ?? last, null);
}

/** مفتاح الوحدة في تقسيمها — null بلا مفتاح (بلا تاريخ، أو بلا اسم). */
export function keyOf(call: AskCall, groupBy: AskGroupBy, u: Unit): Keyed {
  const noDate: Keyed = { key: null, label: null };
  switch (groupBy) {
    case "day":
      return u.on === null ? noDate : { key: u.on, label: null };
    case "weekday":
      return u.on === null ? noDate : { key: WEEKDAY_KEYS[localDateWeekdayIndex(u.on) ?? 0], label: null };
    case "week":
      return u.on === null
        ? noDate
        : { key: localDatePlusDays(u.on, -(localDateWeekdayIndex(u.on) ?? 0)), label: null };
    case "month":
      return u.on === null ? noDate : { key: u.on.slice(0, 7), label: null };
    case "category": {
      /* بلا نوع مصروف (سحب، سداد…): مفتاح نوع العملية حتى لا يندمج في نوع. */
      const op = opOf(call.d, u.operationId);
      return { key: u.category ?? (op === undefined ? "none" : `op:${op.kind}`), label: null };
    }
    case "person":
      /* الدفعات المقدمة دين بلا شخص: سطر وحده بمفتاحه. */
      if (u.lineId === "prepayments") return { key: "prepayments", label: null };
      return { key: nameKey(u.person), label: u.person };
    case "product":
      return { key: u.productId, label: u.title };
    case "box":
      return { key: u.box, label: null };
    case "operation":
      return { key: u.operationId === null ? null : lastVersionOf(call, u.operationId), label: u.title };
    case "order":
      return { key: u.saleId, label: u.title };
    case "schedule":
      return { key: u.scheduleId ?? (u.lineId === null ? null : `line:${u.lineId}`), label: u.title };
  }
}

/** ما يفتحه الضغط على الصف. */
export function openOf(groupBy: AskGroupBy, key: string): AskRow["open"] | undefined {
  switch (groupBy) {
    case "operation":
    case "order":
    case "product":
      return { kind: groupBy, id: key };
    case "person":
      return { kind: "person", id: key };
    case "schedule":
      return key.startsWith("line:") ? undefined : { kind: "schedule", id: key };
    default:
      return undefined;
  }
}

const WEEKDAY_FIRST = (key: string) => (WEEKDAY_KEYS as readonly string[]).indexOf(key);

function timeFirst(a: AskRow, b: AskRow): number {
  /* أيام الأسبوع بترتيبها من الأحد؛ وباقي الدلاء الزمنية بالمفتاح (تاريخ). */
  const ia = WEEKDAY_FIRST(a.key);
  const ib = WEEKDAY_FIRST(b.key);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  return a.key.localeCompare(b.key);
}

/** ترتيب الصفوف: sort إن طُلب؛ وإلا الزمني تسلسلاً والباقي الأكبر أولاً؛
 * * وقياس التعادل بالمفتاح (حتمي). */
export function sortRows(
  rows: AskRow[],
  sort: AskSort | undefined,
  groupBy: AskGroupBy | undefined,
): AskRow[] {
  const byKey = (a: AskRow, b: AskRow) => a.key.localeCompare(b.key);
  const byValue = (a: AskRow, b: AskRow) => a.value.amount - b.value.amount || byKey(a, b);
  const byOn = (a: AskRow, b: AskRow) => (a.on ?? "").localeCompare(b.on ?? "") || byKey(a, b);
  switch (sort) {
    case "largest":
      return rows.sort((a, b) => -byValue(a, b));
    case "smallest":
      return rows.sort(byValue);
    case "newest":
      return rows.sort((a, b) => -byOn(a, b));
    case "oldest":
      return rows.sort(byOn);
    default:
      if (groupBy !== undefined && TIME_GROUPS.has(groupBy)) return rows.sort(timeFirst);
      return rows.sort((a, b) => -byValue(a, b));
  }
}

/** نهاية الشهر من مفتاح YYYY-MM — بنواة التاريخ (لا تركيب نصي). */
function monthBounds(key: string): [string, string] | null {
  const start = `${key}-01`;
  return localDateDayNumber(start) === null ? null : [start, localDateMonthEnd(key) ?? start];
}

/** المتوسط اليومي: القيمة ÷ أيام النافذة المقروءة؛ وصف الدلو الزمني ÷ أيام
 * هذا الدلو داخل النافذة (مبيعات كل يوم أسبوع ÷ عدد مراته — §4 «24»). */
export function averageByDay(
  rows: AskRow[],
  groupBy: AskGroupBy | undefined,
  unit: AskValue["unit"],
  from: string,
  through: string,
): AskRow[] {
  const windowDays = Math.max(daysInclusive(from, through), 1);
  const dayOf = (d: string) => localDateDayNumber(d) ?? 0;
  const clippedDays = (start: string, end: string) =>
    Math.max(Math.min(dayOf(end), dayOf(through)) - Math.max(dayOf(start), dayOf(from)) + 1, 1);
  const weekdayCount = (key: string): number => {
    const index = WEEKDAY_FIRST(key);
    let count = 0;
    for (let d = from; ; d = localDatePlusDays(d, 1) ?? through) {
      if ((localDateWeekdayIndex(d) ?? 0) === index) count += 1;
      if (d >= through) break;
    }
    return Math.max(count, 1);
  };
  const scaled = (row: AskRow, days: number): AskRow => ({
    ...row,
    value: { unit, amount: divFils(row.value.amount, days) },
  });
  if (groupBy === undefined || !TIME_GROUPS.has(groupBy)) return rows.map(row => scaled(row, windowDays));
  return rows.map(row => {
    if (groupBy === "day") return scaled(row, 1);
    if (groupBy === "weekday") return scaled(row, weekdayCount(row.key));
    if (groupBy === "week")
      return scaled(row, clippedDays(row.key, localDatePlusDays(row.key, 6) ?? row.key));
    const bounds = monthBounds(row.key);
    return bounds === null ? scaled(row, windowDays) : scaled(row, clippedDays(bounds[0], bounds[1]));
  });
}

/** صف قائمة (وضع أو مواعيد أو مكونات): مفتاحه معرّف ثابت وما يفتحه. */
export function listRow(measure: AskMeasure, u: Unit, by: SumBy): AskRow {
  const amount = by === "count" ? u.count : by === "milli" ? u.milli : u.fils;
  const open =
    u.saleId !== null
      ? ({ kind: "order", id: u.saleId } as const)
      : u.scheduleId !== null
        ? ({ kind: "schedule", id: u.scheduleId } as const)
        : u.lineId !== null && u.lineId !== "prepayments"
          ? ({ kind: "person", id: u.lineId } as const)
          : undefined;
  return rowOf(
    measure === "balance"
      ? (u.box ?? "cash")
      : (u.scheduleId ?? u.lineId ?? u.saleId ?? u.productId ?? u.title ?? "row"),
    u.title,
    amount,
    by,
    { on: u.on, box: measure === "balance" ? u.box : null, open },
  );
}

/** صفوف تقسيم منتج على مقياس مال (بيع أو صافي): حصة كل منتج من صافي إيراد
 * الطلبات المسلَّمة — التوزيع نفسه الذي تعرضه شاشة «الأعلى مبيعاً». */
export function productRows(
  call: AskCall,
  range: PeriodRange | null,
  filter: { personName?: string },
): AskRow[] {
  const r = range ?? { kind: "since_start", from: "0001-01-01", to: call.today };
  return topProductEntries(call.d.s, r, sale => personMatches(filter, sale.customer_name)).map(e => ({
    key: e.productId,
    label: call.d.products.find(p => p.id === e.productId)?.name ?? e.name,
    value: { unit: "fils", amount: e.valueFils },
    open: { kind: "product", id: e.productId },
  }));
}
