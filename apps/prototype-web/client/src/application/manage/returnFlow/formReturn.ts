/**
 * أمر «راجع فلوسك» 29/12/2026 (ر4): جسر «تراجع» بين نماذج العمليات
 * وشاشة المراجعة — النموذج الذي حُفظ منه جواب المراجعة (تسليم أو مصروف
 * أو سداد) يرجع إلى المراجعة حاملاً معرّفات العمليات التي أنشأها الجواب
 * (?savedOps=…&saved=…) فتعرض رسالة «تراجع» الخمس ثوان (ر3) وتعمل بعد
 * الرجوع من النموذج كما بعد الجواب المباشر. الدالة الواحدة المشتركة
 * لكل النماذج — لا تكرار محلي.
 */

/** معامل المعرّفات في رابط رجوع المراجعة. */
const SAVED_OPS_PARAM = "savedOps";

/** معامل نوع الجواب (نص رسالة التراجع): تسليم أو دفع. */
const SAVED_KIND_PARAM = "saved";

/** نوع جواب المراجعة المسجَّل من نموذج أو جواب مباشر. */
export type ReviewSavedKind = "deliver" | "payment";

/** هل هذا الهدف رجوعاً إلى شاشة المراجعة؟ (وحدها تعرض «تراجع» ر3) */
export function isReviewReturnPath(target: string): boolean {
  return target === "/manage/review" || target.startsWith("/manage/review?");
}

/** رابط الرجوع إلى المراجعة ومعه معرّفات عمليات الجواب ونوعه — الهدف
 *  ليس المراجعة يعود كما هو بلا أي تغيير. */
export function withSavedOperations(target: string, operationIds: string[], kind: ReviewSavedKind): string {
  if (!isReviewReturnPath(target) || operationIds.length === 0) return target;
  const joiner = target.includes("?") ? "&" : "?";
  return `${target}${joiner}${SAVED_OPS_PARAM}=${encodeURIComponent(operationIds.join(","))}&${SAVED_KIND_PARAM}=${kind}`;
}

/** جواب مسجَّل في رابط المراجعة: معرّفاته ونوعه (null: لا شيء) — قيم
 *  مجهولة أو غير صالحة تُهمل بصمت (نمط عقد التنقل الموحّد). */
export function savedAnswerOf(
  search: string | null | undefined,
): { operationIds: string[]; kind: ReviewSavedKind } | null {
  if (search === null || search === undefined) return null;
  let query: URLSearchParams;
  try {
    query = new URLSearchParams(search);
  } catch {
    return null;
  }
  const raw = query.get(SAVED_OPS_PARAM);
  if (raw === null || raw.length === 0) return null;
  const shape = /^[A-Za-z0-9-]+(,[A-Za-z0-9-]+)*$/;
  if (!shape.test(raw)) return null;
  const kindRaw = query.get(SAVED_KIND_PARAM);
  const kind: ReviewSavedKind = kindRaw === "deliver" ? "deliver" : "payment";
  return { operationIds: raw.split(","), kind };
}
