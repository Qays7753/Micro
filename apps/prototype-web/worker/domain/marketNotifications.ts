/**
 * مركز تنبيهات السوق (سوق Micro — الموجة 6، أمر docs/market/orders/wave-6.md
 * الخطوتان 0 و1؛ المواصفة الجزء 9 والكونسبت §19): قراءة تنبيهات السوق
 * للمستخدم (الأحدث أولاً) مع العدد غير المقروء، وتعليمها مقروءة (الكل أو
 * معرّفات محددة — idempotent)، وعدد «تحتاج إجراء» لشارة «إعلاناتي»
 * (§19.1 — مستقل عن قراءة التنبيه: تعليم التنبيهات مقروءة لا يمسه).
 * المصدر mk_notification وحده. مدخل نقي بلا HTTP — الاستدعاء في
 * api/marketNotificationsV2.ts والاختبارات؛ النوع من المجموعة المغلقة
 * (worker/audit.ts عبر marketNotification.ts — مصدر واحد).
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import type { MarketNotificationKind } from "./marketNotification.ts";

export type { MarketNotificationKind };

export interface MarketNotificationRow {
  id: number;
  kind: MarketNotificationKind;
  /** متغيرات نص العرض (الجزء 9: {العنوان} و{الرقم} والقرار…). */
  params: Record<string, unknown> | null;
  listingId: string | null;
  readAt: number | null;
  createdAt: number;
}

export interface MarketNotificationsView {
  items: MarketNotificationRow[];
  /** شارة الجرس — عدد غير المقروء. */
  unreadCount: number;
  /** شارة «إعلاناتي» (M-01 §19.1) — عدد إعلانات المورد «تحتاج إجراء». */
  needsAction: number;
  /** سوق-77: مؤشر الصفحة التالية — null في آخر الصفحات. العدّان فوق الكل. */
  nextCursor: string | null;
}

/** وجهة فتح الصف بحسب جدول 9.1/9.2 — دالة نقية (تُختبَر مباشرة). */
export function notificationTargetPath(
  kind: MarketNotificationKind,
  params: Record<string, unknown> | null,
  listingId: string | null,
): string {
  switch (kind) {
    case "moderation_decision": {
      const decision = typeof params?.decision === "string" ? params.decision : "";
      if (decision === "published") {
        return listingId === null ? "/market" : `/market/listing/${listingId}`;
      }
      if (decision === "suspended") return "/market/vendor?tab=paused";
      /* سوق-16 (أمر market-part1): قرار على نسخة فوق منشور (base=published
       * يكتبه القرار الإداري) — وجهة المورد «منشورة» عند إعلانه، لا تبويب
       * «تحتاج إجراء» الفارغ (الإعلان ما زال منشوراً). */
      if (params?.base === "published") {
        return listingId === null
          ? "/market/vendor?tab=published"
          : `/market/vendor?tab=published&listing=${listingId}`;
      }
      return "/market/vendor?tab=action";
    }
    case "listing_freshness_reminder": {
      const stage = typeof params?.stage === "string" ? params.stage : "";
      return stage === "day25" ? "/market/vendor?tab=published" : "/market/vendor?tab=action";
    }
    case "listing_expired":
      return "/market/vendor?tab=action";
    case "vendor_file_decision": {
      /* سوق-76 (أمر phase4-final): الخادم مثل العميل والدفع — القبول يفتح
       * الورقة، وغيره يفتحها مع طلب التوثيق من جديد. */
      const decision = typeof params?.decision === "string" ? params.decision : "";
      return decision === "verified" ? "/market/vendor" : "/market/vendor?verify=1";
    }
    case "attention_promotion":
      /* S-04 ورقة تُفتح من S-01 — الوجهة الصفحة نفسها. */
      return "/market/vendor";
    case "market_report_result":
      return listingId === null ? "/market" : `/market/listing/${listingId}`;
  }
}

/** قائمة تنبيهات السوق للمستخدم مع العددين (الأحدث أولاً). */
/* سوق-77 (أمر phase4-final): التنبيهات مقسمة 30 في المرة بمؤشر
 * (created_at, id) تنازلياً — الجولة الواحدة تقرأ 31 وتعيد 30 ومؤشر
 * التالية، فالطوابع المتطابقة لا تُكرر صفحةً ولا تسقط صفحة. */
export const MARKET_NOTIFICATIONS_PAGE_SIZE = 30;

export interface MarketNotificationCursorPoint {
  createdAt: number;
  id: number;
}

