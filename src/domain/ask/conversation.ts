/**
 * عقد المحادثة: الفهم، وبطاقة العملية، والمساعد الذكي (31/12/2026).
 * الأرقام وأشكالها في contract.ts.
 */
import type {
  AskPeriod,
  AskBox,
  AskFilter,
  AskCompare,
  AskReportParams,
  AskFigureRequest,
} from "./contract.js";

export type AskIntentKind =
  | "question"
  | "record"
  | "edit"
  | "page"
  | "followup"
  | "howto"
  | "term"
  | "advice"
  | "dispute"
  | "smalltalk"
  | "outside"
  | "unknown";

/** صفحة يفتحها مايكرو لفعل له صفحته ولا يُسجَّل من المحادثة (النسخة الثالثة 2/1/2027). */
export const ASK_PAGES = [
  "return",
  "discount",
  "cancel_order",
  "deliver_order",
  "write_off",
  "future_payment",
  "delete",
] as const;

export type AskPage = (typeof ASK_PAGES)[number];

/** موضوع الشرح أو الاستشارة. يحدد حزمة الأرقام. */
export const ASK_TOPICS = [
  "number_change",
  "grow_profit",
  "cut_expenses",
  "big_purchase",
  "recurring_cost",
  "bulk_or_price",
  "stop_product",
  "give_credit",
  "collect_debts",
  "weak_sales",
  "general",
] as const;

export type AskTopic = (typeof ASK_TOPICS)[number];

export type AskOperationType =
  | "expense"
  | "credit_purchase"
  | "sale"
  | "order"
  | "collect"
  | "pay_debt"
  | "pay_schedule"
  | "withdrawal"
  | "deposit"
  | "transfer";

export type AskDraftField =
  "amount" | "category" | "person" | "item" | "quantity" | "box" | "to_box" | "date" | "time" | "paid";

/** عملية جاهزة للمراجعة. لا تُحفظ إلا من زر «تأكيد». */
export interface AskOperationDraft {
  type: AskOperationType;
  /** رقم المسودة المفتوحة التي تصحّحها عملية «تعديل»؛ 1 لأول مسودة في الطلب. */
  draftNo?: number;
  amountFils: number | null;
  unitPriceFils: number | null;
  quantityMilli: number | null;
  /** المدفوع من المبلغ. الباقي دين. */
  paidFils: number | null;
  category: string | null;
  personName: string | null;
  itemName: string | null;
  /** personal تعني «من مالي الخاص». */
  box: AskBox | "personal" | null;
  toBox: AskBox | null;
  effectiveOn: string | null;
  timeMinutes: number | null;
  missing: AskDraftField[];
  /** ما استنتجه مايكرو أو المساعد. يظهر معه «تأكّد منه». */
  guessed: AskDraftField[];
}

/** سؤال قصير قبل الجواب، حين تحتمل الرسالة معنيين. */
export interface AskChoice {
  reason:
    | "which_question"
    | "which_person"
    | "which_product"
    | "collect_or_sale"
    | "debt_or_expense"
    | "account_or_credit"
    | "is_amount"
    | "is_record";
  options: Array<{ label: string; understanding: AskUnderstanding }>;
}

/** POST /api/ask/draft-check — ما تحتاجه البطاقة قبل «تأكيد». قراءة فقط. */
export interface AskDraftCheckBody {
  workspaceId?: string;
  operations: AskOperationDraft[];
}

export interface AskDraftCheck {
  /** النوع والمبلغ والاسم والتاريخ نفسها، سُجّلت في آخر 24 ساعة. */
  duplicateOf: { operationId: string; recordedAt: string } | null;
  /** رصيد الصندوق بعد هذه العملية وما قبلها في القائمة. */
  boxAfterFils: number | null;
  /** المتبقي على الاسم في التحصيل، أو له في السداد. */
  outstandingFils: number | null;
  personKnown: boolean | null;
  /** الموعد المستحق المطابق في `pay_schedule`. */
  dueSchedule: { scheduleId: string; dueOn: string; amountFils: number } | null;
}

export interface AskDraftCheckResponse {
  today: string;
  checks: AskDraftCheck[];
}

/** نتيجة الفهم، من مايكرو أو من المساعد الذكي. الشكل نفسه للاثنين. */
export interface AskUnderstanding {
  kind: AskIntentKind;
  source: "micro" | "assistant";
  confident: boolean;
  /** أرقام الأسئلة من ASK_QUESTIONS. */
  questionIds: number[];
  period: AskPeriod | null;
  compare: AskCompare | null;
  filter: AskFilter;
  params: AskReportParams;
  operations: AskOperationDraft[];
  topic: AskTopic | null;
  choice: AskChoice | null;
  /** كلمات مهمة لم تُفهم. وجودها يعني confident = false. */
  unread: string[];
  /** ما استنتجه المساعد خارج حقول البطاقة (مثل "period" أو "compare")، فيظهر
   * معه «تأكّد منه». حقل اختياري أضافه الوكيل الثالث (أمر المساعد 31/12/2026). */
  guessedOther?: string[];
  /** حالة خاصة من القسم 4 من النصوص، تحتاج توجيهاً لا رقماً. أضافها الوكيل الثاني (أمر الفهم 31/12/2026). */
  special?: AskSpecialCase | null;
  /** عدة فترات لسؤال واحد («آخر 3 شهور كل شهر لحاله»). أضافها الوكيل الثاني. */
  periods?: AskPeriod[];
  /** الصفحة التي يفتحها النوع `page` (النسخة الثالثة 2/1/2027)، أو null. */
  page?: AskPage | null;
}

