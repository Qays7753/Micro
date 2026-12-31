/**
 * تركيب الجواب من النصوص المعتمدة (ف6). النص حرفي من `1-TEXTS.md`، وما بين { } قيمته
 * من جواب الخادم. لا يخرج نص فيه موضع بلا قيمة: إن نقص شيء يُرجع نص «لا جواب بعد».
 *
 * - `composeAnswer`: سؤال من القائمة بأجوبة طلباته بالترتيب نفسه ← الحالة والنص والجمل المرافقة.
 * - `composeGeneral` و`composeRecording` و`composeSpecial`: سطر معتمد بمفتاحه وقيم مواضعه بالترتيب.
 * - `composeFailure`: نص العطل بمفتاحه.
 * - `askForField`: سؤال التسجيل القصير لنقص في البطاقة.
 * - `howToUse` و`composeTerm`: القسمان 9 و10.
 */
import type { AskFigureAnswer, AskPeriod } from "../contract.js";
import type { AskDraftField, AskOperationType } from "../conversation.js";
import type { AskQuestion } from "../questions.js";
import { localDateDayNumber } from "../../shared/index.js";
import { ANSWER_STATES } from "./answerStates.js";
import {
  APPROVED_FAILURES,
  APPROVED_GENERAL,
  APPROVED_RECORDING,
  APPROVED_SPECIAL,
} from "./approvedOther.js";
import { APPROVED_HOW_TO, APPROVED_TERMS } from "./approvedHelp.js";
import { APPROVED_QUESTIONS } from "./approvedTexts.js";
import type { ApprovedHowTo, ApprovedLine } from "./approvedTypes.js";
import { conditionHolds } from "./conditions.js";
import { fillLine, placeholders, slot, type SlotValues } from "./fill.js";
import { formatCount, formatDate } from "./format.js";
import { resolve, type ComposeOptions } from "./sources.js";

export interface ComposedLine {
  text: string;
  buttons: string[];
}

export interface ComposedAnswer extends ComposedLine {
  /** اسم الحالة في ملف النصوص؛ null حين لا جواب. */
  state: string | null;
  /** القسم 2: جمل عامة ترافق الجواب حسب ما ينقص البيانات. */
  notes: ComposedLine[];
}

export type GeneralKey =
  | "الرصيد الافتتاحي غير مسجّل"
  | "انقطاع عن التسجيل"
  | "مشتريات مواد كبيرة"
  | "منتجات بلا تكلفة"
  | "أول 3 أيام من الشهر"
  | "الشهر لم ينتهِ والمقارنة بالماضي"
  | "محادثة سابقة"
  | "المبالغ مخفية"
  | "اسمان متشابهان"
  | "أسئلة تتغير بفترة لا بيانات فيها";

export type RecordingKey =
  | "مبلغ البيع"
  | "أين المال"
  | "نوع المصروف"
  | "مصدر الدفع"
  | "تحصيل"
  | "سداد"
  | "بيع بالدين بلا اسم"
  | "شراء بالدين بلا اسم"
  | "طلب جديد"
  | "تحويل"
  | "عنوان البطاقة"
  | "عدة عمليات"
  | "تكرار"
  | "اسم غير موجود"
  | "قبض من شخص عليه دين"
  | "دفع لشخص له دين"
  | "«على الحساب»"
  | "رقمان غير واضحين"
  | "الصندوق يصير سالباً"
  | "أكبر من المستحق"
  | "تاريخ قادم"
  | "بعد الحفظ"
  | "حُفظ جزء"
  | "انتهت مدة التراجع"
  | "إلغاء أو مرتجع أو حذف";

export type SpecialKey =
  | "غير واضح"
  | "لم يُفهم"
  | "لا جواب بعد"
  | "قبل إرسال السؤال"
  | "بعد إرساله"
  | "المخزون"
  | "أسعار المنافسين"
  | "توقع"
  | "متى يدفع فلان"
  | "قرض أو ضريبة أو قانون"
  | "قلق وفيه ربح"
  | "قلق وفيه خسارة"
  | "تحية"
  | "شكر"
  | "خارج الموضوع"
  | "السوق أو التوصيل"
  | "اعتراض على رقم"
  | "لا بيانات أبداً";

export type FailureKey =
  | "بقيت 3"
  | "انتهى الحد"
  | "توقف الذكاء عند الجميع"
  | "لم يصل الشرح"
  | "ينتظر الشرح"
  | "لا إنترنت"
  | "رُفض الإذن"
  | "المبالغ مخفية والسؤال استشارة"
  | "سطر الرأي";

