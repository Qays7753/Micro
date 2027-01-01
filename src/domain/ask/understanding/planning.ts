/**
 * من الفهم إلى طلب الأرقام (ف5). سؤال مفهوم بثقة يصير طلبات جاهزة للإرسال كما هي:
 * فترة المستخدم تحل محل الفترة الافتراضية للسؤال، والافتراضية تُحسب بتاريخين من `today`،
 * وأجزاء الجملة (الصندوق، النوع، الاسم، المنتج، المكوّن، الرقم، النسبة) تملأ التصفية والمدخلات.
 *
 * ما لا يُرسل: طلب ناقص (نقص ما يحتاجه السؤال ← سؤال قصير)، وسؤال وضع اليوم معه فترة
 * (لا جواب له بعد). الكود نقي: `today` مدخل.
 */
import type {
  AskCompare,
  AskFigureRequest,
  AskFilter,
  AskMeasureRequest,
  AskPeriod,
  AskReportParams,
  AskReportRequest,
} from "../contract.js";
import type { AskDefaultPeriod, AskQuestion, AskQuestionNeed, AskQuestionRequest } from "../questions.js";
import { ASK_QUESTIONS } from "../questions.js";
import type { AskUnderstanding } from "../conversation.js";
import { dayPeriod, lastDays, monthOf, monthShifted, restOfMonth, sinceStart, weekOf } from "./calendar.js";

export interface AskPlan {
  /** طلبات جاهزة للإرسال؛ فارغة إن نقص شيء أو لم يُفهم السؤال. */
  requests: AskFigureRequest[];
  /** ما ينقص السؤال من مدخلات: يُسأل عنه سؤالاً قصيراً، ولا يُرسل طلب ناقص. */
  missing: AskQuestionNeed[];
  /** سؤال عن وضع اليوم فُهمت معه فترة: لا جواب له بعد. */
  unsupported: boolean;
}

const BY_ID = new Map<number, AskQuestion>(ASK_QUESTIONS.map(question => [question.id, question]));

/** آخر 12 شهراً: من أول الشهر الذي قبل أحد عشر شهراً حتى اليوم. */
function lastTwelveMonths(today: string): AskPeriod {
  return { kind: "range", from: monthShifted(today, -11).from ?? today, to: today };
}

/** الفترة الافتراضية بتاريخين من اليوم. */
export function defaultPeriod(kind: AskDefaultPeriod, today: string): AskPeriod {
  switch (kind) {
    case "today":
      return dayPeriod(today);
    case "this_week":
      return weekOf(today);
    case "this_month":
      return monthOf(today);
    case "rest_of_month":
      return restOfMonth(today);
    case "next_month":
      return monthShifted(today, 1);
    case "last_30_days":
      return lastDays(today, 30);
    case "last_90_days":
      return lastDays(today, 90);
    case "last_12_months":
      return lastTwelveMonths(today);
    case "since_start":
      return sinceStart(today);
  }
}

/** تصفية القياس من أجزاء الجملة: الصندوق والنوع والاسم والمنتج والمكوّن ورقم الطلب. */
function partsFilter(understanding: AskUnderstanding): AskFilter {
  const { filter, params } = understanding;
  const personName = params.personName ?? filter.personName;
  const orderNumber = params.orderNumber ?? filter.orderNumber;
  return {
    ...(filter.box !== undefined ? { box: filter.box } : {}),
    ...(filter.category !== undefined ? { category: filter.category } : {}),
    ...(personName !== undefined ? { personName } : {}),
    ...(params.productId !== undefined ? { productId: params.productId } : {}),
    ...(params.componentName !== undefined ? { componentName: params.componentName } : {}),
    ...(orderNumber !== undefined ? { orderNumber } : {}),
  };
}

/** مدخلات التقرير من أجزاء الجملة، والاسم من التصفية إن لم يكن في المدخلات. */
function reportParams(understanding: AskUnderstanding): AskReportParams | undefined {
  const personName = understanding.params.personName ?? understanding.filter.personName;
  const params: AskReportParams = {
    ...understanding.params,
    ...(personName !== undefined ? { personName } : {}),
  };
  return Object.keys(params).length > 0 ? params : undefined;
}

function needFilled(need: AskQuestionNeed, filter: AskFilter, params: AskReportParams): boolean {
  switch (need) {
    case "category":
      return filter.category !== undefined;
    case "personName":
      return params.personName !== undefined;
    case "personOrOrder":
      return params.personName !== undefined || params.orderNumber !== undefined;
    case "productId":
      return params.productId !== undefined;
    case "componentName":
      return params.componentName !== undefined;
    case "newPriceFils":
      return params.newPriceFils !== undefined;
    case "markupCenti":
      return params.markupCenti !== undefined;
  }
}

