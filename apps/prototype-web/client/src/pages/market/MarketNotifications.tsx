/**
 * ش5 (أمر مركز إشعارات واحد 29/12/2026): /market/notifications إحالة
 * بديلة إلى /notifications بـreplace — المركز الواحد هو الأساس (ش1/ش4)
 * والرابط القديم يصل الصفحة الواحدة، والرجوع مرة واحدة لا يدخل في لفّة.
 * بلا بوابة ولا قائمة — والصفحة القديمة انتقل محتواها الصحيح إلى الصفحة
 * الواحدة وحالات اختبارها الصحيحة إلى اختبارات الصفحة الواحدة.
 */
import { Redirect } from "wouter";

export default function MarketNotificationsRedirect() {
  return <Redirect to="/notifications" replace />;
}
