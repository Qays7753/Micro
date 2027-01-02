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
import { systemClock, type Clock } from "@/application/time/clock";

export interface FormDraft {
  readonly values: readonly unknown[];
}

/* المسودة تُودع وقت الفك؛ ولا تُستعاد إلا إن كان الفك نفسه بسبب انتهاء
 * الجلسة: أي وقع في لحظة العلامة أو قبله بأقل من ثانيتين. مسودة قديمة
 * (حُفظت قيمها أو تُركت بمغادرة عادية) لا تُستعاد بعد انتهاء جلسة لاحق. */
const EXPIRY_WINDOW_MS = 2_000;

const drafts = new Map<string, { values: readonly unknown[]; at: string }>();
let sessionExpiredAt: string | null = null;

/** تضعها بوابة الجلسة حين يصبح المستخدم غير مسجَّل بعد أن كان مسجلاً. */
export function markSessionExpired(clock: Clock = systemClock): void {
  sessionExpiredAt = clock();
}

/** يودع النموذج مسودته عند الفك (الذاكرة وحدها). */
export function rememberFormDraft(
  route: string,
  values: readonly unknown[],
  clock: Clock = systemClock,
): void {
  drafts.set(route, { values, at: clock() });
}

/** يستعيد مسودة المسار مرة واحدة بعد انتهاء الجلسة فقط؛ وما عدا ذلك يُرمى. */
export function takeFormDraft(route: string): FormDraft | null {
  const draft = drafts.get(route) ?? null;
  drafts.delete(route);
  if (sessionExpiredAt === null || draft === null) return null;
  const rememberedAt = Date.parse(draft.at);
  const expiredAt = Date.parse(sessionExpiredAt);
  if (rememberedAt < expiredAt - EXPIRY_WINDOW_MS || rememberedAt > expiredAt + EXPIRY_WINDOW_MS) {
    return null;
  }
  sessionExpiredAt = null;
  return { values: draft.values };
}

/** مسح كل المسودات: حين يصبح المسجَّل على التبويب شخصاً آخر، وفي الاختبارات. */
export function clearFormDrafts(): void {
  drafts.clear();
  sessionExpiredAt = null;
}
