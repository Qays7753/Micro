/**
 * أمر أساس القالب 2/1/2027 (البند 4 — الحالة الخاصة «انتهاء الجلسة»):
 * الدخول ثم العودة إلى المكان نفسه، والمدخلات باقية ما دام التبويب مفتوحاً.
 *
 * اليوم: حين تنتهي الجلسة تُستبدل الصفحة بشاشة الدخول فيُفقد ما كُتب في
 * النموذج. هنا: كل نموذج يودع مسودته في الذاكرة (لا في الهاتف — لا
 * تخزين محلي) حين يُفكَّك، وإن كان سبب الفك انتهاء الجلسة (علامة تضعها
 * بوابة الجلسة) تستعيد المسودة عند تركيبه من جديد بعد الدخول. أي مغادرة
 * أخرى لا تستعيد شيئاً: المسودة القديمة تُرمى.
 */
export interface FormDraft {
  readonly values: readonly unknown[];
}

const drafts = new Map<string, FormDraft>();
let sessionExpired = false;

/** تضعها بوابة الجلسة حين يصبح المستخدم غير مسجَّل بعد أن كان مسجلاً. */
export function markSessionExpired(): void {
  sessionExpired = true;
}

/** يودع النموذج مسودته عند الفك (الذاكرة وحدها). */
export function rememberFormDraft(route: string, values: readonly unknown[]): void {
  drafts.set(route, { values });
}

/** يستعيد مسودة المسار مرة واحدة بعد انتهاء الجلسة فقط؛ وما عدا ذلك يُرمى. */
export function takeFormDraft(route: string): FormDraft | null {
  const draft = drafts.get(route) ?? null;
  drafts.delete(route);
  if (!sessionExpired || draft === null) return null;
  sessionExpired = false;
  return draft;
}

/** اختبارات فقط: مسح كل شيء. */
export function clearFormDrafts(): void {
  drafts.clear();
  sessionExpired = false;
}
