/**
 * مشتقات عرض تنبيهات السوق النقية (سوق Micro — الموجة 6، أمر
 * docs/market/orders/wave-6.md الخطوة 2؛ الجزء 9 والشكل المعتمد G-03
 * «كما هو»): تجميع «اليوم/أمس/سابقاً» (بالتاريخ المحلي بحسب «الآن»)،
 * ونص الصف من الكتالوج حصراً (9.1 للمورد و9.2 للمبلّغ — الحرفي بمتغيراته
 * {العنوان} و{الرقم} والقرارات)، والسطر الثاني «السوق · منذ 5 دقائق»
 * (النطاق + الوقت النسبي). نقية بلا شبكة — تُختبَر مباشرة.
 */

import { t, tf, type MkStringKey } from "./strings";
import type { MarketNotificationDto, MarketNotificationKindDto } from "./marketNotifications";

const DAY_MS = 24 * 60 * 60 * 1000;

/** مجموعات التجميع الثلاث (G-03). */
export interface MarketNotificationGroups {
  today: MarketNotificationDto[];
  yesterday: MarketNotificationDto[];
  earlier: MarketNotificationDto[];
}

/** التجميع «اليوم/أمس/سابقاً» بحسب بداية اليوم المحلي عند «الآن». */
export function groupMarketNotifications(
  items: MarketNotificationDto[],
  now: number,
): MarketNotificationGroups {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStart = startOfToday.getTime();
  const yesterdayStart = todayStart - DAY_MS;
  const today: MarketNotificationDto[] = [];
  const yesterday: MarketNotificationDto[] = [];
  const earlier: MarketNotificationDto[] = [];
  for (const row of items) {
    if (row.createdAt >= todayStart) today.push(row);
    else if (row.createdAt >= yesterdayStart) yesterday.push(row);
    else earlier.push(row);
  }
  return { today, yesterday, earlier };
}

/** نص التنبيه الحرفي من الجزء 9 بحسب نوعه ومعاملاته — من الكتالوج
 * حصراً؛ النوع بمعامل ناقص يسقط إلى نص الحد الأدنى الصادق (لا نص
 * مخترع) — الترتيب القيمي نفسه يستعمله العرض المباشر في الموجة 5
 * (عرض المورد)، والقرارات تحسم النص. */
export function renderMarketNotification(
  kind: MarketNotificationKindDto,
  params: Record<string, unknown> | null,
): string {
  const vars = params ?? {};
  const title = typeof vars.title === "string" ? vars.title : "";
  const listingNo = typeof vars.listingNo === "number" ? vars.listingNo : 0;
  switch (kind) {
    case "moderation_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      if (decision === "published") return tf("mk.notif.moderation_published", { العنوان: title });
      if (decision === "needs_edit") return tf("mk.notif.moderation_needs_edit", { العنوان: title });
      if (decision === "suspended") return tf("mk.notif.moderation_suspended", { العنوان: title });
      return tf("mk.notif.moderation_rejected", { العنوان: title });
    }
    case "vendor_file_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      return decision === "verified" ? t("mk.notif.file_verified") : t("mk.notif.file_rejected");
    }
    case "attention_promotion":
      return t("mk.notif.promotion");
    case "listing_freshness_reminder": {
      const stage = typeof vars.stage === "string" ? vars.stage : "";
      return stage === "day25"
        ? tf("mk.notif.fresh_day25", { العنوان: title })
        : tf("mk.notif.fresh_day55", { العنوان: title });
    }
    case "listing_expired":
      return tf("mk.notif.expired", { العنوان: title });
    case "market_report_result": {
      const outcome = typeof vars.outcome === "string" ? vars.outcome : "";
      return outcome === "action_taken"
        ? tf("mk.notif.report_action", { الرقم: listingNo })
        : tf("mk.notif.report_no_violation", { الرقم: listingNo });
    }
  }
}

/** عنوان المجموعة بحسب مفتاحها (اليوم/أمس/سابقاً). */
export function groupLabelKeyOf(group: keyof MarketNotificationGroups): MkStringKey {
  return group === "today" ? "mk.nc.today" : group === "yesterday" ? "mk.nc.yesterday" : "mk.nc.earlier";
}

/** وجهة الصف (G-03) — عمود «يفتح» في جدولي الجزء 9 حرفياً: مسار جاهز
 * للتنقل، أو null إن لا وجهة (بلاغ بلا إعلان). نقية: القرار من
 * (النوع، المعاملات، معرف الإعلان) وحده — قرارات التوثيق المرفوض تفتح
 * S-04 فوق S-01 بمعامل ?verify=1 (مستهلك الموجة 6 في MarketMyListings)،
 * ومسارات إعلاناتي بتبويبها القانوني من معجم ?tab= نفسه. */
export function marketNotificationTarget(
  kind: MarketNotificationKindDto,
  params: Record<string, unknown> | null,
  listingId: string | null,
): string | null {
  const vars = params ?? {};
  switch (kind) {
    case "moderation_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      if (decision === "published") return listingPath(listingId);
      if (decision === "suspended") return "/market/vendor?tab=paused";
      /* سوق-16 (أمر market-part1): قرار على نسخة فوق منشور — «منشورة» عند
       * الإعلان (كوجهة الخادم والدفع نفسها). */
      if (vars.base === "published") {
        return listingId === null
          ? "/market/vendor?tab=published"
          : `/market/vendor?tab=published&listing=${encodeURIComponent(listingId)}`;
      }
      return "/market/vendor?tab=action";
    }
    case "listing_freshness_reminder": {
      const stage = typeof vars.stage === "string" ? vars.stage : "";
      return stage === "day25" ? "/market/vendor?tab=published" : "/market/vendor?tab=action";
    }
    case "listing_expired":
      return "/market/vendor?tab=action";
    case "vendor_file_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      return decision === "verified" ? "/market/vendor" : "/market/vendor?verify=1";
    }
    case "attention_promotion":
      return "/market/vendor";
    case "market_report_result":
      return listingPath(listingId);
  }
}

function listingPath(listingId: string | null): string | null {
  return listingId === null ? null : `/market/listing/${encodeURIComponent(listingId)}`;
}
