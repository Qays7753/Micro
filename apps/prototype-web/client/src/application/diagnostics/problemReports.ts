/**
 * أمر «أبلغ عن مشكلة» (30/12/2026): وحدة إرسال بلاغ المستخدم إلى الخادم —
 * منفصلة عن وحدة أعطال الشاشات (لا تشاركها حصتها ولا بصماتها). مسار
 * واحد POST /api/problem-reports، والمستخدم المسجل وحده (الخادم يرفض
 * الزائر 401). لا تخزين محلي إطلاقاً — النص في ذاكرة النموذج وحده.
 */
import { apiFetch } from "@/application/network";

/** صورة البلاغ المرسلة — الحقول الأربعة حصراً كما يقبلها الخادم. */
export interface ProblemReportInput {
  /** معرّف يولّده العميل؛ إعادة الإرسال به لا تنشئ بلاغاً ثانياً. */
  id: string;
  /** النص بعد القص (5–500 حرفاً). */
  text: string;
  /** قالب الشاشة من routeTemplateFor — بلا معرّفات ولا استعلام. */
  screen: string;
  /** نسخة التطبيق (appIdentity). */
  appVersion: string;
}

/** إرسال بلاغ المستخدم — يرمي ApiError عند الرفض (401/400/429/503)
 * أو خطأ الشبكة عند الانقطاع؛ النص لا يُعاد في أي خطأ. */
/** رد الإرسال: ok دائماً عند القبول، وreportNo رقم البلاغ (ترحيل 0062)
 * أو null قبل تطبيقه — وإعادة الإرسال بالمعرّف نفسه ترجع الرقم نفسه. */
export interface ProblemReportSubmitted {
  ok: true;
  reportNo: number | null;
}

export async function submitProblemReport(input: ProblemReportInput): Promise<ProblemReportSubmitted> {
  return apiFetch<ProblemReportSubmitted>("/api/problem-reports", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
