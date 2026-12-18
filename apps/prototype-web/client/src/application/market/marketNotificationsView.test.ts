/**
 * اختبار مشتقات عرض تنبيهات السوق النقية (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2): نصوص الجزء 9 الحرفية بحسب
 * (النوع، المعاملات) — المتغيرات {العنوان} و{الرقم} والقرارات تحسم
 * النص — والتجميع «اليوم/أمس/سابقاً» بحسب بداية اليوم المحلي.
 */

import { describe, expect, it } from "vitest";
import { groupMarketNotifications, renderMarketNotification } from "./marketNotificationsView";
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
});
