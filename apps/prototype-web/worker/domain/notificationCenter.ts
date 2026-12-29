/**
 * مركز الإشعارات الواحد (أمر مركز إشعارات واحد 29/12/2026 — ش1): استعلام
 * واحد يجمع mk_notification وnetwork_notification لهوية الطالب وحدها،
 * بترتيب (created_at, source, id) تنازلياً — 30 في الصفحة بمؤشر من القيم
 * الثلاث (الفاسد 400 صريحة لا صفحة بداية صامتة)، وحد 31 داخل كل جدول قبل
 * الجمع فيكشف وجود التالية بلا تكرار ولا نقص على الطوابع المتطابقة.
 *
 * الصف: source (market أو network) والمعرّف والنوع والحمولة وlistingId و
 * targetPath وreadAt وcreatedAt وneedsAction — حمولة JSON تالفة تصير null
 * ولا تُسقط الصفحة. وجهة صف السوق من notificationTargetPath القائمة في
 * السيرفر، ووجهة صف network من target_path المحفوظ.
 *
 * «يتطلب إجراءك» بالتعريف القائم في ownerNotifications.ts على العميل نفسه
 * (ش1): needsActionCount للسوق (§19.1 — عدّاد إعلانات المورد) زائد إشعارات
 * التوصيل غير المقروءة من مجموعة الإجراء — المجموعة منقولة إلى السيرفر
 * لتبقى في مكان واحد، وقد أُضيف إليها dv2_o_rate_reminder (المُرسَل فعلاً —
 * كان العداد يبحث عن dv2_o_rating_reminder غير المرسل) وأُبقي القديم كما هو.
 *
 * السوق موقوف (isGlobalModuleEnabled): تُترك صفوفه وعدده — المركز يعمل
 * للباقي بـ200. المسارَان القديمان (api/notifications و
 * api/market/v2/notifications) يبقيان كما هما للنسخ القديمة من التطبيق.
 * مدخل نقي بلا HTTP — الاستدعاء في routes.ts والاختبارات.
 */

import type { Db, DbPreparedStatement } from "../db/db.ts";
import { HttpError } from "../http.ts";
import {
  notificationTargetPath,
  needsActionCount,
  type MarketNotificationKind,
} from "./marketNotifications.ts";

/** حجم صفحة المركز — 30 كما في قوائم السوق (سوق-77). */
export const NOTIFICATION_CENTER_PAGE_SIZE = 30;

/** حد كل جدول قبل الجمع (31 = الصفحة + واحدة يكشف وجود التالية). */
const PER_TABLE_LIMIT = NOTIFICATION_CENTER_PAGE_SIZE + 1;

/** مصدر الصف — الجدولان حصراً. */
export type NotificationCenterSource = "market" | "network";

/** صف المركز الموحد — الشكل الواحد للجدولين. */
export interface NotificationCenterRow {
  source: NotificationCenterSource;
  id: number;
  /** نوع السوق (kind) أو نوع network — الاسم واحد في الرد. */
  type: string;
  /** حمولة العرض — التالفة أو الغائبة null ولا تُسقط الصفحة. */
  payload: Record<string, unknown> | null;
  /** إعلان السوق المرتبط إن وُجد (network: دائماً null). */
  listingId: string | null;
  /** وجهة الفتح: السوق من notificationTargetPath، وnetwork من المحفوظ. */
  targetPath: string;
  readAt: number | null;
  createdAt: number;
  /** شارة «يتطلب إجراءك» على الصف نفسه (السوق: قرار «يحتاج تعديلاً»؛
   * network: غير مقروء من مجموعة الإجراء الموثقة أعلاه). */
  needsAction: boolean;
}

/** العدّان الموحّدان — من دالة واحدة للصفحة الأولى ومسار counts. */
export interface NotificationCenterCounts {
  unreadCount: number;
  needsActionCount: number;
}

export interface NotificationCenterPage {
  items: NotificationCenterRow[];
  counts: NotificationCenterCounts;
  nextCursor: string | null;
}

export interface NotificationCenterCursorPoint {
  createdAt: number;
  source: NotificationCenterSource;
  id: number;
}

/** المؤشر «createdAt:source:id» — القيم الثلاث للأمر. */
export function encodeNotificationCenterCursor(point: NotificationCenterCursorPoint): string {
  return `${point.createdAt}:${point.source}:${point.id}`;
}

/** المؤشر الخام — الفاسد 400 صريحة (لا مؤشر صامت يعرض البداية من جديد). */
export function parseNotificationCenterCursor(raw: string | null): NotificationCenterCursorPoint | null {
  if (raw === null || raw === "") return null;
  const match = /^(\d+):(market|network):(\d+)$/.exec(raw);
  if (match === null) {
    throw new HttpError(400, "bad_request", { field: "cursor", code: "invalid" });
  }
  return { createdAt: Number(match[1]), source: match[2] as NotificationCenterSource, id: Number(match[3]) };
}

