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
  AskValue,
} from "../../../../../../src/domain/ask/contract.js";
import type { AskExplainBody, AskTopic } from "../../../../../../src/domain/ask/conversation.js";
import {
  localDateMonthEnd,
  localDatePlusDays,
  localDatePlusMonthsClamped,
} from "../../../../../../src/domain/shared/index.js";
import { validateRequest } from "../figures/askValidate.js";
import { formatAskValue, factLabelOf, figureLabelOf, gapText, periodText, rowLabelOf } from "./packLabels.ts";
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

type MeasureRequest = Extract<AskFigureRequest, { type: "measure" }>;
type MeasureName = MeasureRequest["measure"];

const MAX_PACK_ROWS = 10;
/** دالة الأرقام تقبل 6 طلبات في النداء الواحد. */
export const PACK_MAX_REQUESTS = 6;

/** فترة نسبية بتاريخين محسوبين من اليوم (العقد: كل فترة تصل بتاريخين). */
function periodOf(kind: "month" | "last_90_days", today: string): AskPeriod {
  if (kind === "month") {
    return {
      kind: "month",
      from: localDateMonthStart(today),
      to: localDateMonthEnd(today.slice(0, 7)) ?? today,
    };
  }
  return { kind: "last_days", from: localDatePlusDays(today, -89) ?? today, to: today };
}

/** آخر 3 أشهر كاملة ومعها الشهر الحالي حتى اليوم (4 صفوف عند التقسيم بالشهر). */
function recentMonths(today: string): AskPeriod {
  const month = localDateMonthStart(today);
  return { kind: "range", from: localDatePlusMonthsClamped(month, -3) ?? month, to: today };
}

