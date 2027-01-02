/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): `answerAskRequests` — الطريق
 * الواحد لأي رقم مالي في مايكرو لأي فترة: لكل طلب AskFigureAnswer. قراءة
 * واحدة للبيانات لكل نداء (loadAskData) ثم كل الطلبات منها.
 *
 * تسلسل جواب المقياس: تحقق الطلب ← الفترة (المال بلا فترة = الشهر الحالي
 * معلناً في الجواب) ← وحدات المقياس ← تصفية الاسم ← ما ينقص البيانات دائماً
 * ← الصفوف (تقسيم أو قائمة) والترتيب والحد (5 عند التقسيم) ← المتوسط اليومي
 * ← المقارنة بالقاعدة نفسها ← سرد العمليات (مجموعها يساوي الرقم بالإشارة).
 * فترة كلها قبل أول بيانات المشروع = no_data بلا رقم (لا صفر موهم).
 */
import type postgres from "postgres";
import type {
  AskFigureAnswer,
  AskFigureRequest,
  AskFilter,
  AskMeasureRequest,
  AskPeriod,
  AskRow,
  AskValue,
} from "../../../../../../src/domain/ask/index.js";
import {
  daysInclusive,
  periodRangeOf,
  type PeriodRange,
} from "../../../../../../src/domain/manage/figures/index.js";
import { divFils } from "../../../../../../src/domain/manage/money/index.js";
import { percentCentiOf } from "../../manage/readModel.js";
import { loadAskData } from "./askData.js";
import { newAskCall, type AskCall } from "./askCall.js";
import { commonGaps } from "./askGaps.js";
import { measureOutcome, MEASURE_KIND, type MeasureKind } from "./askMeasures.js";
import { askPeriodEcho, askRangeOf, badRequest, compareRangeOf } from "./askPeriods.js";
import { answerReport } from "./askReports.js";
import {
  averageByDay,
  categoryOfGroup,
  keyOf,
  operationGroups,
  listRow,
  openOf,
  productRows,
  sortRows,
} from "./askRows.js";
import { LIST_MEASURES, validateRequest } from "./askValidate.js";
import { groupUnits, groupRow, operationsOf, personMatches, type Outcome, type SumBy } from "./askUnits.js";

const MAX_REQUESTS = 6;

function sumByOf(unit: AskValue["unit"]): SumBy {
  return unit === "count" ? "count" : unit === "milli" ? "milli" : "fils";
}

/** تصفية الاسم على وحدات المقاييس المالية. الوضع والطلبات والمنتجات تُصفّي
 * داخلها: وحدة المنتج بلا اسم، والمعدل ليس مجموع وحداته، فلا تُعاد هنا. */
function applyPersonFilter(outcome: Outcome, filter: AskFilter, kind: MeasureKind): Outcome {
  if (filter.personName === undefined || kind !== "money") return outcome;
  const by = sumByOf(outcome.unit);
  const units = outcome.units.filter(u => personMatches(filter, u.person));
  let amount: number | null = outcome.amount === null ? null : 0;
  for (const u of units)
    amount = (amount ?? 0) + (by === "count" ? u.count : by === "milli" ? u.milli : u.fils);
  return { ...outcome, units, amount, itemsCount: units.length };
}

function echoPeriod(
  requestPeriod: AskPeriod | undefined,
  range: PeriodRange | null,
  kind: string,
  today: string,
): AskPeriod | null {
  if (range === null) return kind === "position" ? null : askPeriodEcho(requestPeriod);
  if (requestPeriod !== undefined) return askPeriodEcho(requestPeriod);
  /* مقياس مال بلا فترة: الشهر الحالي معلناً. */
  return { kind: "month", from: range.from, to: range.to };
}

function emptyAnswer(
  status: AskFigureAnswer["status"],
  extra: Pick<AskFigureAnswer, "missing" | "period" | "itemsCount" | "gaps">,
): AskFigureAnswer {
  return {
    status,
    ...(extra.missing === undefined ? {} : { missing: extra.missing }),
    period: extra.period,
    compare: null,
    value: null,
    itemsCount: extra.itemsCount,
    rows: [],
    rowsTotal: 0,
    operations: [],
    operationsTotal: 0,
    facts: {},
    gaps: extra.gaps,
  };
}

/** الرقم السابق لكل صف («ما المصاريف التي ارتفعت؟»): التقسيم نفسه على فترة
 * المقارنة. الدلاء الزمنية وقوائم المنتجات بلا سابق لكل صف. */
