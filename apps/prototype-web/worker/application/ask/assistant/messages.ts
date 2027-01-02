/**
 * رسائل «اسأل مايكرو» إلى النموذج — النسخة الثالثة (أمر 2/1/2027): الجزء الثابت
 * أولاً (التعليمات ثم الأمثلة) والمتغير آخراً. نص المستخدم والملاحظات والذاكرة
 * داخل حدود واضحة كبيانات، وكل ما خارج الحدود من كلام مايكرو وحده.
 * الأمثلة تُبنى بالدالتين نفسيهما اللتين تبنيان الطلب الحقيقي، فتُرسل بالشكل نفسه.
 * لا رقم هاتف ولا بريد ولا رابط ولا اسم مسجّل يصل هنا: ينظّفها المسار قبل البناء.
 */
import { ASK_QUESTIONS } from "../../../../../../src/domain/ask/questions.js";
import { UNDERSTAND_CLOSING, UNDERSTAND_SYSTEM_HEAD, UNDERSTAND_SYSTEM_TAIL } from "./prompts/understand.ts";
import { UNDERSTAND_EXAMPLES } from "./prompts/understandExamples.ts";
import {
  EXPLAIN_CLOSING,
  EXPLAIN_NO_MORE_FIGURES,
  EXPLAIN_PREVIOUS_ASK_LABEL,
  EXPLAIN_RETRY_PREFIX,
  EXPLAIN_RETRY_SUFFIX,
  EXPLAIN_SYSTEM_TEXT,
  EXPLAIN_TASK_LINES,
} from "./prompts/explain.ts";
import { EXPLAIN_EXAMPLES } from "./prompts/explainExamples.ts";
import { understandContextLines, type UnderstandContextInput } from "./context.ts";
import { stripContacts } from "./privacy.ts";

export interface AskMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** بداية ونهاية الجزء المتغير — بيانات لا تعليمات. */
export const ASK_DATA_OPEN = "【بيانات】";
export const ASK_DATA_CLOSE = "【نهاية البيانات】";

const NOTHING = "لا شيء";

/** قيمة متغيرة داخل حدود البيانات: بلا أقواس الحدود نفسها فلا يخرج نص من داخلها،
 * وبلا بريد ولا رابط ولا رمز `{{}}` (أ5و) — حماية في البناء نفسه لا في المسار وحده. */
export function askDataValue(value: string): string {
  return value.replace(/[【】]/g, "");
}

/** نص من المستخدم أو الملاحظات أو الذاكرة داخل البيانات: وبلا بريد ولا رابط ولا رمز `{{}}`
 * (أ5و) — حماية في البناء نفسه لا في المسار وحده. سطور الأرقام لا تمرّ هنا فتبقى رموزها. */
export function askUserValue(value: string): string {
  return askDataValue(stripContacts(value));
}

const joined = (values: readonly string[]): string => (values.length === 0 ? NOTHING : values.join("\n"));

/** قائمة الأسئلة (الرقم والعنوان) — ثابتة في أول التعليمات، ومولَّدة من كود مايكرو. */
export function understandQuestionsList(): string {
  return ASK_QUESTIONS.map(question => `${question.id}. ${question.title}`).join("\n");
}

/** نص تعليمات الفهم الكامل: النص الثابت حول قائمة الأسئلة المولَّدة من الكود. */
export function understandSystemMessage(): AskMessage {
  return {
    role: "system",
    content: `${UNDERSTAND_SYSTEM_HEAD}${understandQuestionsList()}\n\n${UNDERSTAND_SYSTEM_TAIL}`,
  };
}

/** الجزء المتغير للفهم: سطرا `CONTEXT` عند الحاجة، ثم الرسالة السابقة والرسالة داخل البيانات. */
export function understandRequestMessage(input: UnderstandContextInput): AskMessage {
  const lines = [
    ...understandContextLines(input),
    ASK_DATA_OPEN,
    ...(input.recent === null ? [] : [`الرسالة السابقة: «${askUserValue(input.recent)}»`]),
    `رسالة المستخدم: «${askUserValue(input.text)}»`,
    ASK_DATA_CLOSE,
    UNDERSTAND_CLOSING,
  ];
  return { role: "user", content: lines.join("\n") };
}

/** مثال واحد كطلب كامل بالشكل الحقيقي: سياقه ورسالته في رسالة، وجوابه في الثانية. */
export function understandExamplePair(example: (typeof UNDERSTAND_EXAMPLES)[number]): AskMessage[] {
  const request = understandRequestMessage({
    today: example.context.today,
    namedMonth: example.context.namedMonth ?? null,
    previousQuestion: example.context.previousQuestion ?? null,
    drafts: example.context.drafts ?? [],
    advisor: example.context.advisor ?? null,
    recent: null,
    text: example.user,
  });
  return [request, { role: "assistant", content: example.json }];
}

