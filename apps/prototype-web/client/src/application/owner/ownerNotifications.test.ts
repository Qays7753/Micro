import { describe, expect, it } from "vitest";
import {
  DELIVERY_OWNER_ACTION_TYPES,
  isDeliveryOwnerActionType,
  ownerBellCounts,
} from "./ownerNotifications";

/** 6.3 (SYS-42/45): عدّادات الجرس الموحّد — غير المقروء و«يتطلب إجراءك» منفصلين. */
describe("ownerNotifications — عدّادات جرس المالك", () => {
  it("غير المقروء الكلي = السوق + التوصيل، و«يتطلب إجراءك» = سوق الخادم + أنواع إجراء التوصيل غير المقروءة", () => {
    const counts = ownerBellCounts({ unreadCount: 3, needsAction: 1 }, [
      { type: "dv2_o_driver_confirmed", readAt: null }, // غير مقروء، لا إجراء
      { type: "dv2_o_proposal_received", readAt: null }, // غير مقروء + إجراء
      { type: "dv2_o_money_handed", readAt: null }, // غير مقروء + إجراء
      { type: "dv2_o_delivered_recorded", readAt: 1234 }, // مقروء — لا يُعدّ إجراءً
      { type: "dv2_o_admin_decision", readAt: null }, // غير مقروء، لا إجراء
    ]);
    expect(counts).toEqual({ unreadCount: 3 + 4, needsActionCount: 1 + 2 });
  });

  it("المقروء من أنواع الإجراء لا يشعل «يتطلب إجراءك» — الزيارة تعلّمه فينحصر بالمعروض", () => {
    const counts = ownerBellCounts({ unreadCount: 0, needsAction: 0 }, [
      { type: "dv2_o_delivered_recorded_cod", readAt: 99 },
    ]);
    expect(counts).toEqual({ unreadCount: 0, needsActionCount: 0 });
  });

  it("المجموعة المغلقة: أنواع الإجراء الستة فقط — التذكيرات الاستشارية خارجها عمداً", () => {
    expect([...DELIVERY_OWNER_ACTION_TYPES].sort()).toEqual([
      "dv2_o_delivered_recorded",
      "dv2_o_delivered_recorded_cod",
      "dv2_o_driver_offered_other_price",
      "dv2_o_money_handed",
      "dv2_o_proposal_received",
      "dv2_o_rating_reminder",
    ]);
    /* نصوص §12.2 لهذه الأنواع نصيحة اتصال/تنبيه بلا إدخال ينتظره النظام — خارج المجموعة. */
    for (const advisory of [
      "dv2_o_no_reply_reminder",
      "dv2_o_auto_close_reminder",
      "dv2_o_delivery_failed_recorded",
    ]) {
      expect(isDeliveryOwnerActionType(advisory)).toBe(false);
    }
  });

  it("صفر السوق مع قائمة توصيل فارغة ⇒ صفران صادقان", () => {
    expect(ownerBellCounts({ unreadCount: 0, needsAction: 0 }, [])).toEqual({
      unreadCount: 0,
      needsActionCount: 0,
    });
  });
});
