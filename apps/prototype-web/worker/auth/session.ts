/**
 * Server-side sessions (D1-backed) with HttpOnly/SameSite cookies.
 * Only the SHA-256 hash of the session token is stored; the cookie carries
 * the opaque token. Roles are ALWAYS resolved server-side from the database —
 * a client-supplied role is never authority (contract 18 §4).
 */

import { randomToken, sha256Hex } from "../crypto.ts";
import {
  SESSION_ADMIN_TTL_MS,
  SESSION_MAX_AGE_MS,
  SESSION_RENEWAL_INTERVAL_MS,
  SESSION_USER_TTL_MS,
} from "../env.ts";
import { identityHoldsBusinessRole } from "../authorization.ts";
import type { Db } from "../db/db.ts";

export interface SessionIdentityRow {
  session_id: string;
  identity_id: string;
  google_sub: string;
  email: string;
  display_name: string;
  picture_url: string | null;
  is_admin: number;
}

export interface AuthenticatedContext {
  identityId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
}

/** Create a session row; returns the opaque cookie token and the session id
 * (أمر ما قبل الإطلاق 4.6 — SYS-22/82: المعرّف يربط حدث الدخول بجهازه في
 * سجل التدقيق، فتعرف قائمة الأجهزة وصف كل جلسة).
 * M-02 (المرحلة 1 — أمر 25/12/2026، قرار 6): المدة تُطبّق عند الإنشاء حسب
 * كون الحساب مديراً لحظة الدخول — من الدور كما يُشتق اليوم في resolveSession
 * (membership نشطة)؛ حساب الإدارة 7 أيام، والمستخدم 30 يوماً؛ بلا ترحيل:
 * لا عمود جديد ولا تخزين للطابع الإداري في الصف — يُقرأ من الدور وقت
 * الإنشاء هنا ووقت التجديد في تحديث sessionInfo الشرطي. */
export async function createSession(
  db: Db,
  identityId: string,
  now: number,
): Promise<{ token: string; expiresAt: number; sessionId: string }> {
  const token = randomToken(32);
  const sessionId = randomToken(12);
  const admin = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM network_membership WHERE identity_id = ? AND role = 'admin' AND status = 'active'",
    )
    .bind(identityId)
    .first<{ n: number | string }>();
  const isAdmin = Number(admin?.n ?? 0) > 0;
  const expiresAt = now + (isAdmin ? SESSION_ADMIN_TTL_MS : SESSION_USER_TTL_MS);
  await db
    .prepare(
      "INSERT INTO network_session (id, identity_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(sessionId, identityId, await sha256Hex(token), now, expiresAt)
    .run();
  return { token, expiresAt, sessionId };
}

/** نتيجة تجديد الجلسة — للتوثيق الصادق والاختبار. */
export interface SessionRenewalOutcome {
  /** جدد فعلاً: كُتب الصف وينبغي إرسال كوكي بالمدة الجديدة. */
  renewed: boolean;
  /** المدة الجديدة (ms epoch) عند التجديد، وإلا null — لا كوكي بلا كتابة. */
  expiresAt: number | null;
}

/** M-02 (المرحلة 1): تجديد جلسة مستخدم بالاستخدام — المكان الواحد
 * الذي يقرر التجديد (يستدعيه sessionInfo وحده). الأمر المشروط حرفياً كما
 * في الأمر: لا إحياء لمنتهية (expires_at > now)، ولا لمسحوبة (revoked_at
 * IS NULL)، ولا لإدارية (NOT EXISTS على الدور — من الدول وقت التجديد)،
 * وشرط الحد created_at + 180 يوماً > now (لا «أكبر من المدة الجديدة» —
 * وإلا توقف التجديد مبكراً)، والكتابة فقط إذا زادت expires_at بيوماً على
 * الأقل؛ المدة الجديدة = min(now + 30 يوماً، created_at + 180 يوماً). */