/**
 * مجموعة إجراء التوصيل الموثقة — منقولة من client ownerNotifications.ts
 * نفسها لتبقى في مكان واحد على الخادم، وقد أُضيف إليها dv2_o_rate_reminder
 * (المُرسَل فعلاً) وأُبقي القديم dv2_o_rating_reminder كما هو (الأمر ش1:
 * «أضف إليها dv2_o_rate_reminder وأبقِ القديم»).
 */
export const DELIVERY_OWNER_ACTION_TYPES: ReadonlySet<string> = new Set([
  "dv2_o_driver_offered_other_price",
  "dv2_o_proposal_received",
  "dv2_o_delivered_recorded",
  "dv2_o_delivered_recorded_cod",
  "dv2_o_money_handed",
  "dv2_o_rating_reminder",
  "dv2_o_rate_reminder",
]);

/** نص القائمة لعدّاد الإجراء — بلا تركيب نصي يدوي (ثابت واضح). */
const DELIVERY_OWNER_ACTION_TYPES_LIST = [...DELIVERY_OWNER_ACTION_TYPES];

/** صف السوق الخام قبل الدمج — params قد يعود نص JSON أو كائناً محلولاً
 * بحسب محرّك القيادة — المحلل يحتمل الاثنين. */
interface MarketRawRow {
  id: number;
  kind: string;
  params: unknown;
  listing_id: string | null;
  read_at: number | null;
  created_at: number;
}

/** صف network الخام قبل الدمج. */
interface NetworkRawRow {
  id: number;
  type: string;
  target_path: string;
  payload_json: string | null;
  read_at: number | null;
  created_at: number;
}

/** تحليل الحمولة — النص التالف أو غير الكائن null ولا يُسقط الصفحة. */
function parsePayload(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "object") {
    return Array.isArray(raw) ? null : (raw as Record<string, unknown>);
  }
  if (typeof raw !== "string") return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function marketRowOf(raw: MarketRawRow): NotificationCenterRow {
  const payload = parsePayload(raw.params);
  const kind = raw.kind as MarketNotificationKind;
  const listingId = raw.listing_id === null ? null : String(raw.listing_id);
  return {
    source: "market",
    id: Number(raw.id),
    type: raw.kind,
    payload,
    listingId,
    targetPath: notificationTargetPath(kind, payload, listingId),
    readAt: raw.read_at === null ? null : Number(raw.read_at),
    createdAt: Number(raw.created_at),
    /* شارة الصفحة القائمة نفسها: قرار الإشراف «يحتاج تعديلاً». */
    needsAction:
      raw.kind === "moderation_decision" &&
      typeof payload?.decision === "string" &&
      payload.decision === "needs_edit",
  };
}

function networkRowOf(raw: NetworkRawRow): NotificationCenterRow {
  return {
    source: "network",
    id: Number(raw.id),
    type: raw.type,
    payload: parsePayload(raw.payload_json),
    listingId: null,
    targetPath: String(raw.target_path),
    readAt: raw.read_at === null ? null : Number(raw.read_at),
    createdAt: Number(raw.created_at),
    /* «يتطلب إجراءك» للتوصيل: غير مقروء من مجموعة الإجراء الموثقة. */
    needsAction:
      raw.read_at === null && DELIVERY_OWNER_ACTION_TYPES.has(String(raw.type)),
  };
}

/** ترتيب المركز: (created_at, source, id) تنازلياً — network قبل market
 * على الطابع نفسه (source تنازلياً حرفياً) ثم المعرّف الأعلى أولاً. */
function compareCenterRows(
  left: NotificationCenterRow,
  right: NotificationCenterRow,
): number {
  if (left.createdAt !== right.createdAt) return right.createdAt - left.createdAt;
  const rankLeft = left.source === "network" ? 1 : 0;
  const rankRight = right.source === "network" ? 1 : 0;
  if (rankLeft !== rankRight) return rankRight - rankLeft;
  return right.id - left.id;
}

/**
 * القراءة الموحدة — استعلام واحد منطقي يجمع الجدولين (استعلامان فرعيان
 * بحد 31 داخل كل جدول قبل الجمع، ثم دمج وترتيب وتصفيح في الذاكرة):
 * الصفحة 30 ومؤشر القيم الثلاث، والعدّان من دالة العدّ الموحدة أدناه.
 * القارئ هوية الطالب وحدها — لا فلاتر ولا نوافذ زمنية.
 */