function measureRequest(
  request: Extract<AskQuestionRequest, { type: "measure" }>,
  period: AskPeriod | undefined,
  filter: AskFilter | undefined,
  compare: AskCompare | null,
): AskMeasureRequest {
  return {
    type: "measure",
    measure: request.measure,
    ...(period ? { period } : {}),
    ...(filter ? { filter } : {}),
    ...(request.groupBy !== undefined ? { groupBy: request.groupBy } : {}),
    ...(request.compare !== undefined ? { compare: compare ?? request.compare } : {}),
    ...(request.average !== undefined ? { average: request.average } : {}),
    ...(request.sort !== undefined ? { sort: request.sort } : {}),
    ...(request.limit !== undefined ? { limit: request.limit } : {}),
  };
}

function reportRequest(
  request: Extract<AskQuestionRequest, { type: "report" }>,
  period: AskPeriod | undefined,
  params: AskReportParams | undefined,
): AskReportRequest {
  return {
    type: "report",
    report: request.report,
    ...(period ? { period } : {}),
    ...(params ? { params } : {}),
  };
}

/** تصفية القياس: تصفية السؤال الثابتة (حالة الطلب مثلاً) مع أجزاء الجملة؛ وتُحذف إن فرغت. */
function mergedFilter(fixed: AskFilter | undefined, parts: AskFilter): AskFilter | undefined {
  const merged: AskFilter = { ...fixed, ...parts };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function oneRequest(
  request: AskQuestionRequest,
  userPeriod: AskPeriod | null,
  today: string,
  filter: AskFilter,
  params: AskReportParams | undefined,
  compare: AskCompare | null,
): AskFigureRequest {
  const period =
    request.period === undefined ? undefined : (userPeriod ?? defaultPeriod(request.period, today));
  return request.type === "measure"
    ? measureRequest(request, period, mergedFilter(request.filter, filter), compare)
    : reportRequest(request, period, params);
}

/** يخطط سؤالاً واحداً من القائمة؛ أو null إن لم يكن في القائمة. */
function planQuestionById(
  id: number,
  understanding: AskUnderstanding,
  today: string,
  filter: AskFilter,
  params: AskReportParams | undefined,
): { requests: AskFigureRequest[]; missing: AskQuestionNeed[]; unsupported: boolean } | null {
  const question = BY_ID.get(id);
  if (!question) return null;
  const missing = (question.needs ?? []).filter(
    need => !needFilled(need, { ...filter, ...understanding.filter }, { ...params, ...understanding.params }),
  );
  if (missing.length > 0) return { requests: [], missing, unsupported: false };
  // سؤال عن وضع اليوم لا تُذكر معه فترة: «كم رصيدي هالشهر» لا جواب له بعد.
  const takesPeriod = question.requests.some(request => request.period !== undefined);
  if (understanding.period !== null && !takesPeriod) return { requests: [], missing: [], unsupported: true };
  return {
    requests: question.requests.map(request =>
      oneRequest(request, understanding.period, today, filter, params, understanding.compare),
    ),
    missing: [],
    unsupported: false,
  };
}

/** يخطط طلبات سؤال مفهوم. سؤالان في جملة واحدة يخططان معاً؛ وإن نقص أحدهما سُئل عنه ولم يُرسل. */
export function planQuestion(understanding: AskUnderstanding, today: string): AskPlan {
  const empty: AskPlan = { requests: [], missing: [], unsupported: false };
  const asked = understanding.kind === "question" || understanding.kind === "followup";
  if (!asked || !understanding.confident) return empty;
  // عدة فترات بلا مقارنة: تُقسم أولاً بـ`splitByPeriod`، فلا يُجاب عن أولاها وحدها.
  if ((understanding.periods?.length ?? 0) > 1 && understanding.compare === null)
    return { ...empty, unsupported: true };
  // «أي سؤال تريد؟» لا يُخطط حتى يختار صاحبه.
  if (understanding.choice?.reason === "which_question") return empty;
  const filter = partsFilter(understanding);
  const params = reportParams(understanding);
  const plans = understanding.questionIds.map(id =>
    planQuestionById(id, understanding, today, filter, params),
  );
  const missing = [...new Set(plans.flatMap(plan => plan?.missing ?? []))];
  if (missing.length > 0) return { ...empty, missing };
  return {
    requests: plans.flatMap(plan => plan?.requests ?? []),
    missing: [],
    unsupported: plans.some(plan => plan?.unsupported ?? false),
  };
}

/** طلبات الأرقام جاهزة للإرسال؛ فارغة إن نقص شيء أو لم يُفهم السؤال. */
export function planRequests(understanding: AskUnderstanding, today: string): AskFigureRequest[] {
  return planQuestion(understanding, today).requests;
}
