/**
 * بيت المالك — عدّادات إشعارات المنصة (أمر ما قبل الإطلاق 6.3 — SYS-42/45):
 * الجرس الشخصي في الترويسة يحتاج العدين الموحّدين (غير المقروء و«يتطلب
 * إجراءك») من مصدري المستخدم (السوق والتوصيل) — هذه الوحدة النقية تجمع
 * العدّادات فقط بلا أي استيراد من بيت آخر (R9/D-07: صفر حواف أزواج بيوت
 * تطبيق جديدة؛ البيانات تصل من المستدعي عبر أشكال بنيوية).
 *
 * تعريف «يتطلب إجراءك» لكل مصدر — موثق ومغلق:
 *  - السوق: علامة الخادم needsAction (§19.1 — مستقلة عن قراءة التنبيه).
 *  - التوصيل: إشعار غير مقروء من نوع تطلب نصوصه (§12.2) إجابة المالك
 *    الصريحة — مجموعة مغلقة: موافقة السعر، اقتراح G-08، تأكيد التسليم
 *    (العادي والدفع عند الاستلام)، تأكيد استلام المبلغ، وتذكير التقييم.
 *    غير المقروء حصرًا: الزيارة تُعلّمه مقروءًا فينحصر الباب بالفعل المعلّق.
 *    (تذكيرات بلا أمر صريح — no_reply/auto_close/delivery_failed «اتصل به»
 *    نصيحة اتصال لا حالة تنتظر إدخال المالك — خارج المجموعة عمداً.)
 *
 * لا نصوص عربية هنا (حد كثافة النص وحارس الحرفيات) — التسميات من
 * مستهلك الواجهة.
 */

/** إشعار توصيل بالشكل البنيوي الذي تحتاجه العدّادات (المستدعي يمرر DTO البيت). */
export interface OwnerDeliveryCountNotification {
  type: string;
  readAt: number | null;
}

/** عدّادات السوق بالشكل البنيوي (مستقيمة من استجابة الخادم). */
export interface OwnerMarketCounts {
  unreadCount: number;
  needsAction: number;
}

/** المجموعة المغلقة الموثقة أعلاه — أنواع إشعارات التوصيل التي تنتظر إدخال المالك. */
export const DELIVERY_OWNER_ACTION_TYPES: ReadonlySet<string> = new Set([
  "dv2_o_driver_offered_other_price",
  "dv2_o_proposal_received",
  "dv2_o_delivered_recorded",
  "dv2_o_delivered_recorded_cod",
  "dv2_o_money_handed",
  "dv2_o_rating_reminder",
]);

/** هل إشعار التوصيل هذا يطلب إجراءً من المالك؟ (المجموعة المغلقة الموثقة). */
export function isDeliveryOwnerActionType(type: string): boolean {
  return DELIVERY_OWNER_ACTION_TYPES.has(type);
}

/** عدّادات الجرس الموحّدة — غير المقروء الكلي و«يتطلب إجراءك» منفصلين. */
export function ownerBellCounts(
  market: OwnerMarketCounts,
  delivery: readonly OwnerDeliveryCountNotification[],
): { unreadCount: number; needsActionCount: number } {
  let deliveryUnread = 0;
  let deliveryNeedsAction = 0;
  for (const item of delivery) {
    const unread = item.readAt === null;
    if (unread) deliveryUnread += 1;
    if (unread && isDeliveryOwnerActionType(item.type)) deliveryNeedsAction += 1;
  }
  return {
    unreadCount: market.unreadCount + deliveryUnread,
    needsActionCount: market.needsAction + deliveryNeedsAction,
  };
}
