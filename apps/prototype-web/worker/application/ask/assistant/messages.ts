/**
 * رسائل «اسأل مايكرو» إلى النموذج (أمر خادم المساعد الذكي 31/12/2026 — ذ4):
 * الجزء الثابت أولاً (التعليمات ثم الأمثلة) والمتغير آخراً، ونص المستخدم
 * والملاحظات والذاكرة داخل حدود واضحة كبيانات. لا رقم هاتف ولا اسم مسجّل
 * يصل هنا: ينظّفها المسار قبل البناء (ذ5 وذ6).
 */
import { ASK_QUESTIONS } from "../../../../../../src/domain/ask/questions.js";
import { UNDERSTAND_EXAMPLES, UNDERSTAND_SYSTEM_TEXT } from "./prompts/understand.ts";
import { EXPLAIN_EXAMPLES, EXPLAIN_SYSTEM_TEXT } from "./prompts/explain.ts";

export interface AskMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** بداية ونهاية الجزء المتغير — بيانات لا تعليمات. */
export const ASK_DATA_OPEN = "【بيانات】";
export const ASK_DATA_CLOSE = "【نهاية البيانات】";

/** أسطر «المفتاح: القيمة» داخل حدود البيانات؛ القيمة النصية بين «». */
export function askDataBlock(lines: Array<[string, string]>): string {
  /* حدود البيانات رموز خادمية: أي قيمة قادمة من المستخدم أو الملاحظات أو
   * الذاكرة تُنزع منها الأقواس نفسها، فلا يخرج نصٌ من داخل الحدود بكتابة
   * «نهاية البيانات» فيه (مراجعة الإغلاق 01/01/2027). */
  const body = lines.map(([label, value]) => `${label}: «${value.replace(/[【】]/g, "")}»`).join("\n");
  return `${ASK_DATA_OPEN}\n${body}\n${ASK_DATA_CLOSE}`;
}

/** قائمة الأسئلة (الرقم والعنوان) — ثابتة في أول التعليمات. */
export function understandQuestionsList(): string {
  return ASK_QUESTIONS.map(question => `${question.id}. ${question.title}`).join("\n");
}

/** نص تعليمات الفهم الكامل: النص الثابت + قائمة الأسئلة + المخطط. */
export function understandSystemMessage(schemaJson: string): AskMessage {
  return {
    role: "system",
    content: `${UNDERSTAND_SYSTEM_TEXT}\nالأسئلة المعروفة (الرقم والعنوان):\n${understandQuestionsList()}\nالمخطط:\n${schemaJson}`,
  };
}

/** أمثلة الفهم: رسالة مستخدم ثم جواب النموذج، بهذا الترتيب. */
export function understandExampleMessages(): AskMessage[] {
  return UNDERSTAND_EXAMPLES.flatMap(example => [
    { role: "user" as const, content: example.user },
    { role: "assistant" as const, content: example.json },
  ]);
}

export interface UnderstandVariable {
  today: string;
  /** آخر رسالتين من المستخدم، الأقدم أولاً (منظّفتان). */
  recent: string[];
  /** نص المستخدم (منظّف). */
  text: string;
}

/** الجزء المتغير للفهم: اليوم، ثم الرسالتان السابقتان، ثم الرسالة. */
export function understandVariableMessage(variable: UnderstandVariable): AskMessage {
  return {
    role: "user",
    content: askDataBlock([
      ["تاريخ اليوم", variable.today],
      ...variable.recent.map((recent, index): [string, string] => [`الرسالة السابقة ${index + 1}`, recent]),
      ["رسالة المستخدم", variable.text],
    ]),
  };
}

/** رسائل طلب الفهم كاملة. */
export function understandMessages(schemaJson: string, variable: UnderstandVariable): AskMessage[] {
  return [
    understandSystemMessage(schemaJson),
    ...understandExampleMessages(),
    understandVariableMessage(variable),
  ];
}

/** نص تعليمات الشرح الكامل: النص الثابت + المخطط. */
export function explainSystemMessage(schemaJson: string): AskMessage {
  return { role: "system", content: `${EXPLAIN_SYSTEM_TEXT}\nالمخطط:\n${schemaJson}` };
}

/** أمثلة الشرح: الحزمة ثم الجواب. */
export function explainExampleMessages(): AskMessage[] {
  return EXPLAIN_EXAMPLES.flatMap(example => [
    { role: "user" as const, content: example.pack },
    { role: "assistant" as const, content: example.json },
  ]);
}

export interface ExplainVariable {
  today: string;
  /** الحزمة: سطر لكل رقم برمزه ووحدته واتجاهه. */
  pack: string[];
  /** ملاحظات العمليات التي في الحزمة (منظّفة، ≤ 200 حرف لكل ملاحظة)، أو لا شيء. */
  notes: string[];
  /** ما في الذاكرة مما يخص الموضوع (منظّف)، أو لا شيء. */
  memory: string[];
  /** تنبيهات نقص البيانات، أو لا شيء. */
  gaps: string[];
  mode: "explain" | "consult";
  /** نص سؤال المستخدم (منظّف). */
  text: string;
  recent: string[];
  /** سبب رفض المحاولة الأولى، في المحاولة الثانية فقط. */
  rejectionReason: string | null;
}

/** الجزء المتغير للشرح: الحزمة، وملاحظات عملياتها، والذاكرة، ونقص البيانات، ثم السؤال. */
export function explainVariableMessage(variable: ExplainVariable): AskMessage {
  const lines: Array<[string, string]> = [
    ["تاريخ اليوم", variable.today],
    ["الوضع", variable.mode],
  ];
  lines.push(["حزمة الأرقام", variable.pack.length === 0 ? "لا شيء" : variable.pack.join("\n")]);
  lines.push(["ملاحظات العمليات", variable.notes.length === 0 ? "لا شيء" : variable.notes.join("\n")]);
  lines.push(["الذاكرة", variable.memory.length === 0 ? "لا شيء" : variable.memory.join("\n")]);
  lines.push(["نقص البيانات", variable.gaps.length === 0 ? "لا شيء" : variable.gaps.join("\n")]);
  variable.recent.forEach((recent, index) => lines.push([`الرسالة السابقة ${index + 1}`, recent]));
  lines.push(["رسالة المستخدم", variable.text]);
  if (variable.rejectionReason !== null) lines.push(["سبب رفض الجواب السابق", variable.rejectionReason]);
  return { role: "user", content: askDataBlock(lines) };
}

/** رسائل طلب الشرح كاملة. */
export function explainMessages(schemaJson: string, variable: ExplainVariable): AskMessage[] {
  return [explainSystemMessage(schemaJson), ...explainExampleMessages(), explainVariableMessage(variable)];
}
