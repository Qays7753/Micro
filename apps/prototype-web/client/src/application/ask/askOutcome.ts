/**
 * عقد طريق السؤال في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277):
 * سياق الأسئلة، وشكل جواب سؤال واحد، والسؤال القصير الذي ينتظر جواباً،
 * وسطر مايكرو بلا رقم، وما ينتج عن رسالة واحدة. ملف ورقي (من باب النواة
 * وحده) يستعمله الخيط والمساعد وبقية بيت «اسأل» بلا دورة أنواع.
 */
import type {
  AskChoice,
  AskFigureAnswer,
  AskFigureRequest,
  AskLastAnswer,
  AskNamesResponse,
  AskOperationDraft,
  AskOperationRef,
  AskPeriod,
  AskQuestionNeed,
  AskUnderstanding,
  ComposedLine,
} from "@micro-domain/ask/index.js";

/** سياق الأسئلة: أسماء المشروع، واليوم، وآخر جواب للمتابعة، وأسماء المفاتيح بالعربية. */
export interface AskQuestionContext {
  names: AskNamesResponse;
  today: string;
  lastAnswer: AskLastAnswer | null;
  /** أسماء بالعربية لمفاتيح الخادم: أنواع المصروف والصناديق. */
  labels: Readonly<Record<string, string>>;
}

export interface AskFiguresPort {
  postFigures(requests: AskFigureRequest[]): Promise<{ answers: AskFigureAnswer[] }>;
}

/** جواب سؤال واحد من القائمة. */
export interface AskAnswerItem {
  questionId: number;
  period: AskPeriod | null;
  /** اسم الفترة كما يُعرض، والسابقة عند المقارنة. */
  periodText: string | null;
  previousText: string | null;
  text: string;
  state: string | null;
  /** التنبيهات المرافقة: جمل «ما ينقص البيانات» من القسم 2. */
  notes: ComposedLine[];
  buttons: string[];
  operations: AskOperationRef[];
  operationsTotal: number;
  /** سؤال وضع اليوم ذُكر معه فترة: جوب عن اليوم فقط. */
  todayOnly: boolean;
}

/** سؤال قصير ينتظر جواباً بأزرار أو بقيمة مكتوبة. */
export interface AskAsk {
  text: string;
  /** ما يظهر على الأزرار. */
  buttons: string[];
  /** ما ترجعه الأزرار بالترتيب نفسه (معرّف المنتج مثلاً، لا اسمه). */
  values: string[];
  pending: AskPending;
}

export type AskPending =
  | { kind: "missing"; need: AskQuestionNeed; understanding: AskUnderstanding }
  | { kind: "choice"; choice: AskChoice };

/** سطر من مايكرو بلا رقم: نص معتمد وأزراره وخطواته إن كانت. */
export interface AskLine {
  text: string;
  buttons: string[];
  steps?: string[];
  /** أسئلة قريبة لسؤال لم يُفهم: يُجاب عنها برقمها لا بنصّها. */
  nearQuestions?: Array<{ id: number; title: string }>;
  /** صفحة يفتحها الزر (حالة السوق أو التوصيل). */
  page?: string;
  /** سطر «لم يُفهم»: مايكرو لم يفهم الرسالة، فيطلب المساعد حين يعمل (ح5). */
  notUnderstood?: boolean;
}

/** ما ينتج عن رسالة واحدة، بالترتيب. */
export type AskOutcome =
  | { kind: "answers"; items: AskAnswerItem[]; understanding: AskUnderstanding }
  | { kind: "ask"; ask: AskAsk }
  | { kind: "line"; line: AskLine }
  /** فهم تسجيل (ح4): بطاقة عملياته عند المتحكّم، مع ما لم يُقرأ وثقة الفهم. */
  | {
      kind: "record";
      operations: AskOperationDraft[];
      unread: string[];
      confident: boolean;
      /** ما استنتجه المساعد خارج حقول البطاقة (ح5): يظهر بجانبه «تأكّد منه». */
      guessedOther: readonly string[];
    }
  /** تعديل بالكلام على عملية مفتوحة (ح4). */
  | { kind: "edit"; draft: AskOperationDraft }
  /** سؤال رأي أو استشارة (ح5): جوابه من المساعد الذكي. */
  | { kind: "advice"; understanding: AskUnderstanding }
  | { kind: "offline" }
  | { kind: "failed" }
  | { kind: "signed-out" };