export function encodeMarketNotificationCursor(point: MarketNotificationCursorPoint): string {
  return `${point.createdAt}:${point.id}`;
}

/** المؤشر الخام «createdAt:id» — null يعني بداية القائمة، والفاسد 400
 * صريحة (لا مؤشر صامت يعرض صفحة كاملة من البداية). */
export function parseMarketNotificationCursor(raw: string | null): MarketNotificationCursorPoint | null {
  if (raw === null || raw === "") return null;
  const match = /^(\d+):(\d+)$/.exec(raw);
  if (match === null) {
    throw new HttpError(400, "bad_request", { field: "cursor", code: "invalid" });
  }
  return { createdAt: Number(match[1]), id: Number(match[2]) };
}

export async function readMarketNotifications(
  db: Db,
  identityId: string,
  now: number,
  cursor: MarketNotificationCursorPoint | null = null,
): Promise<MarketNotificationsView> {
  /* سوق-77: 31 صفحةً — الصفحة 30 وواحد يكشف وجود التالية. المؤشر شرط
   * مقارنة صفية (created_at, id) < (المؤشر) فالطوابع المتطابقة تُرتّب
   * بالمعرّف ولا تُكرر ولا تسقط. */
  const [rows, unreadRow, needsRow] = await Promise.all([
    (cursor === null
      ? db
          .prepare(
            "SELECT id, kind, params, listing_id, read_at, created_at FROM mk_notification " +
              "WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
          )
          .bind(identityId, MARKET_NOTIFICATIONS_PAGE_SIZE + 1)
      : db
          .prepare(
            "SELECT id, kind, params, listing_id, read_at, created_at FROM mk_notification " +
              "WHERE identity_id = ? AND (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT ?",
          )
          .bind(identityId, cursor.createdAt, cursor.id, MARKET_NOTIFICATIONS_PAGE_SIZE + 1)
    ).all<{
      id: number;
      kind: string;
      params: string | null;
      listing_id: string | null;
      read_at: number | null;
      created_at: number;
    }>(),
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_notification WHERE identity_id = ? AND read_at IS NULL")
      .bind(identityId)
      .first<{ n: number }>(),
    needsActionCount(db, identityId),
  ]);
  const items: MarketNotificationRow[] = rows.results.map(row => {
    let params: Record<string, unknown> | null = null;
    try {
      params = row.params === null ? null : (JSON.parse(row.params) as Record<string, unknown>);
    } catch {
      params = null;
    }
    return {
      id: Number(row.id),
      kind: row.kind as MarketNotificationKind,
      params,
      listingId: row.listing_id === null ? null : String(row.listing_id),
      readAt: row.read_at === null ? null : Number(row.read_at),
      createdAt: Number(row.created_at),
    };
  });
  const page = items.slice(0, MARKET_NOTIFICATIONS_PAGE_SIZE);
  const nextCursor =
    items.length > MARKET_NOTIFICATIONS_PAGE_SIZE
      ? encodeMarketNotificationCursor({
          createdAt: page[page.length - 1].createdAt,
          id: page[page.length - 1].id,
        })
      : null;
  return {
    items: page,
    unreadCount: Number(unreadRow?.n ?? 0),
    needsAction: needsRow,
    nextCursor,
  };
}

/** شارة «إعلاناتي»: عدد إعلانات مورد الحساب «تحتاج إجراء» — بلا مورد = 0
 * (استعلام عدّ واحد — الجمع نفسه الذي يعيده tab=action في قائمة S-01). */
export async function needsActionCount(db: Db, identityId: string): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id " +
        "WHERE v.identity_id = ? AND l.status IN ('needs_edit', 'rejected', 'needs_confirm', 'hidden')",
    )
    .bind(identityId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/** تعليم التنبيهات مقروءة — الكل (ids === null) أو المعرّفات المحددة
 * حصراً؛ idempotent (المقروء لا يُعاد) ويعيد عدد ما علّم فعلاً. */
export async function markMarketNotificationsRead(
  db: Db,
  identityId: string,
  ids: number[] | null,
  now: number,
): Promise<{ marked: number }> {
  if (ids === null) {
    const result = await db
      .prepare("UPDATE mk_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL")
      .bind(now, identityId)
      .run();
    return { marked: result.meta.changes };
  }
  if (ids.length === 0) return { marked: 0 };
  const result = await db
    .prepare(
      "UPDATE mk_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL AND id = ANY(?::int[])",
    )
    .bind(now, identityId, ids.map(String))
    .run();
  return { marked: result.meta.changes };
}