export async function readNotificationCenter(
  db: Db,
  identityId: string,
  cursor: NotificationCenterCursorPoint | null,
): Promise<NotificationCenterPage> {
  /* قاعدة «بعد المؤشر» لكل جدول على ترتيب (created_at, source, id):
   * صف market بعد المؤشر: created_at أصغر، أو مساوٍ والمؤشر network
   * (كل صفوف السوق على الطابع نفسه تليه) أو مساوٍ والمعرّف أصغر.
   * صف network بعد المؤشر: created_at أصغر، أو مساوٍ والمؤشر network
   * نفسه والمعرّف أصغر — على الطابع نفسه صفوف network كلها قبل المؤشر
   * إن كان مصدره market. */
  const marketWhere =
    cursor === null
      ? "identity_id = ?"
      : "identity_id = ? AND (created_at < ? OR (created_at = ? AND (?::text = 'network' OR id < ?)))";
  const networkWhere =
    cursor === null
      ? "identity_id = ?"
      : "identity_id = ? AND (created_at < ? OR (created_at = ? AND ?::text = 'network' AND id < ?))";

  const marketQuery =
    `SELECT id, kind, params, listing_id, read_at, created_at FROM mk_notification WHERE ${marketWhere} ` +
    `ORDER BY created_at DESC, id DESC LIMIT ${PER_TABLE_LIMIT}`;
  const networkQuery =
    `SELECT id, type, target_path, payload_json, read_at, created_at FROM network_notification WHERE ${networkWhere} ` +
    `ORDER BY created_at DESC, id DESC LIMIT ${PER_TABLE_LIMIT}`;

  const marketStmt =
    cursor === null
      ? db.prepare(marketQuery).bind(identityId)
      : db
          .prepare(marketQuery)
          .bind(identityId, cursor.createdAt, cursor.createdAt, cursor.source, cursor.id);
  const networkStmt =
    cursor === null
      ? db.prepare(networkQuery).bind(identityId)
      : db
          .prepare(networkQuery)
          .bind(identityId, cursor.createdAt, cursor.createdAt, cursor.source, cursor.id);

  const [marketRows, networkRows, counts] = await Promise.all([
    marketStmt.all<MarketRawRow>(),
    networkStmt.all<NetworkRawRow>(),
    notificationCenterCounts(db, identityId),
  ]);

  const merged = [
    ...marketRows.results.map(marketRowOf),
    ...networkRows.results.map(networkRowOf),
  ].sort(compareCenterRows);

  const page = merged.slice(0, NOTIFICATION_CENTER_PAGE_SIZE);
  const nextCursor =
    merged.length > NOTIFICATION_CENTER_PAGE_SIZE && page[NOTIFICATION_CENTER_PAGE_SIZE - 1] !== undefined
      ? encodeNotificationCenterCursor({
          createdAt: page[NOTIFICATION_CENTER_PAGE_SIZE - 1]!.createdAt,
          source: page[NOTIFICATION_CENTER_PAGE_SIZE - 1]!.source,
          id: page[NOTIFICATION_CENTER_PAGE_SIZE - 1]!.id,
        })
      : null;
  return { items: page, counts, nextCursor };
}

/**
 * العدّان الموحّدان — من دالة واحدة في الصفحة الأولى وفي مسار counts
 * (الأمر ش1): غير المقروء من الجدولين، و«يتطلب إجراءك» needsActionCount
 * للسوق زائد إشعارات التوصيل غير المقروءة من مجموعة الإجراء.
 */
export async function notificationCenterCounts(
  db: Db,
  identityId: string,
): Promise<NotificationCenterCounts> {
  const [marketUnread, networkAgg, marketNeeds] = await Promise.all([
    db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_notification WHERE identity_id = ? AND read_at IS NULL")
      .bind(identityId)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread, " +
          `COUNT(*) FILTER (WHERE read_at IS NULL AND type IN (${DELIVERY_OWNER_ACTION_TYPES_LIST.map(() => "?").join(", ")}))::int AS action ` +
          "FROM network_notification WHERE identity_id = ?",
      )
      .bind(...DELIVERY_OWNER_ACTION_TYPES_LIST, identityId)
      .first<{ unread: number; action: number }>(),
    needsActionCount(db, identityId),
  ]);
  return {
    unreadCount: Number(marketUnread?.n ?? 0) + Number(networkAgg?.unread ?? 0),
    needsActionCount: Number(marketNeeds ?? 0) + Number(networkAgg?.action ?? 0),
  };
}

/* ─── ش2 — «مقروء» في مصدره ─────────────────────────────────────────── */

/** زوج التعليم {source, id} — من 1 إلى 100 زوجاً في النداء الواحد. */
export interface NotificationCenterReadItem {
  source: NotificationCenterSource;
  id: number;
}

