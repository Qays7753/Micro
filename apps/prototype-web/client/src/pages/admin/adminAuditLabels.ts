/**
 * لوحة الإدارة — صفحة السجل (أ.7، الخطوة 3): جداول التسميات وخرائط
 * الروابط. وحدة بيانات خالصة: الإجراءات المعروفة بفعل ماضٍ، والمجهول
 * يُعرض برمزه مع «إجراء إداري» — لا نص مختلق؛ وأنواع الموضوعات التي لها
 * شاشة متاحة اليوم وحدها تُعرض برابط (لا روابط ميتة).
 */

/** الإجراءات المعروفة بفعل ماضٍ (أ.7) — مصدرها أسماء الأفعال الحية في
 * network_audit_event (worker) كما جُردت في تقرير الخطوة 1. */
export const ACTION_LABELS: Record<string, string> = {
  /* التوصيل v2 — قرارات الإدارة */
  delivery_v2_application_accepted: "قبول تقديم سائق",
  delivery_v2_application_rejected: "رفض تقديم سائق",
  delivery_v2_profile_edit_accepted: "قبول تعديل ملف سائق",
  delivery_v2_profile_edit_rejected: "رفض تعديل ملف سائق",
  delivery_v2_driver_suspended: "إيقاف سائق",
  delivery_v2_driver_reactivated: "إعادة سائق",
  delivery_v2_driver_warned: "تنبيه سائق",
  delivery_v2_case_closed: "إغلاق بلاغ",
  delivery_v2_no_show_decision: "قرار «لم يحضر»",
  delivery_v2_admin_closed_booking: "إغلاق حجز",
  delivery_v2_admin_rating_decision: "قرار اعتراض التقييم",
  delivery_v2_admin_alert: "تنبيه إداري",
  delivery_v2_admin_flags_ignored: "تجاهل الإشارات",
  delivery_v2_project_suspended: "إيقاف حجز مشروع",
  delivery_v2_project_delivery_restored: "إعادة حجز مشروع",
  delivery_v2_price_approved: "قبول سعر",
  delivery_v2_price_rejected: "رفض سعر",
  /* السوق — قرارات مراجعة السوق */
  review_profile_suspend: "إيقاف مورد في السوق",
  review_profile_unsuspend: "رفع إيقاف مورد",
  review_listing_approve: "قبول إعلان",
  review_listing_changes_requested: "طلب تعديل إعلان",
  review_listing_reject: "رفض إعلان",
  review_listing_admin_suspend: "إيقاف إعلان",
  review_listing_unsuspend: "إعادة إعلان",
  review_media_approve: "قبول صورة",
  review_media_reject: "رفض صورة",
  review_report_acknowledge: "إشعار بلاغ",
  review_report_request_information: "طلب معلومات عن بلاغ",
  review_report_restrict: "تقييد بلاغ",
  review_report_close: "إغلاق بلاغ",
  /* الحسابات والإعدادات */
  identity_suspended: "إيقاف هوية",
  identity_suspension_lifted: "رفع إيقاف هوية",
  admin_booking_cancelled: "إلغاء إداري لحجز",
  admin_setting_update: "تغيير إعداد",
  admin_business_action_denied: "رفض عمل تجاري من حساب الإدارة",
  signin_bootstrap_admin_refused: "رفض منح الإدارة",
};

/** أنواع الموضوعات التي لها شاشة متاحة اليوم — الباقي بلا رابط.
 * الخطوة 4 (أ.13): الروابط إلى المسارات الجديدة داخل الإطار الإداري.
 * الخطوة 5 (أ.6): الهوية إلى صفحة الشخص، والإعلان إلى عرضه المركز،
 * والحجز إلى عرضه للقراءة (المعرّف bkg_… يعمل في النقطة نفسها). */
export const SUBJECT_ROUTES: Partial<Record<string, (objectId: string) => string>> = {
  driver_profile: objectId => `/admin/delivery/drivers/${objectId}`,
  driver_profile_change: objectId => `/admin/delivery/changes/${objectId}`,
  delivery_admin_case: objectId => `/admin/delivery/cases/${objectId}`,
  network_project: objectId => `/admin/delivery/projects/${objectId}`,
  network_settings: () => "/admin/settings",
  network_identity: objectId => `/admin/people/${objectId}`,
  /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): عرض الإعلان القديم زال
   * مع شاشة المراجعة القديمة — سطر سجل الإعلان القديم يفتح تبويب الإعلانات
   * من الشاشة الجديدة (الإحالة الدائمة نفسها؛ معرف الجدول القديم مات
   * مع جدوله في الخطوة 4 فلا عرض فردي له). */
  supplier_listing: () => `/admin/market?tab=listings`,
  delivery_booking: objectId => `/admin/delivery/bookings/${objectId}`,
};

export const OBJECT_TYPE_LABELS: Record<string, string> = {
  supplier_profile: "مورد",
  supplier_listing: "إعلان",
  media_object: "صورة",
  market_report: "بلاغ",
  driver_profile: "سائق",
  driver_profile_change: "تعديل ملف سائق",
  delivery_booking: "حجز",
  delivery_admin_case: "بلاغ حجز",
  delivery_flag: "إشارة",
  network_project: "مشروع",
  driver_invitation: "دعوة سائق",
  delivery_route_request: "طلب طريق",
  task_rating: "تقييم",
  network_identity: "هوية",
  network_membership: "عضوية",
  workspace: "مساحة عمل",
  network_settings: "إعداد",
};

export const SECTION_LABELS: Record<string, string> = {
  market: "السوق",
  delivery: "التوصيل",
  accounts: "الحسابات",
  settings: "الإعدادات",
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? `إجراء إداري (${action})`;
}

export function objectLabel(objectType: string): string {
  return OBJECT_TYPE_LABELS[objectType] ?? objectType;
}
