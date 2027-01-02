/**
 * خلاصة فهم جملة كسطر واحد للمقارنة في اختبارات الجمل: الحقول التي لها قيمة وحدها.
 * مشتركة بين fixture الجمل المستقلة وجمل أمر النسخة الثالثة.
 */
import type { AskUnderstanding } from "../conversation.js";

/** الحقول التي لها قيمة وحدها. */
export function filled(value: object): string {
  const entries = Object.entries(value).filter(
    ([, entry]) => entry !== null && !(Array.isArray(entry) && entry.length === 0),
  );
  return entries.length > 0 ? JSON.stringify(Object.fromEntries(entries)) : "";
}

export function summary(got: AskUnderstanding): string {
  return [
    got.confident ? "واثق" : "غير واثق",
    got.kind,
    got.questionIds.join(","),
    got.period ? `${got.period.kind} ${got.period.from ?? ""}..${got.period.to}` : "",
    got.compare ? `compare ${JSON.stringify(got.compare)}` : "",
    filled(got.filter),
    filled(got.params),
    got.topic ?? "",
    got.special ?? "",
    got.page ?? "",
    got.choice ? `choice ${got.choice.reason}` : "",
    got.unread.length > 0 ? `unread ${got.unread.join(",")}` : "",
    ...got.operations.map(filled),
  ]
    .filter(part => part !== "")
    .join(" | ");
}