/** شكل الطلب الواحد حصراً: items أو upTo — الشكلان معاً أو ولا شكل 400. */
export type NotificationCenterReadShape =
  | { kind: "items"; items: NotificationCenterReadItem[] }
  | { kind: "upTo"; upTo: number };

/** تحقق جسم الطلب — نقي بلا HTTP: الشكلان معاً أو ولا شكل، أو items
 * خارج 1..100، أو زوج فاسد المصدر/المعرّف، أو upTo ليس صحيحاً موجباً —
 * كلها 400 صريحة. */
export function parseNotificationCenterReadBody(raw: unknown): NotificationCenterReadShape {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpError(400, "bad_request", { field: "body", code: "invalid" });
  }
  const body = raw as Record<string, unknown>;
  const hasItems = body.items !== undefined;
  const hasUpTo = body.upTo !== undefined;
  if (hasItems === hasUpTo) {
    throw new HttpError(400, "bad_request", { field: "items", code: "invalid" });
  }
  if (hasUpTo) {
    const upTo = body.upTo;
    if (typeof upTo !== "number" || !Number.isSafeInteger(upTo) || upTo <= 0) {
      throw new HttpError(400, "bad_request", { field: "upTo", code: "invalid" });
    }
    return { kind: "upTo", upTo };
  }
  const itemsRaw = body.items;
  if (!Array.isArray(itemsRaw) || itemsRaw.length < 1 || itemsRaw.length > 100) {
    throw new HttpError(400, "bad_request", { field: "items", code: "invalid" });
  }
  const items: NotificationCenterReadItem[] = itemsRaw.map(item => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw new HttpError(400, "bad_request", { field: "items", code: "invalid" });
    }
    const pair = item as Record<string, unknown>;
    const source = pair.source;
    const id = pair.id;
    if (
      (source !== "market" && source !== "network") ||
      typeof id !== "number" ||
      !Number.isSafeInteger(id) ||
      id <= 0
    ) {
      throw new HttpError(400, "bad_request", { field: "items", code: "invalid" });
    }
    return { source, id };
  });
  return { kind: "items", items };
}

/**
 * التعليم في مصدره (الأمر ش2): الكتابة في الجدولين داخل معاملة واحدة
 * (db.batch — BEGIN…COMMIT واحدة على PostgreSQL)، لصفوف الطالب وحدها،
 * وتكرار التعليم لا يغيّر read_at الأول (حارس read_at IS NULL)، والجواب
 * العدّان الجديدان من دالة العدّ الموحدة نفسها. upTo يعلّم كل ما هو
 * بعمره أو أقدم (created_at <= upTo) ولو لم تُحمَّل صفحاته — وما وصل
 * بعده يبقى غير مقروء. networkOnly لحساب الإدارة: upTo منه يعلّم
 * network وحدها (رفض السوق على المسار قبل هذه الدالة).
 */
export async function markNotificationCenterRead(
  db: Db,
  identityId: string,
  shape: NotificationCenterReadShape,
  now: number,
  options: { networkOnly?: boolean } = {},
): Promise<NotificationCenterCounts> {
  const statements: DbPreparedStatement[] = [];
  if (shape.kind === "items") {
    const marketIds = shape.items.filter(item => item.source === "market").map(item => item.id);
    const networkIds = shape.items.filter(item => item.source === "network").map(item => item.id);
    if (!options.networkOnly && marketIds.length > 0) {
      statements.push(
        db
          .prepare(
            "UPDATE mk_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL AND id = ANY(?::int[])",
          )
          .bind(now, identityId, marketIds.map(String)),
      );
    }
    if (networkIds.length > 0) {
      statements.push(
        db
          .prepare(
            "UPDATE network_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL AND id = ANY(?::int[])",
          )
          .bind(now, identityId, networkIds.map(String)),
      );
    }
  } else {
    if (!options.networkOnly) {
      statements.push(
        db
          .prepare(
            "UPDATE mk_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL AND created_at <= ?",
          )
          .bind(now, identityId, shape.upTo),
      );
    }
    statements.push(
      db
        .prepare(
          "UPDATE network_notification SET read_at = ? WHERE identity_id = ? AND read_at IS NULL AND created_at <= ?",
        )
        .bind(now, identityId, shape.upTo),
    );
  }
  if (statements.length > 0) {
    /* المعاملة الواحدة: batch يشغّل العبارات داخل BEGIN…COMMIT واحدة —
     * فشل أحد الجدولين يرجع الاثنين (adapter db/pg.ts). */
    await db.batch(statements);
  }
  return notificationCenterCounts(db, identityId);
}