function withPrevious(
  call: AskCall,
  rows: AskRow[],
  groupBy: AskMeasureRequest["groupBy"],
  before: Outcome,
  by: SumBy,
  perDay: (sum: number) => number,
): AskRow[] {
  if (groupBy !== "category" && groupBy !== "person" && groupBy !== "box") return rows;
  const sums = new Map<string, number>();
  for (const u of before.units) {
    const key = keyOf(call, groupBy, u).key;
    if (key === null) continue;
    sums.set(key, (sums.get(key) ?? 0) + (by === "count" ? u.count : by === "milli" ? u.milli : u.fils));
  }
  return rows.map(row => ({
    ...row,
    previous: { unit: row.value.unit, amount: perDay(sums.get(row.key) ?? 0) },
  }));
}

/** المقاييس التي تدخل فيها تكلفة المنتجات: ملاحظة «منتجات بلا تكلفة» تُذكر معها وحدها. */
const COST_MEASURES: ReadonlySet<string> = new Set([
  "net_profit",
  "net_worth",
  "product_profit",
  "unit_profit",
  "unit_cost",
  "component_costs",
]);

/** جواب طلب مقياس واحد (طلب متحقق). */
export function answerMeasure(call: AskCall, index: number, request: AskMeasureRequest): AskFigureAnswer {
  const measure = request.measure;
  const kind = MEASURE_KIND[measure];
  const filter: AskFilter = request.filter ?? {};
  const periodEcho = (range: PeriodRange | null) => echoPeriod(request.period, range, kind, call.today);

  const range = askRangeOf(request.period, call.today, index);
  const usedRange = range ?? (kind === "money" ? periodRangeOf("month", call.today) : null);
  const outcome = applyPersonFilter(measureOutcome(measure, call, usedRange, filter), filter, kind);
  const gaps = commonGaps(call, usedRange, usedRange !== null, COST_MEASURES.has(measure));

  /* مدخلات ناقصة أو هدف غير موجود: لا رقم. */
  if (outcome.status === "needs_input" || outcome.status === "not_found") {
    return emptyAnswer(outcome.status, {
      missing: outcome.missing,
      period: periodEcho(null),
      itemsCount: 0,
      gaps,
    });
  }

  /* فترة كلها قبل أول بيانات المشروع: لا رقم، ويُذكر أول يوم. */
  if (usedRange !== null && usedRange.kind !== "since_start" && usedRange.to < call.d.s.firstDate) {
    if (!gaps.some(g => g.kind === "no_data_in_period"))
      gaps.push({ kind: "no_data_in_period", firstOn: call.d.s.firstDate });
    return emptyAnswer("no_data", { period: periodEcho(usedRange), itemsCount: 0, gaps });
  }
  /* ثغرة المقياس تُذكر مرة (تكلفة المنتجات تأتي من المقياس إن ذكرها، وإلا
   * من المشترك). */
  if (outcome.gaps.some(g => g.kind === "products_without_cost")) {
    const common = gaps.findIndex(g => g.kind === "products_without_cost");
    if (common !== -1) gaps.splice(common, 1);
  }
  gaps.push(...outcome.gaps);

  const by = sumByOf(outcome.unit);
  const groupBy = request.groupBy;
  const personsAsked = groupBy === "person" || filter.personName !== undefined;
  let rowsTotal = 0;
  let rows: AskRow[] = [];
  let unnamed = 0;
  if (groupBy === "product" && kind === "money") {
    rows = productRows(call, usedRange, filter);
    rowsTotal = rows.length;
  } else if (groupBy !== undefined) {
    const keys = outcome.units.map(u => keyOf(call, groupBy, u));
    const grouped = groupUnits(
      outcome.units,
      (_u, i) => keys[i]!.key,
      (_u, i) => keys[i]!.label,
    );
    unnamed = grouped.unkeyed;
    const groups = groupBy === "operation" ? operationGroups(grouped.groups, by) : grouped.groups;
    rowsTotal = groups.length;
    rows = groups.map(g => {
      const row = groupRow(g, by, openOf(groupBy, g.key));
      const category = groupBy === "operation" ? categoryOfGroup(g) : null;
      return category === null ? row : { ...row, category };
    });
  } else if (LIST_MEASURES.has(measure)) {
    rows = outcome.units.map(u => listRow(measure, u, by));
    rowsTotal = rows.length;
  }
  if (personsAsked && unnamed > 0) gaps.push({ kind: "unnamed_operations", count: unnamed });
  rows = sortRows(rows, request.sort, groupBy).slice(0, request.limit ?? (groupBy === undefined ? 50 : 5));

  const through = usedRange === null ? call.today : usedRange.to < call.today ? usedRange.to : call.today;
  const elapsedFrom =
    usedRange === null ? call.today : usedRange.kind === "since_start" ? call.d.s.firstDate : usedRange.from;
  const elapsedDays = Math.max(daysInclusive(elapsedFrom, through), 1);

  /* «أكثر يوم» (3-CALCULATIONS §4 «24»): يلزم 28 يوماً مسجلاً على الأقل — من
   * أول يوم في بيانات المشروع لا من أول الفترة المطلوبة. */
  const recordedFrom = elapsedFrom < call.d.s.firstDate ? call.d.s.firstDate : elapsedFrom;
  const recordedDays = Math.max(daysInclusive(recordedFrom, through), 1);
  if (groupBy === "weekday" && request.average === "day" && recordedDays < 28) {
    return emptyAnswer("unknown", {
      period: periodEcho(usedRange),
      itemsCount: outcome.itemsCount,
      gaps: [...gaps, { kind: "too_few_days", days: recordedDays }],
    });
  }
  const average = request.average === "day" && outcome.unit !== "centi";
  const value: AskValue | null =
    outcome.amount === null
      ? null
      : { unit: outcome.unit, amount: average ? divFils(outcome.amount, elapsedDays) : outcome.amount };
  if (average) {
    rows = averageByDay(
      rows,
      groupBy,
      outcome.unit,
      groupBy === "weekday" ? recordedFrom : elapsedFrom,
      through,
    );
  }

  /* المقارنة: المقياس نفسه على فترة المقارنة بالتصفية نفسها. فترة تبدأ قبل
   * أول بيانات المشروع: لا مقارنة — قاعدة الشاشة نفسها (periodComparison). */
  let compare: AskFigureAnswer["compare"] = null;
  if (request.compare !== undefined && usedRange !== null) {
    const compareRange = compareRangeOf(request.compare, usedRange, call.today, index);
    if (compareRange !== null && compareRange.from >= call.d.s.firstDate) {
      const before = applyPersonFilter(measureOutcome(measure, call, compareRange, filter), filter, kind);
      const compareDays = Math.max(daysInclusive(compareRange.from, compareRange.to), 1);
      const perDay = (sum: number) => (average ? divFils(sum, compareDays) : sum);
      const previousAmount = before.amount === null ? null : perDay(before.amount);
      /* رقم المقارنة مجهول: لا مقارنة (لا صفر). */
      if (previousAmount !== null) {
        compare = {
          period: { kind: "range", from: compareRange.from, to: compareRange.to },
          value: { unit: outcome.unit, amount: previousAmount },
          changeCenti:
            previousAmount <= 0 || outcome.amount === null
              ? null
              : percentCentiOf((value?.amount ?? 0) - previousAmount, previousAmount),
        };
        rows = withPrevious(call, rows, groupBy, before, by, perDay);
      }
    }
  }

  const ops = kind === "money" ? operationsOf(outcome.units, call.d) : { operations: [], operationsTotal: 0 };
  const status =
    outcome.status ?? (value === null ? (outcome.unit === "centi" ? "no_data" : "unknown") : "ok");
  return {
    status,
    period: periodEcho(usedRange),
    value,
    itemsCount: outcome.itemsCount,
    compare,
    rows,
    rowsTotal,
    operations: ops.operations,
    operationsTotal: ops.operationsTotal,
    facts: {},
    gaps,
  };
}

/** كل الطلبات بترتيبها — قراءة واحدة للبيانات لكل نداء، لا لكل طلب. */
export async function answerAskRequests(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  requests: readonly unknown[],
): Promise<AskFigureAnswer[]> {
  if (!Array.isArray(requests) || requests.length === 0) badRequest(-1, "requests_required");
  if (requests.length > MAX_REQUESTS) badRequest(-1, "too_many_requests", { max: MAX_REQUESTS });
  const validated = requests.map((request, index) => validateRequest(request, index)) as AskFigureRequest[];
  const d = await loadAskData(sql, projectId, today);
  const call = newAskCall(d);
  return validated.map((request, index) =>
    request.type === "measure" ? answerMeasure(call, index, request) : answerReport(call, index, request),
  );
}
