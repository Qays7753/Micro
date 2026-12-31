/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ8 — رسائل واتساب): قرار المالك
 * يلغي استثناء «لهجة الكلام» لرسائل واتساب — النصوص المعتمدة بالفصحى
 * حرفياً من docs/system/orders/app-texts-market-delivery-2026-12-31.md.
 * كل قالب يُختبر بنصه الكامل بعد تعبئة القيم، وبلا كلمة عامية قديمة.
 */
import { describe, expect, it } from "vitest";
import { DL_STRINGS_AR } from "./strings";
import type { DeliveryStringKey } from "./strings/keys";

function fill(key: DeliveryStringKey, values: Record<string, string>): string {
  return DL_STRINGS_AR[key].replace(/\{[^}]+\}/g, match => {
    const name = match.slice(1, -1);
    if (!(name in values)) throw new Error(`missing ${name} for ${key}`);
    return values[name];
  });
}

const names = {
  اسم_السائق: "أحمد الخطيب",
  اسم_صاحب_المشروع: "قيس",
  اسم_المشروع: "مطبخ أم ليث",
  رقم_الحجز: "20931",
  منطقة_الجلب: "ماركا",
  منطقة_التسليم: "وسط البلد",
  تاريخ_التوصيل: "29/11/2026",
  رابط_الطلب: "/delivery/bookings/20931",
  رابط_الملف: "/delivery/drivers/1042",
  رقم_السائق: "1042",
  المجموع: "26.000",
  أرقام_الحجوزات: "20931، 20944",
  اسم_المستلم: "سامر",
  يوم_الوصول_بالكلام: "السبت",
  فترة_الوصول_بالكلام: "بين 10:00 و13:00",
};

describe("إ8 — رسائل واتساب المعتمدة بالنص الكامل بعد تعبئة القيم", () => {
  it("whatsapp.no_reply_reminder", () => {
    expect(fill("whatsapp.no_reply_reminder", names)).toBe(
      "مرحباً أحمد الخطيب، معك قيس من مطبخ أم ليث. أرسلت إليك طلب توصيل على Micro رقم 20931، من ماركا إلى وسط البلد يوم 29/11/2026. يمكنك الرد عليه من التطبيق: /delivery/bookings/20931",
    );
  });

  it("whatsapp.share_profile", () => {
    expect(fill("whatsapp.share_profile", names)).toBe(
      "هذا ملفي كسائق على Micro. يمكنك الاطلاع على أسعاري وخطوطي والحجز من هنا: /delivery/drivers/1042",
    );
  });

  it("whatsapp.owner_to_driver_booking وwhatsapp.driver_to_owner_booking", () => {
    expect(fill("whatsapp.owner_to_driver_booking", names)).toBe(
      "مرحباً أحمد الخطيب، معك قيس من مطبخ أم ليث. بخصوص طلب التوصيل رقم 20931 على Micro، من ماركا إلى وسط البلد يوم 29/11/2026.",
    );
    expect(fill("whatsapp.driver_to_owner_booking", names)).toBe(
      "مرحباً قيس، معك أحمد الخطيب، السائق رقم 1042 على Micro. بخصوص طلب التوصيل رقم 20931 من مطبخ أم ليث، من ماركا إلى وسط البلد يوم 29/11/2026.",
    );
  });

  it("رسائل المبالغ: wa.money_owner وwhatsapp.owner_to_driver_money وwhatsapp.driver_to_owner_money (مع نهاية السطر حيث وُجدت)", () => {
    const ownerMoney =
      "مرحباً أحمد الخطيب، معك قيس من مطبخ أم ليث. بخصوص المبالغ التي لديك من توصيلاتنا على Micro: 26.000 دينار، من الطلبات رقم 20931، 20944.";
    expect(fill("wa.money_owner", names)).toBe(`${ownerMoney}\n`);
    expect(fill("whatsapp.owner_to_driver_money", names)).toBe(ownerMoney);
    expect(fill("whatsapp.driver_to_owner_money", names)).toBe(
      "مرحباً قيس، معك أحمد الخطيب، السائق رقم 1042 على Micro. لديّ لك 26.000 دينار من الطلبات رقم 20931، 20944. متى يناسبك أن أسلّمك المبلغ؟",
    );
  });

  it("رسالة المستلم: wa.recipient وwhatsapp.driver_to_recipient (مع نهاية السطر حيث وُجدت)", () => {
    const recipient =
      "مرحباً سامر، معك أحمد الخطيب، سائق التوصيل لطلبك من مطبخ أم ليث. التوصيل السبت بين 10:00 و13:00. هل يمكنك إرسال موقعك هنا؟";
    expect(fill("wa.recipient", names)).toBe(`${recipient}\n`);
    expect(fill("whatsapp.driver_to_recipient", names)).toBe(recipient);
  });

  it("بلا كلمة عامية قديمة في أي قالب واتساب", () => {
    for (const key of Object.keys(DL_STRINGS_AR).filter(
      k => k.startsWith("whatsapp.") || k.startsWith("wa."),
    )) {
      expect(DL_STRINGS_AR[key as DeliveryStringKey]).not.toMatch(
        /هاد |بتقدر|بعتلك|هون|إلك|إمتى|ياهم|حابب|شفت |بدي /,
      );
    }
  });
});
