/**
 * اختبار مشتقات عرض تنبيهات السوق النقية (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2): نصوص الجزء 9 الحرفية بحسب
 * (النوع، المعاملات) — المتغيرات {العنوان} و{الرقم} والقرارات تحسم
 * النص — والتجميع «اليوم/أمس/سابقاً» بحسب بداية اليوم المحلي.
 */

import { describe, expect, it } from "vitest";
import {
  groupLabelKeyOf,
  groupMarketNotifications,
  marketNotificationTarget,
  renderMarketNotification,
} from "./marketNotificationsView";
import type { MarketNotificationDto } from "./marketNotifications";

const NOW = new Date("2026-12-18T15:00:00").getTime();

function notif(overrides: Partial<MarketNotificationDto>): MarketNotificationDto {
  return {
    id: 1,
    kind: "attention_promotion",
    params: null,
    listingId: null,
    readAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

describe("الموجة 6 — الخطوة 2: مشتقات عرض تنبيهات السوق", () => {
  it("نصوص 9.1 الحرفية للمورد — متغيراتها وقراراتها", () => {
    expect(
      renderMarketNotification("moderation_decision", { decision: "published", title: "كراتين شحن" }),
    ).toBe("نُشر إعلانك كراتين شحن في السوق.");
    expect(
      renderMarketNotification("moderation_decision", { decision: "needs_edit", title: "ألواح فوم" }),
    ).toBe("إعلانك ألواح فوم يحتاج تعديلاً قبل النشر.");
    expect(
      renderMarketNotification("moderation_decision", { decision: "rejected", title: "أكياس ورقية" }),
    ).toBe("لم يُقبل إعلانك أكياس ورقية. اطّلع على السبب.");
    expect(
      renderMarketNotification("moderation_decision", { decision: "suspended", title: "شرائح خشب" }),
    ).toBe("أوقفت الإدارة إعلانك شرائح خشب. اطّلع على السبب.");
    expect(renderMarketNotification("vendor_file_decision", { decision: "verified" })).toBe(
      'وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.',
    );
    expect(renderMarketNotification("vendor_file_decision", { decision: "rejected" })).toBe(
      "لم يُقبل التوثيق. اطّلع على السبب.",
    );
    expect(renderMarketNotification("attention_promotion", null)).toBe("إعلاناتك الجديدة ستُنشر فوراً.");
    expect(
      renderMarketNotification("listing_freshness_reminder", { stage: "day25", title: "أكياس نايبون" }),
    ).toBe("أكّد توفر أكياس نايبون ليبقى ظاهراً.");
    expect(
      renderMarketNotification("listing_freshness_reminder", { stage: "day55", title: "أكياس نايبون" }),
    ).toBe("سيُخفى أكياس نايبون بعد 5 أيام إن لم تؤكد توفره.");
    expect(renderMarketNotification("listing_expired", { title: "أكياس نايبون" })).toBe(
      "أُخفي أكياس نايبون لعدم تأكيد التوفر. أعد نشره بضغطة.",
    );
  });

  it("نصا 9.2 للمبلّغ — {الرقم} والقرار", () => {
    expect(
      renderMarketNotification("market_report_result", { listingNo: 20931, outcome: "action_taken" }),
    ).toBe("راجعنا بلاغك عن الإعلان 20931، واتخذنا إجراءً.");
    expect(
      renderMarketNotification("market_report_result", { listingNo: 20931, outcome: "no_violation" }),
    ).toBe("راجعنا بلاغك عن الإعلان 20931، ولم نجد مخالفة.");
  });

  it("التجميع «اليوم/أمس/سابقاً» بحسب بداية اليوم المحلي", () => {
    const today = notif({ id: 3, createdAt: NOW - 3 * 60 * 1000 });
    const yesterday = notif({ id: 2, createdAt: NOW - 26 * 60 * 60 * 1000 });
    const earlier = notif({ id: 1, createdAt: NOW - 5 * 24 * 60 * 60 * 1000 });
    const groups = groupMarketNotifications([earlier, today, yesterday], NOW);
    expect(groups.today.map(row => row.id)).toEqual([3]);
    expect(groups.yesterday.map(row => row.id)).toEqual([2]);
    expect(groups.earlier.map(row => row.id)).toEqual([1]);
    /* الفارغ: المجموعات الثلاث فارغة. */
    expect(groupMarketNotifications([], NOW)).toEqual({ today: [], yesterday: [], earlier: [] });
  });

  it("الموجة 6 — الخطوة 3 جزء 1: وجهة الصف (عمود «يفتح» في 9.1/9.2)", () => {
    /* الجدول 9.1: النشر → M-09، والتعديل/الرفض → «تحتاج إجراء»، والإيقاف
     * → «موقوفة»، والانعطاف اليوم 25 → «منشورة»، و55 → «تحتاج إجراء». */
    expect(marketNotificationTarget("moderation_decision", { decision: "published" }, "lst_1")).toBe(
      "/market/listing/lst_1",
    );
    expect(marketNotificationTarget("moderation_decision", { decision: "needs_edit" }, "lst_1")).toBe(
      "/market/vendor?tab=action",
    );
    expect(marketNotificationTarget("moderation_decision", { decision: "rejected" }, "lst_1")).toBe(
      "/market/vendor?tab=action",
    );
    expect(marketNotificationTarget("moderation_decision", { decision: "suspended" }, "lst_1")).toBe(
      "/market/vendor?tab=paused",
    );
    expect(marketNotificationTarget("listing_freshness_reminder", { stage: "day25" }, "lst_1")).toBe(
      "/market/vendor?tab=published",
    );
    expect(marketNotificationTarget("listing_freshness_reminder", { stage: "day55" }, "lst_1")).toBe(
      "/market/vendor?tab=action",
    );
    expect(marketNotificationTarget("listing_expired", { title: "أكياس" }, "lst_1")).toBe(
      "/market/vendor?tab=action",
    );
    /* التوثيق: القبول → S-01، والرفض → S-04 فوقها (?verify=1)؛ والترقية → S-01. */
    expect(marketNotificationTarget("vendor_file_decision", { decision: "verified" }, null)).toBe(
      "/market/vendor",
    );
    expect(marketNotificationTarget("vendor_file_decision", { decision: "rejected" }, null)).toBe(
      "/market/vendor?verify=1",
    );
    expect(marketNotificationTarget("attention_promotion", null, null)).toBe("/market/vendor");
    /* الجدول 9.2: قرار البلاغ → إعلان البلاغ (M-09)، وبلا معرف إعلان لا وجهة. */
    expect(marketNotificationTarget("market_report_result", { outcome: "action_taken" }, "lst_9")).toBe(
      "/market/listing/lst_9",
    );
    expect(marketNotificationTarget("market_report_result", { outcome: "no_violation" }, null)).toBe(null);
    /* النشر بلا معرف إعلان: لا وجهة (الصف يُعلَّم فقط). */
    expect(marketNotificationTarget("moderation_decision", { decision: "published" }, null)).toBe(null);
  });

  it("الموجة 6 — الخطوة 3 جزء 1: مفتاح عنوان المجموعة (اليوم/أمس/سابقاً)", () => {
    expect(groupLabelKeyOf("today")).toBe("mk.nc.today");
    expect(groupLabelKeyOf("yesterday")).toBe("mk.nc.yesterday");
    expect(groupLabelKeyOf("earlier")).toBe("mk.nc.earlier");
  });
});
