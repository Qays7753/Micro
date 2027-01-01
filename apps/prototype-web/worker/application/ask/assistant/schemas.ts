/**
 * مخططا جواب النموذج (أمر خادم المساعد الذكي 31/12/2026 — ذ4) — من
 * docs/ask/spec-2026-12-31/4-AI-INSTRUCTIONS.md §3 (المخطط) و§4 (سطر «أعد
 * JSON فقط»). كل الحقول مطلوبة وقابلة لـnull و`additionalProperties: false`،
 * وهو ما يشترطه الوضع الصارم في الشكل ب ويقبله الشكل أ.
 *
 * المخطط غير مضمون في أي نموذج: هذه هيئة الطلب فقط، وفحص القسم 5 هو الحكم.
 */
export type JsonSchema = Record<string, unknown>;

const nullable = (type: string): JsonSchema => ({ type: [type, "null"] });
const nullableString = nullable("string");
const stringList = { type: "array", items: { type: "string" } };

export const ASK_INTENT_KINDS = [
  "question",
  "record",
  "edit",
  "followup",
  "howto",
  "term",
  "advice",
  "dispute",
  "smalltalk",
  "outside",
  "unknown",
] as const;

export const ASK_OPERATION_TYPES = [
  "expense",
  "credit_purchase",
  "sale",
  "order",
  "collect",
  "pay_debt",
  "pay_schedule",
  "withdrawal",
  "deposit",
  "transfer",
] as const;

/** حقل واحد في عملية الفهم — المبلغ نصاً بالدينار كما قاله المستخدم. */
const UNDERSTAND_OPERATION_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    type: { type: ["string", "null"] },
    amount: nullableString,
    quantity: nullableString,
    unit_price: nullableString,
    paid: nullableString,
    category: nullableString,
    person: nullableString,
    item: nullableString,
    box: nullableString,
    to_box: nullableString,
    date: nullableString,
    time: nullableString,
  },
  required: [
    "type",
    "amount",
    "quantity",
    "unit_price",
    "paid",
    "category",
    "person",
    "item",
    "box",
    "to_box",
    "date",
    "time",
  ],
  additionalProperties: false,
};

/** مخطط جواب الفهم. */
export const UNDERSTAND_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    kind: { type: ["string", "null"] },
    intent: nullableString,
    question_ids: { type: "array", items: { type: "integer" } },
    period: {
      type: ["object", "null"],
      properties: {
        from: nullableString,
        to: nullableString,
        label: nullableString,
      },
      required: ["from", "to", "label"],
      additionalProperties: false,
    },
    compare_to: nullableString,
    person: nullableString,
    product: nullableString,
    component: nullableString,
    category: nullableString,
    box: nullableString,
    order_no: { type: ["integer", "null"] },
    topic: nullableString,
    operations: { type: "array", items: UNDERSTAND_OPERATION_SCHEMA },
    guessed: stringList,
    alternatives: stringList,
    confidence: { type: ["string", "null"] },
  },
  required: [
    "kind",
    "intent",
    "question_ids",
    "period",
    "compare_to",
    "person",
    "product",
    "component",
    "category",
    "box",
    "order_no",
    "topic",
    "operations",
    "guessed",
    "alternatives",
    "confidence",
  ],
  additionalProperties: false,
};

/** طلب رقم ناقص من قائمة المقاييس (`need`) — أسماء من العقد، ولا يصل إلى SQL. */
const EXPLAIN_NEED_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    measure: nullableString,
    report: nullableString,
    period: nullableString,
    person: nullableString,
  },
  required: ["measure", "report", "period", "person"],
  additionalProperties: false,
};

/** مخطط جواب الشرح والاستشارة. */
export const EXPLAIN_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    answer: { type: "string" },
    used: stringList,
    need: { type: "array", items: EXPLAIN_NEED_SCHEMA },
    ask: nullableString,
    ask_options: stringList,
    remember: nullableString,
    outside: { type: "boolean" },
  },
  required: ["answer", "used", "need", "ask", "ask_options", "remember", "outside"],
  additionalProperties: false,
};

/** أقصى رموز خروج: جواب الفهم JSON صغير، وجواب الشرح جمل قصيرة. */
export const UNDERSTAND_MAX_OUTPUT_TOKENS = 400;
export const EXPLAIN_MAX_OUTPUT_TOKENS = 700;
