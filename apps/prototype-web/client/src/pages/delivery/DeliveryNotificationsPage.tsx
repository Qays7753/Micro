/**
 * ش5 (أمر مركز إشعارات واحد 29/12/2026): /v2/notifications إحالة بديلة
 * إلى /notifications بـreplace وبلا بوابة مفتاح التوصيل — المركز الواحد
 * هو الأساس (ش1/ش4) والرابط القديم يصل الصفحة الواحدة، والرجوع مرة
 * واحدة لا يدخل في لفّة. صفحة التفعيل المستقلة /v2/notifications/setup
 * تبقى كما هي. حالات الصفحة القديمة الصحيحة انتقلت إلى اختبارات الصفحة
 * الواحدة (OwnerNotifications.dom.test.tsx).
 */
import { Redirect } from "wouter";

export function DeliveryNotificationsRedirect() {
  return <Redirect to="/notifications" replace />;
}

export default DeliveryNotificationsRedirect;
