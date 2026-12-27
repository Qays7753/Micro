/**
 * جسر دفع تنبيهات السوق الإدارية (أمر ما قبل الإطلاق — امتداد SYS-02 من
 * 5.2د إلى مواقع mk_notification الأربعة المؤجلة: نتائج البلاغ، قرار
 * التوثيق، ترقية الثقة، قرار الإدارة/الإشراف): الدومين يستدعي onNotified
 * عند كل إدراج فعلي فقط (السمة نفسها في جسر الحداثة freshness.ts)،
 * وطبقة API تمرّر الجسر من هنا — أولًا يُسجَّل الإشعار ثم تُجرَّى محاولة
 * الإرسال، وفشل الإرسال لا يفشل العملية أبدًا (أفضل-جهد).
 *
 * الحمولة من نصوص الكتالوج الحالي حرفيًا (market/strings/wave6Ar.ts —
 * مفاتيح mk.notif.*) ووجهات الصف من marketNotificationTarget نفسها
 * (client/src/application/market/marketNotificationsView.ts): النص الذي
 * يصل الدفع هو النص نفسه الذي يعرضه مركز التنبيهات عند فتحه — لا نص
 * مخترع ولا وجهة ثانية. لا بيانات مستلم ولا مبالغ في الحمولة (أمر 5.2).
 *
 * مدخل نقي بلا HTTP — الاستدعاء من مسارات الإدارة (routes V2) والاختبارات.
 */

import type { Db } from "../../db/db.ts";
import type { MarketNotificationKind } from "../../domain/marketNotification.ts";
import { attemptWebPush, type PushPayload } from "../../webPush.ts";

/** تنبيه سوق أُدرج فعلًا — هوية المستلم والنوع والمعاملات كما أُدرجت
 * (تُفصَّل الحمولة منها بترتيب renderMarketNotification القيمي نفسه). */
export interface MarketPushNotice {
  identityId: string;
  kind: MarketNotificationKind;
  params: Record<string, unknown>;
  listingId: string | null;
}

/** مسار إعلان — marketNotificationTarget حرفيًا (/market/listing/:id). */
function listingPath(listingId: string | null): string | null {
  return listingId === null ? null : `/market/listing/${encodeURIComponent(listingId)}`;
}

/** حمولة دفع تنبيه إداري — نص الكتالوج الحرفي بمعاملاته ووجهة الصف نفسها. */
export function marketPushPayloadOf(notice: MarketPushNotice): PushPayload {
  const vars = notice.params ?? {};
  const title = typeof vars.title === "string" ? vars.title : "";
  const listingNo = typeof vars.listingNo === "number" ? vars.listingNo : 0;
  switch (notice.kind) {
    case "moderation_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      /* mk.notif.moderation_published/needs_edit/rejected/suspended */
      const body =
        decision === "published"
          ? `نُشر إعلانك ${title} في السوق.`
          : decision === "needs_edit"
            ? `إعلانك ${title} يحتاج تعديلاً قبل النشر.`
            : decision === "suspended"
              ? `أوقفت الإدارة إعلانك ${title}. اطّلع على السبب.`
              : `لم يُقبل إعلانك ${title}. اطّلع على السبب.`;
      const target =
        decision === "published"
          ? listingPath(notice.listingId)
          : decision === "suspended"
            ? "/market/vendor?tab=paused"
            : /* سوق-16 (أمر market-part1): قرار على نسخة فوق منشور — وجهة
               * الدفع «منشورة» عند الإعلان كوجهة المركز نفسها. */
              vars.base === "published"
              ? notice.listingId === null
                ? "/market/vendor?tab=published"
                : `/market/vendor?tab=published&listing=${encodeURIComponent(notice.listingId)}`
              : "/market/vendor?tab=action";
      return { title: "سوق Micro", body, url: target ?? "/market", tag: "micro-market" };
    }
    case "vendor_file_decision": {
      const decision = typeof vars.decision === "string" ? vars.decision : "";
      /* mk.notif.file_verified/file_rejected */
      return {
        title: "سوق Micro",
        body:
          decision === "verified"
            ? 'وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.'
            : "لم يُقبل التوثيق. اطّلع على السبب.",
        url: decision === "verified" ? "/market/vendor" : "/market/vendor?verify=1",
        tag: "micro-market",
      };
    }
    case "attention_promotion":
      /* mk.notif.promotion */
      return {
        title: "سوق Micro",
        body: "إعلاناتك الجديدة ستُنشر فوراً.",
        url: "/market/vendor",
        tag: "micro-market",
      };
    case "market_report_result": {
      const outcome = typeof vars.outcome === "string" ? vars.outcome : "";
      /* mk.notif.report_action/report_no_violation */
      return {
        title: "سوق Micro",
        body:
          outcome === "action_taken"
            ? `راجعنا بلاغك عن الإعلان ${listingNo}، واتخذنا إجراءً.`
            : `راجعنا بلاغك عن الإعلان ${listingNo}، ولم نجد مخالفة.`,
        url: listingPath(notice.listingId) ?? "/market",
        tag: "micro-market",
      };
    }
    /* أنواع الحداثة يخدمها جسر 5.2د في freshness.ts — ليست من هنا. */
    case "listing_freshness_reminder":
    case "listing_expired":
      return {
        title: "سوق Micro",
        body: "لديك تنبيه جديد في السوق.",
        url: "/market/vendor",
        tag: "micro-market",
      };
  }
}

/** جسر الدفع بعد الإدراج الفعلي — أفضل-جهد بلا انتظار: تُسجَّل المحاولة
 * في القيمة المرجعة عند الاستدعاء من مسار ينتظرها، وهنا يُطلقها مسار
 * الإدارة نار-ونسَى (فشلها لا يفشل القرار الإداري أبدًا — SYS-02). */
export function pushMarketNoticeAfterInsert(
  db: Db,
  env: {
    PUSH_VAPID_PUBLIC_KEY?: string;
    PUSH_VAPID_PRIVATE_KEY?: string;
    PUSH_VAPID_SUBJECT?: string;
  },
  notice: MarketPushNotice,
): void {
  /* د5 (أمر 27/12/2026): إشعار سوق — يخضع لتفضيل النوع عند الإرسال. */
  attemptWebPush(db, env, notice.identityId, marketPushPayloadOf(notice), {}, "market").catch(
    () => undefined,
  );
}
