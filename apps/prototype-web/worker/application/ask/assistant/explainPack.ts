/**
 * حزمة الأرقام للشرح والاستشارة (أمر خادم المساعد الذكي 31/12/2026 — ذ6):
 * أرقام من `AskFigureSource` فقط (العقد: `requests` ← `AskFigureAnswer[]`)، ولكل
 * رقم رمز `{{fN}}` مع وحدته واتجاهه، والأسماء رموز «شخص N»، والملاحظات من
 * عمليات الحزمة فقط (≤ 200 حرف). النموذج لا يرى رقماً واحداً من المشروع
 * إلا في رمزه، ومايكرو يعيد الأرقام والأسماء قبل العرض.
 *
 * جدول الحزم (القسم 2 من 4-AI-INSTRUCTIONS.md) مبني على مقاييس العقد.
 */
import type {
  AskFigureAnswer,
  AskFigureRequest,
  AskPeriod,
  AskRow,
  AskValue,
} from "../../../../../../src/domain/ask/contract.js";
import type { AskExplainBody, AskTopic } from "../../../../../../src/domain/ask/conversation.js";
import { jodTextFromFils } from "../../../../../../src/domain/manage/money/fils.js";
import { utcDatePlusDays } from "../../../clock.ts";
import { createNameTokenizer, stripPhones, type NameTokenizer } from "./privacy.ts";

/** مصدر الأرقام: الطلبات بالترتيب ← الأجوبة بالترتيب. المساعد لا يصل إلى SQL. */
export type AskFigureSource = (requests: AskFigureRequest[]) => Promise<AskFigureAnswer[]>;

/** المصدر الافتراضي حين لا يكون مصدر الوكيل الأول مدموجاً: كل رقم غير متاح. */
export const unavailableFigureSource: AskFigureSource = async requests =>
  requests.map(request => ({
    status: "unknown",
    period: request.period ?? null,
    value: null,
    rows: [],
    rowsTotal: 0,
    operations: [],
    operationsTotal: 0,
    facts: {},
    gaps: [],
  }));

export interface PackFigure {
  token: string;
  label: string;
  value: AskValue;
  /** اتجاه التغيّر إن كان للرقم مقارنة: up / down / flat، وإلا null. */
  direction: "up" | "down" | "flat" | null;
}

export interface AskPack {
  /** سطر لكل رقم: «{{fN}} التسمية: القيمة (اتجاه)». */
  lines: string[];
  figures: Map<string, PackFigure>;
  names: NameTokenizer;
  /** ملاحظات العمليات في الحزمة (منظّفة، ≤ 200 حرف). */
  notes: string[];
  /** تنبيهات نقص البيانات. */
  gaps: string[];
}

/** أسماء عربية للمقاييس المستعملة في الحزم — عرض فقط، لا قاعدة. */
const MEASURE_LABELS: Record<string, string> = {
  balance: "الرصيد",
  receivables: "المستحق لك",
  payables: "ما عليك",
  net_profit: "صافي الربح",
  sales: "المبيعات",
  expenses: "المصاريف",
  collected: "ما حصّلته",
  product_sales: "مبيعات المنتج",
  product_profit: "ربح المنتج",
  unit_price: "سعر الوحدة",
  unit_cost: "تكلفة الوحدة",
  orders_count: "عدد الطلبات",
  average_order_value: "متوسط الطلب",
  fixed_monthly_payments: "الدفعات الشهرية الثابتة",
};

const REPORT_LABELS: Record<string, string> = {
  remaining_after_payments: "المتبقي بعد دفعات الشهر",
  inactive_customers: "الزبائن الذين توقفوا",
  priorities: "الأولويات",
};

const GROUP_LABELS: Record<string, string> = {
  month: "الشهر",
  week: "الأسبوع",
  day: "اليوم",
  category: "نوع المصروف",
  product: "المنتج",
  person: "الاسم",
  box: "الصندوق",
};

type MeasureRequest = Extract<AskFigureRequest, { type: "measure" }>;
type MeasureName = MeasureRequest["measure"];

/** فترة نسبية بتاريخين محسوبين من اليوم (العقد: كل فترة تصل بتاريخين). */
function periodOf(kind: "month" | "last_30_days" | "last_90_days", today: string): AskPeriod {
  if (kind === "month") return { kind: "month", from: `${today.slice(0, 7)}-01`, to: today };
  const days = kind === "last_30_days" ? 29 : 89;
  return { kind: "last_days", from: utcDatePlusDays(today, -days) ?? today, to: today };
}