export async function renewUserSession(
  db: Db,
  token: string | undefined,
  now: number,
): Promise<SessionRenewalOutcome> {
  if (!token) return { renewed: false, expiresAt: null };
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      "SELECT created_at, expires_at, revoked_at, " +
        "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = network_session.identity_id AND m.role = 'admin' AND m.status = 'active') AS is_admin " +
        "FROM network_session WHERE token_hash = ?",
    )
    .bind(tokenHash)
    .first<{
      created_at: number;
      expires_at: number;
      revoked_at: number | null;
      is_admin: number | string;
    }>();
  if (!row) return { renewed: false, expiresAt: null };
  /* حساب الإدارة لا يتجدد أبداً؛ والمنتهية/المسحوبة لا تُحيا — الأمر المشروط
   * يعيد شرطها تحوطاً، والمسار السريع هنا يوفر كتابة بلا جدوى. */
  if (Number(row.is_admin) > 0) return { renewed: false, expiresAt: null };
  if (row.revoked_at !== null) return { renewed: false, expiresAt: null };
  if (Number(row.expires_at) <= now) return { renewed: false, expiresAt: null };
  const createdAt = Number(row.created_at);
  const newExpiresAt = Math.min(now + SESSION_USER_TTL_MS, createdAt + SESSION_MAX_AGE_MS);
  /* الكتابة فقط بزيادة يوم على الأقل — دونها لا كتابة ولا كوكي. */
  if (newExpiresAt < Number(row.expires_at) + SESSION_RENEWAL_INTERVAL_MS) {
    return { renewed: false, expiresAt: null };
  }
  const written = await db
    .prepare(
      "UPDATE network_session SET expires_at = ? " +
        "WHERE token_hash = ? " +
        "AND revoked_at IS NULL " +
        "AND expires_at > ? " +
        "AND NOT EXISTS (SELECT 1 FROM network_membership m2 WHERE m2.identity_id = network_session.identity_id AND m2.role = 'admin' AND m2.status = 'active') " +
        "AND created_at + ? > ? " +
        "AND ? >= expires_at + ?",
    )
    .bind(newExpiresAt, tokenHash, now, SESSION_MAX_AGE_MS, now, newExpiresAt, SESSION_RENEWAL_INTERVAL_MS)
    .run();
  if (!written.success || written.meta.changes === 0) {
    return { renewed: false, expiresAt: null };
  }
  return { renewed: true, expiresAt: newExpiresAt };
}

/** Resolve the session cookie token to an identity + admin flag. */
export async function resolveSession(
  db: Db,
  token: string | undefined,
  now: number,
): Promise<AuthenticatedContext | null> {
  if (!token) return null;
  const row = await db
    .prepare(
      "SELECT s.id AS session_id, s.expires_at, i.id AS identity_id, i.google_sub, i.email, " +
        "i.display_name, i.picture_url, i.last_seen_at, i.deleted_at AS identity_deleted_at, " +
        "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = i.id AND m.role = 'admin' AND m.status = 'active') AS is_admin, " +
        /* Post-Group 6 continuous completion (G02 — Q129 «إيقاف هوية كاملة
         * بسبب»): هوية موقوفة تفشل مغلقة عند كل طلب — حتى لو بقيت جلسة
         * غير ملغاة (الإيقاف نفسه يلغي كل الجلسات؛ هذا الحاجز احتياط
         * صارم لا مصدر الحقيقة). */
        "(SELECT COUNT(*) FROM identity_suspension sus WHERE sus.identity_id = i.id AND sus.lifted_at IS NULL) AS suspended " +
        "FROM network_session s JOIN network_identity i ON i.id = s.identity_id " +
        "WHERE s.token_hash = ? AND s.revoked_at IS NULL",
    )
    .bind(await sha256Hex(token))
    .first<Record<string, unknown>>();
  if (!row) return null;
  if (Number(row.expires_at) <= now) return null;
  if (Number(row.suspended) > 0) return null;
  /* أمر ما قبل الإطلاق 4.1 (امتداد SYS-19): هوية محذوفة (شاهد القبر
   * deleted_at — وضعه حذف الحساب بخطوته 1 مع إبطال الجلسات كلها) تبقى
   * موقوفة بين الحذف والدخول التالي بGoogle — هذا حاجز احتياط صارم لا
   * مصدر الحقيقة (الإبطال نفسه قتل الجلسات)، والإحياء الوحيد دخول Google
   * صريح (upsertIdentity يمسح العلامة). */
  if (row.identity_deleted_at !== null && row.identity_deleted_at !== undefined) return null;
  return {
    identityId: String(row.identity_id),
    email: String(row.email),
    displayName: String(row.display_name),
    isAdmin: Number(row.is_admin) > 0,
  };
}

