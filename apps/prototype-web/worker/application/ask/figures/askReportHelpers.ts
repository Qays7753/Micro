/**
 * أ3 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): أدوات التقارير المشتركة — جواب
 * بحقائق ASK_REPORT_FACTS حرفياً، والحالة «غير معروف» بحقائق null وسببها في
 * gaps (لا رقم تقريبي)، ومدخل ناقص بأسمائه، وتحقق المدخلات (AskReportParams)،
 * والفترة الافتراضية (الشهر الحالي معلناً)، وقراءة المنتجات ومدخلاتها
 * المشتركة بين تقارير الطلبات وتقارير المنتجات.
 */
import type {
  AskFigureAnswer,
  AskGap,
  AskPeriod,
  AskReportParams,
  AskRow,
  AskUnit,
} from "../../../../../../src/domain/ask/index.js";
import { periodRangeOf, type PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { localDatePlusMonthsClamped } from "../../../../../../src/domain/shared/index.js";
import { badRequest } from "./askPeriods.js";
import { nameKey } from "./askUnits.js";
import type { AskCall } from "./askCall.js";

export type Facts = Record<string, number | string | null>;

export interface ReportInput {
  call: AskCall;
  index: number;
  /** فترة التقرير: null = بلا فترة (وضع اليوم). */
  range: PeriodRange | null;
  params: AskReportParams;
  /** الفترة كما تُعرض في الجواب. */
  echo: AskPeriod | null;
  /** أسماء حقائق هذا التقرير (ASK_REPORT_FACTS). */
  factNames: readonly string[];
  /** الثغرات المشتركة المحسوبة مرة واحدة. */
  gaps: AskGap[];
}

export type ReportFn = (input: ReportInput) => AskFigureAnswer;

const PARAM_NUMBERS = ["orderNumber", "newPriceFils", "amountFils", "quantityMilli", "markupCenti"] as const;
const PARAM_STRINGS = ["personName", "productId", "componentName"] as const;

/** تحقق مدخلات تقرير: أسماء الحقول وأنواعها فقط؛ التقرير الذي يلزم مدخلاً
 * يطلبها needs_input. */
export function validateParams(params: unknown, index: number): AskReportParams {
  if (params === undefined || params === null) return {};
  if (typeof params !== "object" || Array.isArray(params)) badRequest(index, "params_not_object");
  for (const [key, value] of Object.entries(params)) {
    if ((PARAM_NUMBERS as readonly string[]).includes(key)) {
      if (!Number.isSafeInteger(value) || (value as number) <= 0)
        badRequest(index, "param_not_positive_integer", { field: key });
    } else if ((PARAM_STRINGS as readonly string[]).includes(key)) {
      if (typeof value !== "string" || value.length === 0)
        badRequest(index, "param_not_string", { field: key });
    } else {
      badRequest(index, "unknown_param", { field: key });
    }
  }
  return params as AskReportParams;
}

export interface AnswerParts {
  facts: Facts;
  /** القيمة (بالوحدة) أو null. */
  value: number | null;
  unit?: AskUnit;
  status?: AskFigureAnswer["status"];
  rows?: AskRow[];
  rowsTotal?: number;
  itemsCount?: number;
  missing?: string[];
  extraGaps?: AskGap[];
  verdict?: AskFigureAnswer["verdict"];
  period?: AskPeriod | null;
}

/** الجواب الكامل من الحقائق — الوحدة fils إلا في نسب (centi) وكمية (milli). */
export function reportAnswer(input: ReportInput, parts: AnswerParts): AskFigureAnswer {
  const rows = parts.rows ?? [];
  const unit = parts.unit ?? "fils";
  return {
    status: parts.status ?? "ok",
    ...(parts.missing === undefined ? {} : { missing: parts.missing }),
    period: parts.period === undefined ? input.echo : parts.period,
    value: parts.value === null ? null : { unit, amount: parts.value },
    itemsCount: parts.itemsCount ?? 0,
    compare: null,
    rows,
    rowsTotal: parts.rowsTotal ?? rows.length,
    operations: [],
    operationsTotal: 0,
    facts: parts.facts,
    ...(parts.verdict === undefined ? {} : { verdict: parts.verdict }),
    gaps: [...input.gaps, ...(parts.extraGaps ?? [])],
  };
}

/** كل الحقائق null — «غير معروف» مع سببه. */
export function unknownReport(
  input: ReportInput,
  extraGaps: AskGap[] = [],
  status: AskFigureAnswer["status"] = "unknown",
): AskFigureAnswer {
  const facts: Facts = {};
  for (const name of input.factNames) facts[name] = null;
  return reportAnswer(input, { facts, value: null, status, extraGaps });
}

/** مدخل ناقص: أسماء المدخلات وحقائق null — لا رقم. */
export function needsInput(names: string[], input: ReportInput): AskFigureAnswer {
  return reportAnswer(input, {
    facts: Object.fromEntries(input.factNames.map(name => [name, null])),
    value: null,
    status: "needs_input",
    missing: names,
  });
}

/** التقرير بلا فترة يقرأ الشهر الحالي. */
export function monthRangeOf(call: AskCall): PeriodRange {
  return periodRangeOf("month", call.today);
}

/** آخر 12 شهراً حتى اليوم (أول يوم خلف 11 شهراً مضموماً). */
export function lastTwelveMonths(call: AskCall): PeriodRange {
  const from = localDatePlusMonthsClamped(periodRangeOf("month", call.today).from, -11) ?? call.today;
  return { kind: "range", from, to: call.today };
}

export function echoOf(range: PeriodRange): AskPeriod {
  return { kind: "range", from: range.from, to: range.to };
}

/** منتجات المشروع كما حُمّلت (AskData). */
export type Product = ReturnType<typeof productsOf>[number];
export function productsOf(input: ReportInput) {
  return input.call.d.products;
}

export function missingOf(input: ReportInput, names: string[]): string[] {
  const p = input.params;
  const missing: string[] = [];
  if (names.includes("productId") && p.productId === undefined) missing.push("productId");
  if (names.includes("componentName") && p.componentName === undefined) missing.push("componentName");
  if (names.includes("newPriceFils") && p.newPriceFils === undefined) missing.push("newPriceFils");
  if (names.includes("markupCenti") && p.markupCenti === undefined) missing.push("markupCenti");
  if (names.includes("quantityMilli") && p.quantityMilli === undefined) missing.push("quantityMilli");
  if (names.includes("orderNumber") && p.orderNumber === undefined && p.personName === undefined)
    missing.push("orderNumber");
  return missing;
}

/** المنتجات الفعّالة التي فيها المكوّن (باسمه المحفوظ أو الحر) بعد توحيد الاسم. */
export function productsUsing(input: ReportInput, componentName: string): Product[] {
  const key = nameKey(componentName);
  return productsOf(input).filter(
    p => !p.archived && p.components.some(c => nameKey(c.savedName ?? c.name) === key),
  );
}

/** أعمده مقياس وحدة: السعر ناقص التكلفة، أو null بتكلفة مجهولة. */
export function unitProfitOf(p: Product): number | null {
  return p.unitCostFils === null ? null : p.unitPriceFils - p.unitCostFils;
}