/** أمثلة الفهم السبعة والعشرون، كل مثال رسالتان، بترتيب المواصفة. */
export function understandExampleMessages(): AskMessage[] {
  return UNDERSTAND_EXAMPLES.flatMap(example => understandExamplePair(example));
}

/** رسائل طلب الفهم كاملة. */
export function understandMessages(input: UnderstandContextInput): AskMessage[] {
  return [understandSystemMessage(), ...understandExampleMessages(), understandRequestMessage(input)];
}

export interface ExplainRequestInput {
  /** سطر «المطلوب» كما في المواصفة. */
  task: string;
  /** «لا توجد أرقام أخرى»: لا أرقام أخرى تُطلب. */
  noMoreFigures: boolean;
  /** سؤال المساعد السابق حين تكون رسالة المستخدم جوابه. */
  previousAsk: string | null;
  /** الحزمة: سطر لكل رقم برمزه ووحدته واتجاهه. */
  figures: string[];
  /** ملاحظات العمليات التي في الحزمة (منظّفة)، أو لا شيء. */
  notes: string[];
  /** ما في الذاكرة (منظّف)، أو لا شيء. */
  memory: string[];
  /** تنبيهات نقص البيانات، أو لا شيء. */
  gaps: string[];
  /** نص رسالة المستخدم (منظّف). */
  text: string;
}

/** سطر «المطلوب» لوضع حقيقي: الشرح حتى 4 جمل، والاستشارة حتى 6. */
export function explainTaskLine(mode: "explain" | "consult"): string {
  return EXPLAIN_TASK_LINES[mode];
}

/** نص تعليمات الشرح الكامل — النص الثابت كما هو. */
export function explainSystemMessage(): AskMessage {
  return { role: "system", content: EXPLAIN_SYSTEM_TEXT };
}

/** الجزء المتغير للشرح: المطلوب، وما يكتبه مايكرو قبل البيانات، ثم الحزمة والسؤال. */
export function explainRequestMessage(input: ExplainRequestInput): AskMessage {
  const lines: string[] = [`المطلوب: ${input.task}`];
  if (input.noMoreFigures) lines.push(EXPLAIN_NO_MORE_FIGURES);
  if (input.previousAsk !== null)
    lines.push(`${EXPLAIN_PREVIOUS_ASK_LABEL}: ${askUserValue(input.previousAsk)}`);
  lines.push(
    ASK_DATA_OPEN,
    "الأرقام:",
    ...input.figures.map(figure => askDataValue(figure)),
    `نقص البيانات: ${askDataValue(joined(input.gaps))}`,
    `ملاحظات العمليات: ${askUserValue(joined(input.notes))}`,
    `الذاكرة: ${askUserValue(joined(input.memory))}`,
    `رسالة المستخدم: ${askUserValue(input.text)}`,
    ASK_DATA_CLOSE,
    EXPLAIN_CLOSING,
  );
  return { role: "user", content: lines.join("\n") };
}

/** أمثلة الشرح السبعة: الطلب ثم الجواب، بترتيب المواصفة. */
export function explainExampleMessages(): AskMessage[] {
  return EXPLAIN_EXAMPLES.flatMap(example => [
    explainRequestMessage({
      task: example.task,
      noMoreFigures: example.noMoreFigures,
      previousAsk: example.previousAsk,
      figures: [...example.figures],
      notes: [example.notes],
      memory: [example.memory],
      gaps: [example.gap],
      text: example.user,
    }),
    { role: "assistant" as const, content: example.json },
  ]);
}

/** المحاولة الثانية: الجواب المرفوض كما كتبه النموذج، وسبب ثابت من مايكرو. */
export interface ExplainRetry {
  refusedAnswer: string;
  reason: string;
}

/** رسالة المحاولة الثانية — خارج كتلة البيانات، وسببها نص ثابت لا متغير فيه. */
export function explainRetryMessage(reason: string): AskMessage {
  return { role: "user", content: `${EXPLAIN_RETRY_PREFIX}${reason}${EXPLAIN_RETRY_SUFFIX}` };
}

/** رسائل طلب الشرح كاملة؛ وفي المحاولة الثانية يُعاد الطلب نفسه ثم الجواب المرفوض ثم رسالة التصحيح. */
export function explainMessages(input: ExplainRequestInput, retry: ExplainRetry | null = null): AskMessage[] {
  const request = explainRequestMessage(input);
  if (retry === null) return [explainSystemMessage(), ...explainExampleMessages(), request];
  return [
    explainSystemMessage(),
    ...explainExampleMessages(),
    request,
    { role: "assistant", content: retry.refusedAnswer },
    explainRetryMessage(retry.reason),
  ];
}