/** Revoke a session (sign-out). */
export async function revokeSession(db: Db, token: string | undefined, now: number): Promise<void> {
  if (!token) return;
  await db
    .prepare("UPDATE network_session SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(now, await sha256Hex(token))
    .run();
}

/** A device session as shown to its owner (never the token, only metadata).
 * أمر ما قبل الإطلاق 4.6 (SYS-82): وصف الجهاز المختصر من حدث الدخول
 * المقترن (متصفح · نظام — لا IP ولا UA خام)، أو null للجلسات الأقدم من
 * هذه الدفعة (لا وصف مخزّن لها فلا يُخترع). */
export interface DeviceSessionView {
  sessionId: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
  device: string | null;
}

/**
 * Post-Group 6 W1 (final decision أ-7 / EX-D24 — G06): the identity's active
 * device sessions (multi-device is allowed; the page shows them all). The
 * caller's own token hash marks the current session. Revoked/expired rows
 * are never listed — they are not sessions anymore.
 */
export async function listActiveSessions(
  db: Db,
  identityId: string,
  currentToken: string | undefined,
  now: number,
): Promise<DeviceSessionView[]> {
  const currentHash = currentToken === undefined ? null : await sha256Hex(currentToken);
  const rows = await db
    .prepare(
      "SELECT id, token_hash, created_at, expires_at FROM network_session " +
        "WHERE identity_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC",
    )
    .bind(identityId, now)
    .all<Record<string, unknown>>();
  if (rows.results.length === 0) return [];
  /* أمر ما قبل الإطلاق 4.6 (SYS-82): وصف كل جلسة من حدث الدخول المقترن
   * به (meta.sessionId = معرّف الجلسة) — بلا عمود جديد ولا هجرة (أمر
   * المالك: 0039 فقط)، فسجل التدقيق الملحقي هو حامل الوصف المختصر. */
  const placeholders = rows.results.map(() => "?").join(", ");
  const deviceRows = await db
    .prepare(
      "SELECT meta_json FROM network_audit_event e " +
        "WHERE e.actor_identity_id = ? AND e.action IN ('signin', 'signin_bootstrap_admin') " +
        `AND (e.meta_json::json)->>'sessionId' IN (${placeholders}) ` +
        "ORDER BY e.created_at DESC",
    )
    .bind(identityId, ...rows.results.map(row => String(row.id)))
    .all<Record<string, unknown>>();
  const deviceBySession = new Map<string, string>();
  for (const row of deviceRows.results) {
    if (row.meta_json === null || row.meta_json === undefined) continue;
    try {
      const meta = JSON.parse(String(row.meta_json)) as { sessionId?: unknown; device?: unknown };
      if (typeof meta.sessionId === "string" && typeof meta.device === "string") {
        if (!deviceBySession.has(meta.sessionId)) deviceBySession.set(meta.sessionId, meta.device);
      }
    } catch {
      /* meta غير قابل للتفكيك — سجل تاريخي؛ يبقى الوصف null. */
    }
  }
  return rows.results.map(row => {
    const sessionId = String(row.id);
    return {
      sessionId,
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      current: currentHash !== null && String(row.token_hash) === currentHash,
      device: deviceBySession.get(sessionId) ?? null,
    };
  });
}

/**
 * Server-side "sign out all devices" (final decision أ-7 / G06): revoke every
 * active session of the identity, including the current one — the button is
 * an honest full sign-out. Returns the number of revoked sessions.
 */
export async function revokeAllSessions(db: Db, identityId: string, now: number): Promise<number> {
  const result = await db
    .prepare("UPDATE network_session SET revoked_at = ? WHERE identity_id = ? AND revoked_at IS NULL")
    .bind(now, identityId)
    .run();
  return Number(result.meta.changes ?? 0);
}

/**
 * أمر ما قبل الإطلاق 4.6 (SYS-22): سحب جلسة جهاز واحد — جلسات الهوية
 * نفسها فقط (شرط identity_id في التحديث نفسه: معرّف جهاز غيرك لا يعنيك
 * فلا يُبطَل أبدًا)، والملغاة سابقًا لا تتغير (صفر تغييرات = 404 صادقة
 * كنمط findOwnProject — لا كشف وجود جلسات الغير). */
export async function revokeSessionById(
  db: Db,
  identityId: string,
  sessionId: string,
  now: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      "UPDATE network_session SET revoked_at = ? WHERE id = ? AND identity_id = ? AND revoked_at IS NULL",
    )
    .bind(now, sessionId, identityId)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}

/** Upsert the identity after a validated Google sign-in; returns its id. */
export async function upsertIdentity(
  db: Db,
  profile: { sub: string; email: string; name: string; picture: string | null },
  now: number,
  newIdentityId: string,
): Promise<string> {
  const existing = await db
    .prepare("SELECT id FROM network_identity WHERE google_sub = ?")
    .bind(profile.sub)
    .first<Record<string, unknown>>();
  if (existing) {
    /* أمر ما قبل الإطلاق 4.1 (امتداد SYS-19): دخول Google الصريح يُحيي
     * الهوية المحذوفة — مسح شاهد القبر deleted_at كما كان سلوك «القوقعة
     * الفارغة» قبل العمود (الصف يُعاد استخدامه بلا بيانات ولا أدوار)؛
     * البقاء موقوفًا محصور بين الحذف وهذا الدخول. */
    await db
      .prepare(
        "UPDATE network_identity SET email = ?, display_name = ?, picture_url = ?, last_seen_at = ?, deleted_at = NULL WHERE id = ?",
      )
      .bind(profile.email, profile.name, profile.picture, now, String(existing.id))
      .run();
    return String(existing.id);
  }
  await db
    .prepare(
      "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, picture_url, created_at, last_seen_at) " +
        "VALUES (?, ?, ?, 1, ?, ?, ?, ?)",
    )
    .bind(newIdentityId, profile.sub, profile.email, profile.name, profile.picture, now, now)
    .run();
  return newIdentityId;
}