export type HowToKey =
  | "كيف أسجّل بيعاً؟"
  | "كيف أسجّل مصروفاً؟"
  | "كيف أسجّل بيعاً بالدين؟"
  | "كيف أسجّل مرتجعاً؟"
  | "كيف أضيف موعد دفع؟"
  | "كيف أطابق الرصيد؟"
  | "كيف أحسب تكلفة منتج؟"
  | "كيف أعدّل عملية؟"
  | "كيف أخفي المبالغ؟"
  | "كيف أحوّل بين الصناديق؟";

export type TermKey =
  | "صافي الربح"
  | "الرصيد"
  | "الفرق بين الربح والرصيد"
  | "صافي المبيعات"
  | "المستحقات لك"
  | "الالتزامات"
  | "الدفعة المقدمة"
  | "المصاريف الثابتة"
  | "التكلفة"
  | "الربح المتوقع"
  | "نقطة التعادل"
  | "السحب الشخصي"
  | "المطابقة"
  | "صافي قيمة المشروع"
  | "الشطب";

type Gap = AskFigureAnswer["gaps"][number];

function lineOf(lines: readonly ApprovedLine[], key: string): ApprovedLine {
  const line = lines.find(candidate => candidate.key === key);
  if (!line) throw new Error(`نص معتمد غير موجود: ${key}`);
  return line;
}

function composed(line: ApprovedLine, values: SlotValues): ComposedLine | null {
  return fillLine(
    line,
    placeholders(line).map((_, index) => slot(values[index])),
  );
}

function noAnswer(): ComposedAnswer {
  const line = composeSpecial("لا جواب بعد");
  return { state: null, text: line?.text ?? "", buttons: line?.buttons ?? [], notes: [] };
}

/** «هذا الشهر» و«الشهر الماضي» في النص المعتمد تحلّ محلّهما فترة المستخدم إن ذكر واحدة. */
function withPeriods(text: string, options: ComposeOptions): string {
  const period = options.words?.periodLabel;
  const previous = options.words?.previousLabel;
  const replaced = typeof period === "string" ? text.replace(/هذا الشهر/gu, period) : text;
  return typeof previous === "string" ? replaced.replace(/الشهر الماضي/gu, previous) : replaced;
}

/** أيام فترة من تاريخيها، بعدّ الأيام المشترك؛ وزائد واحد لأن الطرفين داخلان. */
function daysBetween(from: string, to: string): number {
  return (localDateDayNumber(to) ?? 0) - (localDateDayNumber(from) ?? 0) + 1;
}

/** طرفا فترة كنطاق: «من 01/01/2027 إلى 10/01/2027». */
function rangeLabel(period: AskPeriod): string | null {
  const from = period.from ? formatDate(period.from) : null;
  const to = formatDate(period.to);
  return from && to ? `من ${from} إلى ${to}` : null;
}

/** الفترة الشهرية برقمها: «12/2026». */
function monthLabel(period: AskPeriod): string | null {
  return period.from ? `${period.from.slice(5, 7)}/${period.from.slice(0, 4)}` : null;
}

/** «آخر 7 أيام»: عدد أيام الفترة بصيغته. */
function lastDaysLabel(period: AskPeriod): string | null {
  if (!period.from) return null;
  const days = formatCount(daysBetween(period.from, period.to), "يوم");
  return days ? `آخر ${days}` : null;
}

const PERIOD_LABELS: Partial<Record<AskPeriod["kind"], (period: AskPeriod) => string | null>> = {
  since_start: () => "منذ البداية",
  day: period => formatDate(period.to),
  month: monthLabel,
  year: period => period.from?.slice(0, 4) ?? null,
  last_days: lastDaysLabel,
  week: rangeLabel,
  range: rangeLabel,
};

/** اسم الفترة كما يُعرض: الشهر برقمه، أو طرفاها، أو «آخر 7 أيام»، أو «منذ البداية». */
export function periodLabel(period: AskPeriod): string | null {
  return (PERIOD_LABELS[period.kind] ?? rangeLabel)(period);
}

const DATE = (value: string | null) =>
  value ? { value, unit: "date" as const } : { value: null, unit: "text" as const };

/** جملة القسم 2 التي يقابلها نقص في البيانات، وقيم مواضعها؛ null حيث لا نص معتمد. */
function gapLine(gap: Gap, answer: AskFigureAnswer): { key: string; values: SlotValues } | null {
  switch (gap.kind) {
    case "opening_balance_unknown":
      return { key: "الرصيد الافتتاحي غير مسجّل", values: [] };
    case "absence":
      return { key: "انقطاع عن التسجيل", values: [DATE(gap.from), DATE(gap.to)] };
    case "products_without_cost":
      return { key: "منتجات بلا تكلفة", values: [gap.count] };
    case "no_data_in_period": {
      const label = answer.period ? periodLabel(answer.period) : null;
      return gap.firstOn && label
        ? { key: "أسئلة تتغير بفترة لا بيانات فيها", values: [label, DATE(gap.firstOn)] }
        : null;
    }
    default:
      return null;
  }
}

