/**
 * مخططا جواب النموذج — النسخة الثالثة (أمر «اسأل مايكرو» 2/1/2027، §3 «المخطط»
 * و§4 «شكل الجواب»): `additionalProperties: false` في كل المستويات، والحقل غير
 * المعروف يُترك ولا يُكتب `null` في الفهم؛ وحقول الشرح الثمانية إلزامية.
 *
 * المخطط غير مضمون في أي نموذج: هذه هيئة الطلب فقط، وفحص مايكرو هو الحكم.
 */
import { ASK_PAGES, ASK_TOPICS } from "../../../../../../src/domain/ask/conversation.js";
import { ASK_QUESTIONS } from "../../../../../../src/domain/ask/questions.js";
import { EXPENSE_CATEGORIES } from "../../../../../../src/domain/manage/ledger/accounts.js";

export type JsonSchema = Record<string, unknown>;

/** أنواع رسالة الفهم — بترتيب نص التعليمات (STEP 1). */
export const ASK_INTENT_KINDS = [
  "question",
  "record",
  "edit",
  "page",
  "followup",
  "advice",
  "howto",
  "term",
  "dispute",
  "smalltalk",
  "outside",
  "unknown",
] as const;

export type AskIntentKind = (typeof ASK_INTENT_KINDS)[number];

/** أنواع العملية — بترتيب نص التعليمات (OPERATION TYPES). */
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

/** الصندوق الذي جاءت منه العملية (و«من جيبي» للمصروف وحده)، والصندوق الذي ذهبت إليه. */
export const ASK_OPERATION_BOXES = ["cash", "account", "personal"] as const;
export const ASK_TO_BOXES = ["cash", "account"] as const;

/** المدفوع مكتوباً بالكلمات — نسبته من المبلغ بالألف (عدد صحيح). */
export const ASK_PAID_SHARES = [
  "none",
  "quarter",
  "third",
  "half",
  "two_thirds",
  "three_quarters",
  "all",
] as const;

export type AskPaidShare = (typeof ASK_PAID_SHARES)[number];

/** المقاييس التي يمكن طلبها في `need` — أسماء من عقد الأرقام (§4 «الأرقام التي يمكن طلبها»). */
export const EXPLAIN_NEED_MEASURES = [
  "sales",
  "expenses",
  "net_profit",
  "balance",
  "receivables",
  "payables",
  "collected",
  "personal_withdrawals",
  "returns",
  "discounts",
  "orders_count",
  "average_order_value",
  "due_payments",
  "overdue_payments",
  "fixed_monthly_payments",
] as const;

export type ExplainNeedMeasure = (typeof EXPLAIN_NEED_MEASURES)[number];

/** أقصى عدد عمليات في رسالة واحدة (OPERATION FIELDS). */
export const ASK_OPERATIONS_MAX = 10;
/** أقصى عدد أسئلة في رسالة واحدة (STEP 2: «Give 1. Give 2 only when…»). */
export const ASK_QUESTION_IDS_MAX = 2;
/** أقصى طول للاسم والمنتج والمكوّن والوصف. */
export const ASK_TEXT_FIELD_MAX = 60;
/** أقصى عدد أرقام تُطلب في `need` («طلبين على الأكثر»). */
export const EXPLAIN_NEED_MAX = 2;
/** أقصى عدد خيارات لسؤال المساعد («من 2 إلى 4 خيارات»). */
export const EXPLAIN_ASK_OPTIONS_MAX = 4;

const textField = { type: "string", maxLength: ASK_TEXT_FIELD_MAX } as const;

/** مخطط عملية واحدة: «type» وحده إلزامي، وكل حقل آخر يُكتب فقط إذا قاله المستخدم. */
export const UNDERSTAND_OPERATION_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: [...ASK_OPERATION_TYPES] },
    draft_no: { type: "integer" },
    amount: { type: "string" },
    unit_price: { type: "string" },
    quantity: { type: "string" },
    paid: { type: "string" },
    remaining: { type: "string" },
    paid_share: { type: "string", enum: [...ASK_PAID_SHARES] },
    category: { type: "string", enum: [...EXPENSE_CATEGORIES] },
    person: textField,
    item: textField,
    box: { type: "string", enum: [...ASK_OPERATION_BOXES] },
    to_box: { type: "string", enum: [...ASK_TO_BOXES] },
    date: { type: "string" },
    time: { type: "string" },
  },
  required: ["type"],
  additionalProperties: false,
};

/** مخطط جواب الفهم: `kind` و`confidence` إلزاميان، وكل ما عدّهما يُكتب فقط إذا انطبق. */
export const UNDERSTAND_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    kind: { type: "string", enum: [...ASK_INTENT_KINDS] },
    confidence: { type: "string", enum: ["high", "low"] },
    question_ids: {
      type: "array",
      items: { type: "integer", minimum: 1, maximum: ASK_QUESTIONS.length },
      minItems: 1,
      maxItems: ASK_QUESTION_IDS_MAX,
    },
    period: {
      type: "object",
      properties: { from: { type: "string" }, to: { type: "string" } },
      required: ["from", "to"],
      additionalProperties: false,
    },
    compare_to: { type: "string", enum: ["previous", "same_last_year"] },
    person: textField,
    product: textField,
    component: textField,
    category: { type: "string", enum: [...EXPENSE_CATEGORIES] },
    box: { type: "string", enum: [...ASK_TO_BOXES] },
    order_no: { type: "integer" },
    page: { type: "string", enum: [...ASK_PAGES] },
    topic: { type: "string", enum: [...ASK_TOPICS] },
    operations: {
      type: "array",
      items: UNDERSTAND_OPERATION_SCHEMA,
      minItems: 1,
      maxItems: ASK_OPERATIONS_MAX,
    },
  },
  required: ["kind", "confidence"],
  additionalProperties: false,
};

/** مخطط جواب الشرح والاستشارة: الحقول الثمانية إلزامية بترتيبها. */
export const EXPLAIN_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    used: { type: "array", items: { type: "string", pattern: "^f[0-9]{1,3}$" } },
    reasoning: { type: "string" },
    answer: { type: "string" },
    need: {
      type: "array",
      items: { type: "string", enum: [...EXPLAIN_NEED_MEASURES] },
      maxItems: EXPLAIN_NEED_MAX,
    },
    ask: { type: ["string", "null"] },
    ask_options: { type: "array", items: { type: "string" }, maxItems: EXPLAIN_ASK_OPTIONS_MAX },
    remember: { type: ["string", "null"] },
    outside: { type: "boolean" },
  },
  required: ["used", "reasoning", "answer", "need", "ask", "ask_options", "remember", "outside"],
  additionalProperties: false,
};

/** أقصى رموز خروج (§3 و§4 «الإعدادات»): الفهم 600 والشرح 800. */
export const UNDERSTAND_MAX_OUTPUT_TOKENS = 600;
export const EXPLAIN_MAX_OUTPUT_TOKENS = 800;

/** درجة الحرارة لكل مهمة (§3 و§4 «الإعدادات»): الفهم صفر، والشرح والاستشارة 0.3. */
export const ASK_TEMPERATURES = {
  understand: 0,
  explain: 0.3,
  consult: 0.3,
} as const;
