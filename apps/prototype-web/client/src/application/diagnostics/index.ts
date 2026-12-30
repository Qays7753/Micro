/* باب عام حقيقي (STR-615 الشاملة — الخطوة ٦ من برنامج تصحيح PR 316،
 * 2026-10-06): هذا البرميل يصدّر حصرًا ما تستهلكه مستهلكات الميزة من
 * الواجهة (صفحات/مكونات/عرض/PWA — قياس رسم الاستيراد الحي أدناه)، لا رمزًا
 * بلا مستهلك ولا برميلًا عامًا (PC-3: توسيع السطح تعديل مقصود بنفس الـPR).
 * الاستيراد الداخلي للتطبيق من ملفات الوحدة مباشر كما هو (نمط Wave B/
 * ADR-011). جذر التركيب (PrototypeServicesContext) يستورد التنفيذات
 * مباشرةً باستثناء موثق — طبقة التوصيل المعينة (نمط DI) ولعزل كومة
 * الإقلاع (بروتوكول FIN-001/OPS-003 للميزانية)؛ توثيقه في سجل الملكية.
 * الأنواع أعيد تصديرها `export type` والقيم `export` — شرط أمان الاستيراد
 * الديناميكي للباب (مدخل الشظية يحتاج جدول تصدير حاضرًا في زمن التشغيل).
 */

export { localDiagnostics } from "./localDiagnosticsService";

export { routeTemplateFor } from "./routeTemplate";

/* ح3 (أمر pre-trial-hardening — 28/12/2026): وحدة إرسال أعطال الشاشات —
 * مستهلكاها من الواجهة (ErrorBoundary للتقرير وmain.tsx لمستمعي الإقلاع)
 * يستوردها من هذا الباب (STR-615)؛ التسجيل المحلي نفسه لم يمس. */
export { installCrashReportListeners, reportClientCrash } from "./crashReporter";
export type { CrashReportCode } from "./crashReporter";

/* أمر «أبلغ عن مشكلة» (30/12/2026): إرسال بلاغ المستخدم إلى الخادم —
 * وحدة منفصلة عن أعطال الشاشات (لا حصة مشتركة ولا بصمات). المستهلكان:
 * نموذج الإعدادات وشاشة العطل (ErrorBoundary). */
export { submitProblemReport } from "./problemReports";
/* نسخة التطبيق — مستهلكها نموذج البلاغ (appVersion) من الباب نفسه (STR-615). */
export { appIdentity } from "@/application/identity/buildIdentity";
export type { ProblemReportInput } from "./problemReports";
