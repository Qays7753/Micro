/**
 * أشكال رسائل المساعد الذكي في خيط «اسأل مايكرو» (أمر الشاشة 31/12/2026 —
 * DOC-079/WS-277، ح5): جواب المساعد، وبطاقة الإذن، والطلب الذي يُستأنف بعد
 * الإذن أو «أعد المحاولة». ملف ورقي (بلا استيراد من بقية بيت «اسأل») ليستعمله
 * الخيط (`askTurns`) ولا تتكوّن دورة أنواع. لا حالة ولا شبكة هنا.
 */
import type {
  AskAdvisorQuestion,
  AskOperationDraft,
  AskPreviousQuestion,
  AskUnderstanding,
} from "@micro-domain/ask/index.js";
import type { AskLine } from "./askOutcome";

/** ما يرافقه طلب الفهم (النسخة الثالثة 2/1/2027، ج11): المسودات المفتوحة، وسؤال المساعد
 *  إن كانت الرسالة جوابه، والسؤال السابق الذي أجاب عنه مايكرو. كلها اختيارية. */
export interface UnderstandContext {
  drafts?: AskOperationDraft[];
  advisor?: AskAdvisorQuestion | null;
  previousQuestion?: AskPreviousQuestion | null;
}

/** طلب يحتاج المساعد: ما يُستأنف بعد الإذن أو «أعد المحاولة». */
export interface AssistantRequest {
  /** `voice`: طلب إذن لفتح الميكروفون (ح6)، لا يُستأنف بعد الإذن. */
  mode: "understand" | "explain" | "consult" | "voice";
  text: string;
  understanding: AskUnderstanding;
  afterTurnId: string | undefined;
  /** ما يُعرض بدلاً منه إن رفض المستخدم الإذن الآن: طريق مايكرو الاعتيادي. */
  fallback: AskLine | null;
  /** سياق طلب الفهم (ج11). */
  context?: UnderstandContext;
  /** سؤال المساعد الذي يجيب عنه هذا الطلب المكتوب أو المختار (شرح: «سؤالك السابق»). */
  advisorQuestion?: string | null;
}

/** سؤال المساعد للمستخدم وأزرار إجاباته (الاستشارة). */
export interface AssistantAsk {
  text: string;
  options: string[];
}

/** سؤال الحفظ (القسم 7) كما يُعرض. */
export interface MemoryQuestion {
  question: string;
  buttons: string[];
  /** المعلومة التي تُحفظ إن قال المستخدم «نعم». */
  info: string;
}

/** نتيجة عرض المساعد لجوابه. */
export interface AssistantTurn {
  id: string;
  who: "micro";
  kind: "assistant";
  answer: string;
  /** «رأي المساعد الذكي… قد يخطئ.» فوق جواب الاستشارة؛ null في الشرح. */
  opinion: string | null;
  ask: AssistantAsk | null;
  /** «هل أتذكّر هذا؟ «…»» بأزرارها؛ null إن لم يقترح المساعد شيئاً. */
  memory: MemoryQuestion | null;
  /** «بقي لك اليوم 3 أسئلة…» حين يبقى ثلاثة بالضبط — النص المعتمد بلا موضع عدد. */
  limit: string | null;
  /** طلب الاستشارة الذي جاء منه، ليرسل خيار سؤاله في سياقه؛ null في الشرح. */
  request: AssistantRequest | null;
}

/** بطاقة الإذن (القسم 6) كما تُعرض. */
export interface ConsentCard {
  title: string;
  explanation: string;
  sent: string;
  notSent: string;
  note: string;
  /** سطر الصوت مع الصوت المفعّل فقط. */
  voice: string | null;
  allow: string;
  later: string;
  footer: string;
  /** لمن وافق سابقاً على نسخة أقدم؛ null لغيره. */
  renewed: string | null;
}

/** بطاقة الإذن في الخيط، والطلب الذي أنشأها ليُستأنف بعدها. */
export interface ConsentTurn {
  id: string;
  who: "micro";
  kind: "consent";
  card: ConsentCard;
  request: AssistantRequest;
}

/** ما يعيده المساعد لرسالة لم يفهمها مايكرو. */
export type Assisted =
  | { kind: "understanding"; understanding: AskUnderstanding }
  /** أضاف المساعد ما يلزم بنفسه (بطاقة إذن أو نص تعذّر). */
  | { kind: "shown" }
  /** انقطع الاتصال: يأخذ طريق الشاشة الموحّد (النص يعود إلى الخانة). */
  | { kind: "offline" }
  /** المساعد مطفأ: طريق مايكرو الاعتيادي. */
  | null;
