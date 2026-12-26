/**
 * Rate/abuse controls at the server boundary (D1 fixed-window counters).
 * Numeric limits are ENGINEERING REFERENCES from the approved specs
 * (10 submissions/entity/day, 60 images/day, 5 reports/account/day) —
 * configurable via network_settings, and the final pilot values remain an
 * owner action (EX-O16). Counters are atomic via UPSERT increments.
 */

import { sha256Hex } from "./crypto.ts";
import { HttpError, parseCookies } from "./http.ts";
import { getSetting, type Db } from "./db/db.ts";
import { resolveSession } from "./auth/session.ts";

/* سوق-2: اسم كوكي الجلسة نفسه الثابت في api/auth.ts (SESSION_COOKIE) —
 * يُثبت هنا حرفياً لأن استيراده من api/auth.ts يخلق دورة استيراد
 * (api/auth.ts يستورد enforceRate من هذا الملف). */
const SESSION_COOKIE_NAME = "micro_session";

export interface RateLimits {
  submissionsPerDay: number;
  imagesPerDay: number;
  reportsPerDay: number;
  /** Guest browse requests per minute per identity/IP bucket. */
  guestReadsPerMinute: number;
  /** Market v2 registered-user writes per minute per identity bucket
   * (security-fix order MK-36 — docs/market/orders/security-fix.md step 2). */
  marketWritesPerMinute: number;
  /** Delivery v2 effect-creating writes per identity per 10-minute window
   * (pre-launch order 3.4 — SYS-13; reads and admin routes unlimited). */
  deliveryWritesPer10Min: number;
  /** Sign-in flow starts per minute per IP (engineering reference). */
  authStartsPerMinute?: number;
  /* الموجة 8 (سوق Micro — أمر docs/market/orders/wave-8.md الخطوة 3): حد
   * quantityChecksPerMinute غادر مع مسار فحص الكمية العام المحذوف
   * (enforceQuantityCheckLimit أدناه حُذفت كذلك — لا مستهلك حياً). */
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  submissionsPerDay: 10,
  imagesPerDay: 60,
  reportsPerDay: 5,
  /* سوق-2 (أمر المرحلة 1-ب): 120←600 — مع إيقاف حلقة طلبات العد
   * (useDeferredListingCount) بقي سقف الضيف لكل عنوان IP ضيقاً لشبكات
   * الهاتف التي تضع زواراً كثيرين خلف عنوان واحد، فيُحظر معهم كل من
   * يشاركهم الشبكة. القيمة من rate.limits كالعادة (قابلة للضبط بالإدارة). */
  guestReadsPerMinute: 600,
  marketWritesPerMinute: 60,
  deliveryWritesPer10Min: 30,
};

export async function rateLimits(db: Db): Promise<RateLimits> {
  return getSetting<RateLimits>(db, "rate.limits", DEFAULT_RATE_LIMITS);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function windowStart(now: number, windowMs: number): number {
  return Math.floor(now / windowMs) * windowMs;
}

export interface RateDecision {
  allowed: boolean;
  remaining: number;
}

/**
 * Consume one unit from a fixed window. Uses a single atomic UPSERT so two
 * concurrent requests cannot both read the same count.
 */
export async function consumeRate(
  db: Db,
  bucket: string,
  limit: number,
  windowMs: number,
  now: number,
): Promise<RateDecision> {
  const start = windowStart(now, windowMs);
  const row = await db
    .prepare(
      "INSERT INTO rate_counter (bucket, window_start, count) VALUES (?, ?, 1) " +
        "ON CONFLICT(bucket) DO UPDATE SET " +
        "count = CASE WHEN rate_counter.window_start = excluded.window_start THEN rate_counter.count + 1 ELSE 1 END, " +
        "window_start = excluded.window_start RETURNING count",
    )
    .bind(bucket, start)
    .first<Record<string, unknown>>();
  const count = Number(row?.count ?? 1);
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}

/** Raise a standard 429 when the limit is exceeded. */
export async function enforceRate(
  db: Db,
  bucket: string,
  limit: number,
  windowMs: number,
  now: number,
): Promise<void> {
  const decision = await consumeRate(db, bucket, limit, windowMs, now);
  void cleanupExpiredWindows(db, now);
  if (!decision.allowed) {
    throw new HttpError(429, "too_many_requests", { retryAfterMs: windowMs });
  }
}

export function dailyBucket(kind: string, identityId: string, now: number): string {
  return `${kind}:${identityId}:${Math.floor(now / DAY_MS)}`;
}

export function minuteBucket(kind: string, key: string, now: number): string {
  return `${kind}:${key}:${Math.floor(now / MINUTE_MS)}`;
}

/** نافذة عامة (أمر ما قبل الإطلاق 3.4/SYS-13): دلو نافذة الكتابات العشر —
 * الدلو يضمّن رقم النافذة فلا يختلط بعدّاد نافذة أخرى. */
export function windowBucket(kind: string, key: string, now: number, windowMs: number): string {
  return `${kind}:${key}:${Math.floor(now / windowMs)}`;
}

/**
 * SRV-06 (Post-Group 6 — order bd242b3e): the rate keys never store the raw
 * IP — the connecting address is salted only by its SHA-256 prefix before it
 * becomes part of a bucket key (data minimization; the raw address is not
 * needed for counting and the hash keeps distinct IPs distinct).
 */
export async function ipBucketKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  return (await sha256Hex(ip)).slice(0, 24);
}