/** حالات لا يجيب عنها رقم: توجيه إلى صفحة أو نص معتمد. */
export type AskSpecialCase =
  | "cancel_order"
  | "delete_data"
  | "undo"
  | "return"
  | "discount"
  | "press_confirm"
  | "future_record"
  | "inventory"
  | "competitors"
  | "forecast"
  | "market_or_delivery"
  | "tax_or_loan"
  | "concern";

/* ---------- المساعد الذكي ---------- */

/** نسخة نص الإذن الحالية. أقل منها يعني طلب الموافقة من جديد. */
export const ASK_CONSENT_VERSION = 1;

export const ASK_TEXT_MAX_CHARS = 500;
export const ASK_MEMORY_LINE_MAX_CHARS = 200;
export const ASK_MEMORY_MAX_LINES = 50;

export type AskUnavailableReason =
  "off" | "consent_needed" | "daily_limit" | "capacity" | "timeout" | "failed";

/** GET /api/ask/assistant */
export interface AskAssistantStatus {
  enabled: boolean;
  voiceEnabled: boolean;
  consent: "granted" | "never" | "outdated" | "revoked";
  adviceUsed: number;
  adviceLimit: number;
}

/** سؤال المساعد الأخير الذي يجيب عنه المستخدم (النسخة الثالثة). */
export interface AskAdvisorQuestion {
  topic: AskTopic;
  question: string;
}

/** السؤال السابق الذي أجاب عنه مايكرو، حين يكون الرسالة تتمة له («والشهر اللي راح؟»). */
export interface AskPreviousQuestion {
  id: number;
  period: AskPeriod | null;
}

/** POST /api/ask/understand */
export interface AskUnderstandBody {
  workspaceId?: string;
  text: string;
  /** آخر رسالتين من المستخدم، الأقدم أولاً. */
  recent: string[];
  /** المسودات المفتوحة على الهاتف، بأرقامها 1..N بالترتيب؛ تمكّن «تعديل» و«لا هي بعشرة». */
  drafts?: AskOperationDraft[];
  /** سؤال المساعد الأخير؛ رسالة المستخدم قد تكون جوابه. */
  advisor?: AskAdvisorQuestion | null;
  /** السؤال السابق الذي أجاب عنه مايكرو. */
  previousQuestion?: AskPreviousQuestion | null;
}

export type AskUnderstandResponse =
  { status: "ok"; understanding: AskUnderstanding } | { status: "unavailable"; reason: AskUnavailableReason };

/** POST /api/ask/explain */
export interface AskExplainBody {
  workspaceId?: string;
  mode: "explain" | "consult";
  text: string;
  recent: string[];
  topic: AskTopic;
  period?: AskPeriod;
  filter?: AskFilter;
  params?: AskReportParams;
  /** الأرقام المعروضة التي يسأل عنها «لماذا؟». */
  requests?: AskFigureRequest[];
  /** بصمة آخر جواب للسؤال نفسه على هذا الهاتف. */
  previousPackHash?: string;
  /** كم سؤالاً سأل المساعد المستخدم في هذه الاستشارة حتى الآن (الحد سؤالان).
   * حقل اختياري أضافه الوكيل الثالث (أمر المساعد 31/12/2026): المحادثة على
   * الهاتف، فلا يعرف الخادم العدد إلا منه. */
  asksUsed?: number;
  /** سؤال المساعد الأخير («سؤالك السابق») حين تكون رسالة المستخدم جوابه المكتوب أو المختار
   * (النسخة الثالثة 2/1/2027). */
  advisorQuestion?: string | null;
}

export type AskExplainResponse =
  | {
      status: "ok";
      /** النص بعد وضع الأرقام والأسماء. */
      answer: string;
      packHash: string;
      ask: string | null;
      askOptions: string[];
      remember: string | null;
      adviceUsed: number;
      adviceLimit: number;
    }
  /** الأرقام لم تتغير: يُعرض الجواب المحفوظ على الهاتف، بلا طلب جديد. */
  | { status: "same"; packHash: string }
  | { status: "outside" }
  | { status: "unavailable"; reason: AskUnavailableReason };

/** POST /api/ask/transcribe — الجسم ملف الصوت نفسه، ولا يُحفظ. */
export const ASK_VOICE_MAX_SECONDS = 60;
export const ASK_VOICE_MAX_BYTES = 2_000_000;
export const ASK_VOICE_TYPES = ["audio/webm", "audio/mp4"] as const;

export type AskTranscribeResponse =
  | { status: "ok"; text: string; seconds: number }
  | { status: "no_speech" }
  | { status: "too_long" }
  | { status: "unavailable"; reason: AskUnavailableReason };

/** GET /api/ask/memory، وPOST يضيف سطراً، وDELETE يحذفه. */
export interface AskMemoryLine {
  id: string;
  text: string;
  createdAt: string;
}