/**
 * First-owner/admin bootstrap: only when NO admin exists AND the configured
 * BOOTSTRAP_OWNER_EMAIL (a Cloudflare var set by the owner) matches the
 * signed-in email. No self-granting endpoint; no email hard-coded in source.
 * Returns true when the membership was granted.
 *
 * Post-Group 6 W1 (final decision ب-المشرف / EX-D24 — G02): the admin account
 * is a SEPARATE Google account that carries no project/supplier/driver role —
 * an identity that already holds a business role is refused (the grant goes
 * to the dedicated administration account only). The refusal is auditable
 * through the returned reason; two-step verification on that Google account
 * remains an operator-side gate the worker cannot observe (documented in the
 * report — never claimed as verified here).
 */
/* أمر ما قبل الإطلاق 4.5 (SYS-79): مفتاح القفل الاستشاري لمسار إقلاع أول
 * مدير — قفل معاملة (pg_advisory_xact_lock) ثابت التعريف يحوّل فحص
 * «لا مدير نشط» والإدراج إلى تسلسل ذري واحد عبر الجلسات المتوازية: أول
 * معاملة تلتزم بالمنح وما بعدها يرى المدير موجودًا. رقم تعريفي ثابت لا
 * يتقاطع مع غيره (اختيار موثق — لا جدول قفل جديد فلا ترحيل جديد). */
const BOOTSTRAP_ADMIN_LOCK_KEY = 77000001;

export async function bootstrapFirstAdmin(
  db: Db,
  identityId: string,
  email: string,
  configuredBootstrapEmail: string | undefined,
  now: number,
): Promise<{ granted: boolean; reason?: "email_mismatch" | "admin_exists" | "business_role_present" }> {
  if (!configuredBootstrapEmail) return { granted: false, reason: "email_mismatch" };
  if (email !== configuredBootstrapEmail.trim().toLowerCase())
    return { granted: false, reason: "email_mismatch" };
  /* أ.2.2 (لوحة الإدارة — D-008): الشرط الموحد لكل منح إدارة — الحساب
   * الذي له أي دور تجاري (عضوية مشروع أو ملف مورد أو ملف سائق) لا يُمنح
   * الإدارة أبداً. نفس الشرط الذي يرفض الأعمال التجارية لحساب الإدارة
   * في الاتجاه المعاكس (authorization.ts — identityHoldsBusinessRole). */
  if (await identityHoldsBusinessRole(db, identityId)) {
    return { granted: false, reason: "business_role_present" };
  }
  /* أمر ما قبل الإطلاق 4.5 (SYS-79): فحص العدد والإدراج داخل معاملة واحدة
   * بقفل استشاري — القفل يُتحصل عليه أولًا فتنتظر أي معاملة إقلاع متوازية
   * حتى تلتزم صاحبتها؛ ثم الإدراج مشروط بلا وجود مدير نشط (INSERT…SELECT
   * بشرط NOT EXISTS) فصفر تغييرات = مدير موجود = admin_exists. لا فهرس
   * «مدير واحد» — سياسة الإدارة المتعددة لم تُحسم (قرار مؤجل موثق)، فالقيد
   * تسلسلي هنا وحده. */
  const results = await db.batch([
    db.prepare("SELECT pg_advisory_xact_lock(?::bigint) AS locked").bind(BOOTSTRAP_ADMIN_LOCK_KEY),
    db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
          "SELECT ?, 'admin', 'active', 'bootstrap', ? " +
          "WHERE NOT EXISTS (SELECT 1 FROM network_membership WHERE role = 'admin' AND status = 'active') " +
          "ON CONFLICT(identity_id, role) DO UPDATE SET status = 'active', granted_at = excluded.granted_at",
      )
      .bind(identityId, now),
  ]);
  const granted = Number(results[1]?.meta?.changes ?? 0) > 0;
  return granted ? { granted: true } : { granted: false, reason: "admin_exists" };
}