/** SRV-06: retention of rate_counter rows — windows older than this are dead
 * (their buckets embed the window number) and are cleaned opportunistically. */
const RATE_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Opportunistic cleanup (SRV-06): a bounded probabilistic delete of expired
 * windows, amortized over enforcing traffic — no unbounded table growth and
 * no raw-IP retention beyond the live window. */
async function cleanupExpiredWindows(db: Db, now: number): Promise<void> {
  if (Math.random() >= 0.02) return;
  await db
    .prepare("DELETE FROM rate_counter WHERE window_start < ?")
    .bind(now - RATE_RETENTION_MS)
    .run();
}

/**
 * MK-36 (security-fix order step 2 — SRV-06 applied to identity data): the
 * market-write rate keys never store the raw identity id — the id is salted
 * only by its SHA-256 prefix before it becomes part of a bucket key (the
 * same data-minimization shape as ipBucketKey above: the raw id is not
 * needed for counting and the hash keeps distinct ids distinct).
 */
export async function identityBucketKey(identityId: string): Promise<string> {
  return (await sha256Hex(identityId)).slice(0, 24);
}

/**
 * Guest (unauthenticated) read limiter: fixed window per connecting IP.
 * Cloudflare always sets `CF-Connecting-IP` in production; without it (local
 * emulation) all callers share one bucket — still bounded, never bypassed.
 *
 * سوق-2 (أمر المرحلة 1-ب): الحد كان يُحسب بعنوان IP حتى للمسجّل، وشبكات
 * الهاتف تضع مستخدمين كثيرين خلف عنوان واحد فيتشاركون الدلو نفسه —
 * للمسجّل صار الدلو بـidentityBucketKey (هويته وحدها) بالحد نفسه،
 * وللزائر يبقى عنوان IP بحد 600 في الدقيقة من rate.limits. الدلو في
 * الحالتين من النوع نفسه فلا يمتزج عدّاد مسجّل بعدّاد زائر (المفتاحان
 * تجزئتان SHA-256 مختلفتان). حل الجلسة هنا قراءة فقط (resolveSession —
 * لا تجديد) وبلا كوكي يعود null بلا مسّ القاعدة أصلاً.
 */
export async function enforceGuestReadLimit(db: Db, request: Request, now: number): Promise<void> {
  const token = parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE_NAME);
  const session = await resolveSession(db, token, now);
  const key = session !== null ? await identityBucketKey(session.identityId) : await ipBucketKey(request);
  const limits = await rateLimits(db);
  const limit = limits.guestReadsPerMinute ?? DEFAULT_RATE_LIMITS.guestReadsPerMinute;
  await enforceRate(db, minuteBucket("guest-read", key, now), limit, MINUTE_MS, now);
}

/**
 * MK-36 (security-fix order step 2): the registered-user market v2 write
 * limiter — fixed window per sharded identity key (60/min default). The
 * business guard (refuseAdminBusinessAction) runs BEFORE this limiter in
 * every guarded handler; a stored legacy rate.limits row that predates the
 * field falls back to the default instead of hanging the market at 429.
 */
export async function enforceMarketWriteLimit(db: Db, identityId: string, now: number): Promise<void> {
  const key = await identityBucketKey(identityId);
  const limits = await rateLimits(db);
  const limit = limits.marketWritesPerMinute ?? DEFAULT_RATE_LIMITS.marketWritesPerMinute;
  await enforceRate(db, minuteBucket("market-write", key, now), limit, MINUTE_MS, now);
}

/** نافذة كتابات التوصيل (أمر ما قبل الإطلاق 3.4 — SYS-13): 10 دقائق. */
export const DELIVERY_WRITE_WINDOW_MS = 10 * 60 * 1000;

/**
 * أمر ما قبل الإطلاق 3.4 (SYS-13): حد كتابات التوصيل المنشئة للمفاعيل —
 * لكل هوية دلو SHA-24 بلا معرف خام (SRV-06 كنمط سوق-الكتابة)، 30 كتابة
 * كل 10 دقائق افتراضيًا (rate.limits عبر الإدارة). القراءات والإدارة بلا
 * حد جديد: المتصل الإداري لا يُحسب أصلًا (حارس الإدارة قبل العدّاد — درس
 * MK-36 نفسه)، وكل مسارات الإدارة خارج هذا الحد.
 */
export async function enforceDeliveryWriteLimit(
  db: Db,
  auth: { identityId: string; isAdmin: boolean },
  now: number,
): Promise<void> {
  if (auth.isAdmin) return;
  const key = await identityBucketKey(auth.identityId);
  const limits = await rateLimits(db);
  const limit = limits.deliveryWritesPer10Min ?? DEFAULT_RATE_LIMITS.deliveryWritesPer10Min;
  await enforceRate(
    db,
    windowBucket("dv2-write", key, now, DELIVERY_WRITE_WINDOW_MS),
    limit,
    DELIVERY_WRITE_WINDOW_MS,
    now,
  );
}