/** تسمية طلب الرقم بالعربي قدر ما تسمح القائمة. */
export function figureLabelOf(request: AskFigureRequest): string {
  if (request.type === "measure") {
    const parts = [MEASURE_LABELS[request.measure] ?? request.measure];
    if (request.groupBy !== undefined) parts.push(`حسب ${GROUP_LABELS[request.groupBy] ?? request.groupBy}`);
    if (request.compare !== undefined) parts.push("مقارنة بالفترة السابقة");
    if (request.filter?.personName !== undefined) parts.push(`لـ«${request.filter.personName}»`);
    return parts.join(" ");
  }
  return REPORT_LABELS[request.report] ?? request.report;
}

/** نص الرقم كما يُعرض: المال بالدينار، والعدد، والكمية، والنسبة. */
export function formatAskValue(value: AskValue): string {
  if (value.unit === "fils") return `${jodTextFromFils(value.amount)} د`;
  if (value.unit === "count") return new Intl.NumberFormat("en-US").format(value.amount);
  if (value.unit === "milli") return (value.amount / 1000).toFixed(3);
  const percent = value.amount / 100;
  return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(1)}%`;
}

function directionOf(delta: number | null | undefined): PackFigure["direction"] {
  if (delta === null || delta === undefined || delta === 0) return delta === 0 ? "flat" : null;
  return delta > 0 ? "up" : "down";
}

const DIRECTION_TEXT: Record<NonNullable<PackFigure["direction"]>, string> = {
  up: "ارتفع",
  down: "انخفض",
  flat: "لم يتغير",
};

const measure = (name: MeasureName, extra: Partial<MeasureRequest> = {}): MeasureRequest => ({
  type: "measure",
  measure: name,
  ...extra,
});

/** طلبات الحزمة حسب الموضوع (جدول القسم 2 من المواصفة). */
export function packRequestsOf(topic: AskTopic, body: AskExplainBody, today: string): AskFigureRequest[] {
  const productFilter =
    body.params?.productId === undefined ? {} : { filter: { productId: body.params.productId } };
  const personFilter =
    body.params?.personName === undefined ? {} : { filter: { personName: body.params.personName } };
  switch (topic) {
    case "number_change": {
      const shown = body.requests ?? [];
      return [
        ...shown,
        ...shown
          .filter((request): request is MeasureRequest => request.type === "measure")
          .map(request => ({ ...request, compare: "previous" as const })),
      ];
    }
    case "grow_profit":
      return [
        measure("net_profit", { period: periodOf("last_90_days", today), groupBy: "month", limit: 3 }),
        measure("product_sales", { groupBy: "product", sort: "largest", limit: 5 }),
        measure("unit_price", { groupBy: "product", limit: 5 }),
        measure("unit_cost", { groupBy: "product", limit: 5 }),
        measure("expenses", { groupBy: "category", compare: "previous", sort: "largest", limit: 5 }),
      ];
    case "cut_expenses":
      return [
        measure("expenses", { period: periodOf("last_90_days", today), groupBy: "category" }),
        measure("expenses", { period: periodOf("last_90_days", today), sort: "largest", limit: 10 }),
        measure("fixed_monthly_payments"),
      ];
    case "big_purchase":
    case "recurring_cost":
      return [
        measure("balance", { groupBy: "box" }),
        { type: "report", report: "remaining_after_payments", period: periodOf("month", today) },
        measure("net_profit", { period: periodOf("last_90_days", today), groupBy: "month", limit: 3 }),
      ];
    case "bulk_or_price":
      return [
        measure("unit_price", productFilter),
        measure("unit_cost", productFilter),
        measure("product_profit", productFilter),
      ];
    case "stop_product":
      return [
        measure("product_sales", { ...productFilter, period: periodOf("last_90_days", today) }),
        measure("product_profit", { ...productFilter, period: periodOf("last_90_days", today) }),
        measure("product_sales", { groupBy: "product", sort: "largest", limit: 100 }),
      ];
    case "give_credit":
    case "collect_debts":
      return [
        measure("receivables", personFilter),
        measure("collected", personFilter),
        measure("balance", { groupBy: "box" }),
      ];
    case "weak_sales":
      return [
        measure("sales", { period: periodOf("last_30_days", today), groupBy: "week" }),
        measure("sales", { period: periodOf("last_30_days", today), groupBy: "day" }),
        measure("orders_count"),
        measure("average_order_value"),
        { type: "report", report: "inactive_customers", period: periodOf("last_90_days", today) },
      ];
    case "general":
    default:
      return [
        measure("balance", { groupBy: "box" }),
        measure("receivables"),
        measure("payables"),
        measure("net_profit", { period: periodOf("month", today) }),
        { type: "report", report: "priorities" },
      ];
  }
}

function gapText(gap: AskFigureAnswer["gaps"][number]): string {
  switch (gap.kind) {
    case "opening_balance_unknown":
      return "الرصيد الافتتاحي غير معروف";
    case "absence":
      return `غياب من ${gap.from} إلى ${gap.to}`;
    case "products_without_cost":
      return `${gap.count} منتجات بلا تكلفة`;
    case "reconciliation_due":
      return gap.lastOn === null ? "لم تُجرَ أي مطابقة" : `المطابقة مستحقة (آخرها ${gap.lastOn})`;
    case "no_monthly_payments":
      return "لا دفعات شهرية مسجّلة";
    case "no_data_in_period":
      return gap.firstOn === null ? "لا بيانات في الفترة" : `لا بيانات في الفترة (أول تسجيل ${gap.firstOn})`;
    case "unnamed_operations":
      return `${gap.count} عمليات بلا اسم`;
    case "orders_without_price":
      return `${gap.count} طلبات بلا سعر`;
    case "too_few_days":
      return `أيام قليلة (${gap.days})`;
  }
}

/**
 * بناء الحزمة: الأرقام برموزها، وأكبر 5 تغيّرات لموضوع «سبب تغيّر رقم»،
 * والملاحظات والنقص. المبالغ التي كتبها المستخدم تُذكر كما هي.
 */
export async function buildAskPack(
  topic: AskTopic,
  body: AskExplainBody,
  registeredNames: readonly string[],
  source: AskFigureSource,
  today: string,
): Promise<AskPack> {
  const requests = packRequestsOf(topic, body, today);
  const answers = await source(requests);
  const names = createNameTokenizer(registeredNames);
  const pack: AskPack = { lines: [], figures: new Map(), names, notes: [], gaps: [] };
  answers.forEach((answer, index) => appendAnswerToPack(pack, requests[index]!, answer, names));
  if (topic === "number_change") {
    const changes = answers
      .flatMap(answer => answer.rows)
      .filter(
        (row): row is AskRow & { previous: AskValue } => row.previous !== undefined && row.previous !== null,
      )
      .sort(
        (a, b) => Math.abs(b.value.amount - b.previous.amount) - Math.abs(a.value.amount - a.previous.amount),
      )
      .slice(0, 5);
    for (const row of changes) {
      addFigure(
        pack,
        `أكبر تغيّر — ${row.label === null ? row.key : names.clean(row.label)}`,
        row.value,
        directionOf(row.value.amount - row.previous.amount),
      );
    }
  }
  if (body.params?.amountFils !== undefined)
    pack.lines.push(`المبلغ الذي ذكره المستخدم: ${jodTextFromFils(body.params.amountFils)} د`);
  if (body.params?.newPriceFils !== undefined) {
    pack.lines.push(`السعر المعروض الذي ذكره المستخدم: ${jodTextFromFils(body.params.newPriceFils)} د`);
  }
  return pack;
}

/** رمز جديد في الحزمة: السطر كاملاً بالقيمة والاتجاه. */
function addFigure(
  pack: AskPack,
  label: string,
  value: AskValue,
  direction: PackFigure["direction"],
): string {
  const token = `{{f${pack.figures.size + 1}}}`;
  pack.figures.set(token, { token, label, value, direction });
  pack.lines.push(
    `${token} ${label}: ${formatAskValue(value)}${direction === null ? "" : ` (${DIRECTION_TEXT[direction]})`}`,
  );
  return token;
}

/** إضافة جواب رقم (قيمته وأسطره ونقصه وملاحظاته) إلى الحزمة — يُستعمل في جولات `need` أيضاً. */
export function appendAnswerToPack(
  pack: AskPack,
  request: AskFigureRequest,
  answer: AskFigureAnswer,
  names: NameTokenizer,
): void {
  const label = figureLabelOf(request);
  for (const gap of answer.gaps) pack.gaps.push(gapText(gap));
  for (const operation of answer.operations.slice(0, 10)) {
    if (operation.title !== null && operation.title.trim().length > 0) {
      pack.notes.push(names.clean(stripPhones(operation.title)).slice(0, 200));
    }
  }
  if (answer.status === "ok" && answer.value !== null) {
    addFigure(pack, label, answer.value, directionOf(answer.compare?.changeCenti ?? null));
  }
  if (answer.status === "needs_input" || answer.status === "unknown") pack.gaps.push(`${label}: غير متاح`);
  const limit = request.type === "measure" && request.groupBy !== undefined ? (request.limit ?? 8) : 5;
  for (const row of answer.rows.slice(0, limit)) {
    const rowLabel = row.label === null ? row.key : names.clean(row.label);
    const previous = row.previous === undefined || row.previous === null ? null : row.previous.amount;
    addFigure(
      pack,
      `${label} — ${rowLabel}`,
      row.value,
      previous === null ? null : directionOf(row.value.amount - previous),
    );
  }
  pack.gaps = [...new Set(pack.gaps)];
  pack.notes = [...new Set(pack.notes)];
}