/** القسم 2: ما ينقص البيانات جملة معتمدة ترافق الجواب؛ وما لا نص له لا يُختلق. */
export function composeGapNotes(answers: readonly AskFigureAnswer[]): ComposedLine[] {
  const seen = new Set<string>();
  return answers.flatMap(answer =>
    answer.gaps.flatMap(gap => {
      const entry = gapLine(gap, answer);
      if (!entry || seen.has(entry.key)) return [];
      seen.add(entry.key);
      const line = composed(lineOf(APPROVED_GENERAL, entry.key), entry.values);
      return line ? [line] : [];
    }),
  );
}

export function composeGeneral(key: GeneralKey, values: SlotValues = []): ComposedLine | null {
  return composed(lineOf(APPROVED_GENERAL, key), values);
}

export function composeRecording(key: RecordingKey, values: SlotValues = []): ComposedLine | null {
  return composed(lineOf(APPROVED_RECORDING, key), values);
}

export function composeSpecial(key: SpecialKey, values: SlotValues = []): ComposedLine | null {
  return composed(lineOf(APPROVED_SPECIAL, key), values);
}

export function composeFailure(key: FailureKey): ComposedLine {
  return composed(lineOf(APPROVED_FAILURES, key), []) ?? { text: "", buttons: [] };
}

/** سؤال الشخص بحسب نوع العملية: ممن حصّلت، لمن دفعت، على من الباقي… */
const PERSON_ASK: Partial<Record<AskOperationType, RecordingKey>> = {
  collect: "تحصيل",
  pay_debt: "سداد",
  pay_schedule: "سداد",
  sale: "بيع بالدين بلا اسم",
  credit_purchase: "شراء بالدين بلا اسم",
};

/** سؤال التسجيل القصير لنقص في البطاقة؛ null حيث لا نص معتمد للحقل. */
export function askForField(field: AskDraftField, type?: AskOperationType): ComposedLine | null {
  switch (field) {
    case "amount":
      return composeRecording("مبلغ البيع");
    case "category":
      return composeRecording("نوع المصروف");
    case "box":
      return composeRecording("أين المال");
    case "to_box":
      return composeRecording("تحويل");
    case "person": {
      const key = type ? PERSON_ASK[type] : undefined;
      return key ? composeRecording(key) : null;
    }
    case "date":
      return type === "order" ? composeRecording("طلب جديد") : null;
    default:
      return null;
  }
}

/** القسم 9: الخطوات والزر حرفياً. */
export function howToUse(key: HowToKey): ApprovedHowTo {
  return APPROVED_HOW_TO.find(entry => entry.key === key) ?? { key, steps: [], button: null };
}

/** القسم 10: التعريف حرفي، والمثال بقيمه بالترتيب. */
export function composeTerm(
  key: TermKey,
  values: SlotValues,
): { definition: string; example: ComposedLine | null } {
  const term = APPROVED_TERMS.find(entry => entry.key === key);
  if (!term) return { definition: "", example: null };
  return { definition: term.definition, example: composed({ key, text: term.example, buttons: [] }, values) };
}

/** يركّب جواب سؤال من القائمة من أجوبة طلباته بالترتيب نفسه. */
export function composeAnswer(
  question: AskQuestion,
  answers: readonly AskFigureAnswer[],
  options: ComposeOptions = {},
): ComposedAnswer {
  const approved = APPROVED_QUESTIONS.find(entry => entry.id === question.id);
  const rules = ANSWER_STATES[question.id];
  if (!approved || !rules || answers.length === 0) return noAnswer();
  // الحالات في الملف بترتيب العرض، وفي الجدول بترتيب المنطق؛ فتُقرن بالاسم.
  const rule = rules.find(candidate => conditionHolds(candidate.when, answers, 0, options));
  const state = approved.states.find(candidate => candidate.state === rule?.state);
  if (!state || !rule) return noAnswer();
  const slots = rule.slots.map(source => resolve(source, { answers, index: 0, options }));
  const line = fillLine(state, slots);
  return line
    ? {
        state: state.state,
        text: withPeriods(line.text, options),
        buttons: line.buttons,
        notes: composeGapNotes(answers),
      }
    : noAnswer();
}
