/**
 * باب بيت المالك (أمر ما قبل الإطلاق 6.3 — SYS-42/45): أسطح المالك الشخصية
 * تعبر من هنا حصراً (نمط بيوت التطبيق — R6/STR-615). توسيع سطحه تعديل
 * مقصود بنفس الـPR (PC-3).
 */
export {
  type OwnerDeliveryCountNotification,
  type OwnerMarketCounts,
  DELIVERY_OWNER_ACTION_TYPES,
  isDeliveryOwnerActionType,
  ownerBellCounts,
} from "./ownerNotifications";
/* ش4 (أمر مركز إشعارات واحد 29/12/2026): خدمة المركز الواحدة عبر الباب —
 * الصفحة والجرس يقرأان من ش1/ش2 لا من النداءَين القديمين. */
export {
  type NotificationCenterCountsDto,
  type NotificationCenterPageDto,
  type NotificationCenterReadInput,
  type NotificationCenterRowDto,
  fetchNotificationCenter,
  fetchNotificationCenterCounts,
  markNotificationCenterRead,
  publishNotificationCenterCounts,
  subscribeNotificationCenterCounts,
} from "./ownerNotificationCenter";