function localDateMonthStart(today: string): string {
  return `${today.slice(0, 7)}-01`;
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

/** هل يقبل الحساب هذا الطلب؟ التحقق نفسه الذي ترفض به دالة الأرقام. */
export function requestAccepted(request: AskFigureRequest): boolean {
  try {
    validateRequest(request, 0);
    return true;
  } catch {
    return false;
  }
}

/** الرقم مع مقارنته بالفترة السابقة حيث لها معنى (رصيد اليوم بلا فترة سابقة). */
function withCompare(request: AskFigureRequest): AskFigureRequest {
  if (request.type !== "measure" || request.compare !== undefined) return request;
  const compared = { ...request, compare: "previous" as const };
  return requestAccepted(compared) ? compared : request;
}

/** تقسيم الرقم الذي تغيّر: منه «أكبر 5 تغيّرات». */
function breakdownOf(request: AskFigureRequest): AskFigureRequest[] {
  if (request.type !== "measure" || request.groupBy !== undefined) return [];
  const period = request.period === undefined ? {} : { period: request.period };
  const compare = { ...period, compare: request.compare ?? ("previous" as const) };
  const expenses = measure("expenses", { ...compare, groupBy: "category", sort: "largest", limit: 20 });
  switch (request.measure) {
    case "net_profit":
      return [measure("net_sales", compare), expenses];
    case "expenses":
      return request.filter?.category === undefined ? [expenses] : [];
    case "sales":
    case "net_sales":
      return [
        measure("orders_count", compare),
        measure("average_order_value", compare),
        measure("product_sales", { ...period, groupBy: "product", sort: "largest", limit: 5 }),
      ];
    default:
      return [];
  }
}

/** طلبات الحزمة حسب الموضوع (جدول القسم 2 من المواصفة). */
export function packRequestsOf(topic: AskTopic, body: AskExplainBody, today: string): AskFigureRequest[] {
  const { productId, amountFils, newPriceFils, quantityMilli } = body.params ?? {};
  const personName = body.params?.personName ?? body.filter?.personName;
  const productFilter = productId === undefined ? {} : { filter: { productId } };
  const personFilter = personName === undefined ? {} : { filter: { personName } };
  const month = periodOf("month", today);
  const quarter = periodOf("last_90_days", today);
  const profitByMonth = measure("net_profit", { period: recentMonths(today), groupBy: "month", limit: 4 });
  switch (topic) {
    case "number_change": {
      const shown = (body.requests ?? []).map(withCompare);
      const all = [...shown, ...shown.flatMap(breakdownOf)];
      const seen = new Set<string>();
      return all
        .filter(request => {
          const key = JSON.stringify(request);
          return seen.has(key) ? false : (seen.add(key), true);
        })
        .slice(0, PACK_MAX_REQUESTS);
    }
    case "grow_profit":
      return [
        profitByMonth,
        measure("product_sales", { period: quarter, groupBy: "product", sort: "largest", limit: 5 }),
        measure("expenses", {
          period: quarter,
          groupBy: "category",
          compare: "previous",
          sort: "largest",
          limit: 5,
        }),
      ];
    case "cut_expenses":
      return [
        measure("expenses", { period: quarter, groupBy: "category", sort: "largest", limit: 20 }),
        measure("expenses", { period: quarter, groupBy: "operation", sort: "largest", limit: 10 }),
        measure("fixed_monthly_payments", { limit: 10 }),
      ];
    case "big_purchase":
    case "recurring_cost":
      return [
        measure("balance"),
        { type: "report", report: "remaining_after_payments" },
        profitByMonth,
        ...(amountFils === undefined
          ? []
          : [
              topic === "big_purchase"
                ? ({ type: "report", report: "big_purchase", params: { amountFils } } as const)
                : ({ type: "report", report: "recurring_cost", params: { amountFils } } as const),
            ]),
      ];
    case "bulk_or_price":
      return [
        measure("unit_price", productFilter),
        measure("unit_cost", productFilter),
        measure("unit_profit", productFilter),
        measure("units_sold", { ...productFilter, period: quarter }),
        ...(productId === undefined || newPriceFils === undefined
          ? []
          : [
              quantityMilli === undefined
                ? ({ type: "report", report: "what_if_price", params: { productId, newPriceFils } } as const)
                : ({
                    type: "report",
                    report: "bulk_sale",
                    params: { productId, newPriceFils, quantityMilli },
                  } as const),
            ]),
      ];
    case "stop_product":
      return [
        measure("product_sales", { ...productFilter, period: quarter }),
        measure("product_profit", { ...productFilter, period: quarter }),
        measure("units_sold", { ...productFilter, period: quarter }),
        measure("product_sales", { period: quarter, groupBy: "product", sort: "largest", limit: 100 }),
      ];
    case "give_credit":
    case "collect_debts":
      return [
        measure("receivables", { ...personFilter, sort: "oldest", limit: 10 }),
        measure("customer_payments", {
          ...personFilter,
          period: personName === undefined ? quarter : { kind: "since_start", from: null, to: today },
        }),
        measure("balance"),
      ];
    case "weak_sales":
      return [
        measure("sales", { period: quarter, groupBy: "month", compare: "previous", limit: 4 }),
        measure("sales", { period: quarter, groupBy: "week", sort: "newest", limit: 6 }),
        measure("sales", { period: quarter, groupBy: "weekday", average: "day", limit: 7 }),
        measure("orders_count", { period: month, compare: "previous" }),
        measure("average_order_value", { period: month, compare: "previous" }),
        { type: "report", report: "inactive_customers" },
      ];
    case "general":
    default:
      return [
        measure("balance"),
        measure("receivables", { limit: 5 }),
        measure("payables", { limit: 5 }),
        measure("net_profit", { period: month, compare: "previous" }),
        { type: "report", report: "priorities" },
      ];
  }
}

/** سعر أكثر المنتجات مبيعاً وتكلفتها: طلب لكل منتج، فلا تقسيم للسعر في العقد. */
async function addProductPrices(pack: AskPack, sales: AskFigureAnswer, source: AskFigureSource) {
  const products = sales.rows.filter(row => row.open?.kind === "product").slice(0, 5);
  const asked = products.flatMap(row =>
    (["unit_price", "unit_cost"] as const).map(name => ({
      request: measure(name, { filter: { productId: row.key } }),
      suffix: ` — ${rowLabelOf(row)}`,
    })),
  );
  for (let start = 0; start < asked.length; start += PACK_MAX_REQUESTS) {
    const chunk = asked.slice(start, start + PACK_MAX_REQUESTS);
    const answers = await source(chunk.map(item => item.request));
    chunk.forEach((item, index) => {
      const answer = answers[index];
      if (answer?.status === "ok" && answer.value !== null)
        addFigure(pack, `${figureLabelOf(item.request)}${item.suffix}`, answer.value, null);
    });
  }
}

/** أكبر 5 تغيّرات في التقسيم، بمقدارها لا بقيمتها فقط. */
function addLargestChanges(pack: AskPack, answers: readonly AskFigureAnswer[]): void {
  const changes = answers
    .flatMap(answer => answer.rows)
    .flatMap(row =>
      row.previous === undefined || row.previous === null
        ? []
        : [{ row, delta: row.value.amount - row.previous.amount }],
    )
    .filter(change => change.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 5);
  for (const { row, delta } of changes) {
    addFigure(
      pack,
      `مقدار التغيّر — ${pack.names.clean(rowLabelOf(row))}`,
      { unit: row.value.unit, amount: Math.abs(delta) },
      directionOf(delta),
    );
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
  const answers = requests.length === 0 ? [] : await source(requests);
  const names = createNameTokenizer(registeredNames);
  const pack: AskPack = { lines: [], figures: new Map(), names, notes: [], gaps: [] };
  answers.forEach((answer, index) => appendAnswerToPack(pack, requests[index]!, answer, names));
  if (topic === "number_change") addLargestChanges(pack, answers);
  if (topic === "grow_profit" && answers[1] !== undefined) await addProductPrices(pack, answers[1], source);
  const productId = body.params?.productId;
  if (topic === "stop_product" && productId !== undefined) {
    const rank = (answers.at(-1)?.rows ?? []).findIndex(row => row.key === productId);
    if (rank >= 0) addFigure(pack, "ترتيب المنتج حسب المبيعات", { unit: "count", amount: rank + 1 }, null);
  }
  if (body.params?.amountFils !== undefined)
    pack.lines.push(`المبلغ الذي ذكره المستخدم: ${jodTextFromFils(body.params.amountFils)} د`);
  if (body.params?.newPriceFils !== undefined) {
    pack.lines.push(`السعر المعروض الذي ذكره المستخدم: ${jodTextFromFils(body.params.newPriceFils)} د`);
  }
  if (body.params?.quantityMilli !== undefined) {
    pack.lines.push(
      `الكمية التي ذكرها المستخدم: ${formatAskValue({ unit: "milli", amount: body.params.quantityMilli })}`,
    );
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

const FACT_UNITS: ReadonlyArray<[RegExp, AskValue["unit"]]> = [
  [/Fils$/, "fils"],
  [/Count$/, "count"],
  [/Milli$/, "milli"],
  [/Centi$/, "centi"],
];

/** حقائق التقرير أرقاماً بأسمائها. يعيد false إن لم يكن فيه حقيقة معروفة. */
function addReportFacts(pack: AskPack, label: string, facts: AskFigureAnswer["facts"]): boolean {
  let added = false;
  for (const [name, amount] of Object.entries(facts)) {
    const unit = FACT_UNITS.find(([suffix]) => suffix.test(name))?.[1];
    const factLabel = factLabelOf(name);
    if (typeof amount !== "number" || unit === undefined || factLabel === null) continue;
    addFigure(pack, `${label} — ${factLabel}`, { unit, amount }, null);
    added = true;
  }
  return added;
}

/** الرقم الأساسي: وإن قورن، فمعه رقم الفترة السابقة ونسبة التغيّر. */
function addMainValue(pack: AskPack, label: string, answer: AskFigureAnswer): void {
  if (answer.value === null) return;
  const before = answer.compare ?? null;
  const direction = before === null ? null : directionOf(answer.value.amount - before.value.amount);
  addFigure(pack, `${label}${periodText(answer.period)}`, answer.value, direction);
  if (before === null) return;
  addFigure(pack, `${label} في الفترة السابقة${periodText(before.period)}`, before.value, null);
  if (before.changeCenti !== null && before.changeCenti !== 0) {
    addFigure(
      pack,
      `نسبة تغيّر ${label}`,
      { unit: "centi", amount: Math.abs(before.changeCenti) },
      directionOf(before.changeCenti),
    );
  }
}

/** ملاحظات العمليات: من عمليات الحزمة ومن صفوف العمليات فيها. */
function addNotes(pack: AskPack, answer: AskFigureAnswer): void {
  for (const operation of answer.operations.slice(0, MAX_PACK_ROWS)) {
    if (operation.title !== null && operation.title.trim().length > 0) {
      pack.notes.push(pack.names.clean(stripPhones(operation.title)).slice(0, 200));
    }
  }
  pack.notes = [...new Set(pack.notes)];
}

/** إضافة جواب رقم (قيمته وأسطره ونقصه وملاحظاته) إلى الحزمة — يُستعمل في جولات `need` أيضاً. */
export function appendAnswerToPack(
  pack: AskPack,
  request: AskFigureRequest,
  answer: AskFigureAnswer,
  names: NameTokenizer,
): void {
  const label = names.clean(figureLabelOf(request));
  for (const gap of answer.gaps) pack.gaps.push(gapText(gap));
  addNotes(pack, answer);
  if (answer.status === "ok") {
    const factsShown = request.type === "report" && addReportFacts(pack, label, answer.facts);
    if (!factsShown) addMainValue(pack, label, answer);
  }
  if (answer.status === "needs_input" || answer.status === "unknown") pack.gaps.push(`${label}: غير متاح`);
  const dated = request.type === "measure" && request.groupBy === undefined;
  for (const row of answer.rows.slice(0, MAX_PACK_ROWS)) {
    const previous = row.previous === undefined || row.previous === null ? null : row.previous.amount;
    const since = dated && row.on !== undefined && row.on !== null ? ` (بتاريخ ${row.on})` : "";
    addFigure(
      pack,
      `${label} — ${names.clean(stripPhones(rowLabelOf(row)))}${since}`,
      row.value,
      previous === null ? null : directionOf(row.value.amount - previous),
    );
  }
  pack.gaps = [...new Set(pack.gaps)];
}
