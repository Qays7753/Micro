/**
 * ش3 — نص عربي لكل إشعار (أمر مركز إشعارات واحد 29/12/2026، بند ش3):
 * اختبار يمر على كل أنواع worker/audit.ts المُرسلة فعلاً (مجموعتا
 * التوصيل والأمان المغلقتان) بثلاث حمولات — كاملة وفارغة وnull —
 * ويفشل إن لم يكن لأحدها نص عربي بلا رمز خام، فلا يُنسى نوع جديد
 * يُرسل بلا نص. ومعه: الأنواع التسعة المربوطة تعرض جُمَل الكتالوج
 * لا الجملة البديلة، والنوع بلا نص أو الحمولة الناقصة (ومنها
 * الإشعارات القديمة) تُظهر الجملتين البديلتين الصادقتين.
 */
import { describe, expect, it } from "vitest";
import {
  ASK_NOTIFICATION_TYPES,
  DELIVERY_V2_NOTIFICATION_TYPES,
  OPS_NOTIFICATION_TYPES,
  SECURITY_NOTIFICATION_TYPES,
} from "../../../../worker/audit.ts";
import { renderDeliveryNotification } from "./notificationTexts";

/** حمولة كاملة تغطي كل متغيرات كل الأنواع المُرسلة فعلاً. */
const FULL_PAYLOAD: Record<string, unknown> = {
  driver: "أحمد الخطيب",
  project: "مشروع النقل",
  bookingNo: 20931,
  reason: "سبب مقبول للرفض",
  reasonKey: "reason_key",
  displayName: "محمد السائق",
  driverNo: 42,
  priceMinor: "12500",
  amountMinor: "21000",
  note: "ملاحظة الإدارة",
  text: "نص التنبيه",
  count: 2,
  pickupAt: 1_800_000_000_000,
  stars: 5,
  التغيير: "السعر",
  from: "عمان",
  to: "الزرقاء",
  recipient: "المستلم",
  device: "Android",
  ifc: "واجهة المشروع",
  time: "10:30",
  dayText: "01/01/2027",
  route: "طريق المطار",
  changeId: "dpc_1",
  driverProfileId: "dp_1",
};

const SENT_TYPES: readonly string[] = [
  ...DELIVERY_V2_NOTIFICATION_TYPES,
  ...SECURITY_NOTIFICATION_TYPES,
  ...OPS_NOTIFICATION_TYPES,
  ...ASK_NOTIFICATION_TYPES,
];

const FALLBACK_DELIVERY = "لديك تحديث من التوصيل. افتحه لترى التفاصيل.";
const FALLBACK_ACCOUNT = "لديك تحديث على حسابك.";

describe("ش3 — نص عربي لكل إشعار: كل نوع مُرسل فعلاً له نص", () => {
  for (const type of SENT_TYPES) {
    it(`له نص عربي بلا رمز خام في الحمولات الثلاث: ${type}`, () => {
      for (const payload of [FULL_PAYLOAD, {}, null]) {
        const rendered = renderDeliveryNotification(type, payload as never);
        expect(rendered).not.toBeNull();
        expect(rendered!.title.length).toBeGreaterThan(0);
        /* لا الرمز الخام نفسه ولا أي رمز إنجليزي/شرطة سفلية خام. */
        expect(rendered!.title).not.toBe(type);
        expect(rendered!.title).not.toMatch(/^[a-zA-Z0-9_]+$/);
      }
    });
  }
});

describe("ش3 — التسع بنود الربط تعرض الكتالوج لا البديل", () => {
  const WIRED_TYPES = [
    "dv2_d_application_accepted",
    "dv2_d_profile_edit_accepted",
    "dv2_d_application_rejected",
    "dv2_d_profile_edit_rejected",
    "dv2_a_driver_application",
    "dv2_a_driver_reapplication",
    "dv2_a_driver_profile_edit",
    "dv2_o_driver_suspended_booking_cancelled",
    "dv2_o_driver_suspended_goods_with_driver",
  ] as const;

  it("بحمولة كاملة تظهر جملة الكتالوج (لا الجملتين البديلتين)", () => {
    for (const type of WIRED_TYPES) {
      const rendered = renderDeliveryNotification(type, FULL_PAYLOAD as never);
      expect(rendered).not.toBeNull();
      expect(rendered!.title).not.toBe(FALLBACK_DELIVERY);
      expect(rendered!.title).not.toBe(FALLBACK_ACCOUNT);
      expect(rendered!.title.length).toBeGreaterThan(0);
    }
  });

  it("مفاتيح الكتالوج التسعة تُركّب متغيراتها من الحمولة — القبول والسبب والاسم والرقم والسائق", () => {
    expect(
      renderDeliveryNotification("dv2_d_application_rejected", { reason: "الوثائق ناقصة" })!.title,
    ).toContain("الوثائق ناقصة");
    expect(
      renderDeliveryNotification("dv2_d_profile_edit_rejected", { reason: "الاسم غير مطابق" })!.title,
    ).toContain("الاسم غير مطابق");
    expect(
      renderDeliveryNotification("dv2_a_driver_application", { displayName: "محمد السائق", driverNo: 42 })!
        .title,
    ).toContain("محمد السائق");
    expect(
      renderDeliveryNotification("dv2_a_driver_application", { displayName: "محمد السائق", driverNo: 42 })!
        .title,
    ).toContain("42");
    expect(
      renderDeliveryNotification("dv2_a_driver_reapplication", { displayName: "محمد السائق" })!.title,
    ).toContain("محمد السائق");
    expect(
      renderDeliveryNotification("dv2_a_driver_profile_edit", { displayName: "محمد السائق" })!.title,
    ).toContain("محمد السائق");
    expect(
      renderDeliveryNotification("dv2_o_driver_suspended_booking_cancelled", { driver: "أحمد الخطيب" })!
        .title,
    ).toContain("أحمد الخطيب");
    expect(
      renderDeliveryNotification("dv2_o_driver_suspended_goods_with_driver", { driver: "أحمد الخطيب" })!
        .title,
    ).toContain("أحمد الخطيب");
  });

  it("النوع بلا نص أو الحمولة الناقصة (ومنها القديمة): الجملة البديلة الصادقة بدل الرمز الخام", () => {
    /* نوع dv2_ جديد يُرسل مستقبلاً بلا قاعدة نص. */
    expect(renderDeliveryNotification("dv2_unknown_future_type", null)!.title).toBe(FALLBACK_DELIVERY);
    /* حمولة ناقصة لنوع معروف — الإشعارات القديمة قبل إضافة الاسم/السائق. */
    expect(renderDeliveryNotification("dv2_a_driver_profile_edit", {})!.title).toBe(FALLBACK_DELIVERY);
    expect(renderDeliveryNotification("dv2_a_driver_profile_edit", { driverNo: 7 })!.title).toBe(
      FALLBACK_DELIVERY,
    );
    expect(renderDeliveryNotification("dv2_o_driver_suspended_goods_with_driver", {})!.title).toBe(
      FALLBACK_DELIVERY,
    );
    /* غير dv2_ (أمان بحمولة ناقصة): جملة الحساب. */
    expect(renderDeliveryNotification("security_new_device_signin", {})!.title).toBe(FALLBACK_ACCOUNT);
  });
});
