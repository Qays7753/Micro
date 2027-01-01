/**
 * Worker environment bindings (Cloudflare Pages advanced-mode `_worker.js`).
 *
 * EX-D18 (2026-11-12): Cloudflare Pages + Pages Functions/Workers-compatible
 * BFF within the same deployment; R2 for private images/driver evidence;
 * Google sign-in through Micro identity.
 *
 * EX-D20 (2026-11-13): Market/Delivery network data moved to ONE PostgreSQL
 * target (Neon Free) reached through Cloudflare Hyperdrive — the `DB` binding
 * is a Hyperdrive binding carrying a `connectionString`. The D1 engine is no
 * longer an active runtime path (its migrations remain as labelled history
 * under db/migrations/).
 *
 * Deployment note: the Pages/Workers project must enable the `nodejs_compat`
 * compatibility flag (the postgres.js `workerd` build imports node:buffer /
 * node:events / node:stream) — see worker/README.md setup steps.
 *
 * Binding/secret NAMES are part of the owner/Manus setup contract — no values
 * live in this repository. Structural types are declared here (no
 * @cloudflare/workers-types dependency) covering exactly the surface used.
 */

/**
 * Hyperdrive-style database binding: production is a Cloudflare Hyperdrive
 * binding over the single PostgreSQL target; local tests pass the same shape
 * pointing at an embedded PostgreSQL instance.
 */
export interface PgDatabaseBinding {
  connectionString: string;
}

/** Minimal R2 structural types (subset used by the worker). */
export interface R2ObjectBody {
  body: ReadableStream;
  readonly size: number;
}

export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}

/** Pages-provided static asset fetcher (advanced mode `_worker.js`). */
export interface AssetFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

/** Outbound fetcher for Google token exchange. In production this is a plain
 * `fetch` unless a `GOOGLE` service binding is configured (a Cloudflare
 * best practice); tests supply the binding. */
export type OutboundFetcher = AssetFetcher;

export interface Env {
  /** Hyperdrive/PostgreSQL binding — Market/Delivery network data ONLY (EX-D20). */
  DB: PgDatabaseBinding;
  /** Private R2 bucket binding — images + driver evidence. Never public. */
  MEDIA: R2Bucket;
  /** أمر النسخ الليلي المشفّر 1/1/2027 (WS-279 — بند 3): وعاء R2 **منفصل عن
   * MEDIA** للنسخ المشفّرة من القاعدة والصور. غيابه = الميزة مطفأة (التشغيل
   * المجدول ينجح ويقول not_configured). الربط ينشئه المالك أو مساعده في
   * Cloudflare — لا قيمة ولا عنوان هنا. */
  BACKUPS?: R2Bucket;
  /** المفتاح العام RSA-OAEP (PEM) الذي يُغلَّف به مفتاح كل نسخة (بند 2) —
   * عام لا سري، يولّده backup-keygen.mjs على آلة المالك؛ المفتاح الخاص لا
   * يوجد على الخادم أبداً ولا في هذا المستودع. */
  BACKUP_PUBLIC_KEY?: string;
  /** Cloudflare Pages static assets (provided by the platform). */
  ASSETS: AssetFetcher;
  /** Google OAuth client id (plain var; not secret). */
  GOOGLE_CLIENT_ID?: string;
  /** أمر ما قبل الإطلاق 5.4 (SYS-89): أصل callback الدخول إن ضُبط (يُضبط
   * في إعدادات Pages — خلف Hyperdrive/الوكيل يختلف الأصل الظاهر عن الحقيقي)؛
   * غيابه يعني url.origin كما كان دائمًا. */
  PUBLIC_ORIGIN?: string;
  /** Google OAuth client secret (Cloudflare secret storage only). */
  GOOGLE_CLIENT_SECRET?: string;
  /** One-time first owner/admin bootstrap email (Cloudflare var/secret). */
  BOOTSTRAP_OWNER_EMAIL?: string;
  /** Optional service binding used for Google token exchange (tests/ops). */
  GOOGLE?: OutboundFetcher;
  /** Web Push VAPID private key (Cloudflare secret storage only). ABSENT in
   * every current environment: the push provider is explicitly NOT configured
   * (G09 best-effort semantics — no provider write, no real keys, and push
   * delivery is never claimed). An operator configuring it later is a setup
   * step outside this repository's authorization. */
  PUSH_VAPID_PRIVATE_KEY?: string;
  /** Web Push VAPID PUBLIC key (base64url, 65 bytes) — the browser needs it
   * as `applicationServerKey` to subscribe; exposed ONLY through
   * `GET /api/auth/push-config` (never the private key). ABSENT in every
   * current environment (G09 best-effort semantics — no provider write, no
   * real keys). The coordinator (Manus) generates and sets both keys. */
  PUSH_VAPID_PUBLIC_KEY?: string;
  /** Optional VAPID contact (`mailto:` or `https:`) — RFC 8292 `sub`. */
  PUSH_VAPID_SUBJECT?: string;
  /** أمر دفعة السيرفر 30/12/2026 (س4 — SYS-08): مفتاح توقيع مستقل لرابط
   * وثيقة توثيق المورد (Cloudflare secret storage only). إن وُجد فالتوقيع
   * HMAC-SHA256 به على `mediaId` و`exp` والتحقق به وحده (فلا يمكن تبديله
   * بمفتاح التخزين)؛ وإن غاب فالطريقة القائمة (مشتقة من r2_key) مع
   * تحذير بلا أي قيمة. القيمة لا تُسجَّل ولا تُطبع ولا تعيش في المستودع. */
  MARKET_DOC_SIGNING_KEY?: string;
  /** Shared secret for the INTERNAL scheduled-run endpoint
   * (`POST /api/internal/delivery-v2/scheduled/run`): the separate cron
   * Worker sends it in the `X-Scheduled-Token` header and the endpoint
   * compares it in constant time. ABSENT in every current environment: the
   * coordinator (Manus) sets it in Cloudflare secret storage for BOTH the
   * main worker and the scheduled worker. The value never lives in this
   * repository and is never logged. */
  SCHEDULED_RUN_TOKEN?: string;
  /** Optional service binding carrying an APPROVED Ask Micro provider
   * (Post-Group 6 continuous completion — owner order 7593b9c4 §5). ABSENT
   * in every current environment by design: no provider is chosen,
   * connected, configured, called, or paid for in this repository — the
   * honest runtime state stays «not configured» (a 501 on asking) until the
   * owner/Manus decision wires an approved provider. Tests inject a MOCK
   * binding only; the worker sends it nothing but the bounded per-role fact
   * set (no identity, no raw records). */
  ASK_PROVIDER?: OutboundFetcher;
  /** ربط Cloudflare Workers AI (أمر «اسأل مايكرو» 31/12/2026): اختياري،
   * وغيابه يعني أن المساعد والصوت مطفأان مهما كان المفتاح. الشكل الحقيقي
   * للربط هو `run(model, inputs, options)`؛ ويقبل العامل شكلًا ثانيًا
   * بـ`fetch` يتكلم بروتوكول REST نفسه، وتستعمله الاختبارات وحدها لحقن
   * مزوّد وهمي خلف اسم الربط نفسه — لا نموذج حقيقي ولا مفتاح في هذا
   * المستودع أبدًا. */
  AI?: AskAiBinding;
}

/** ربط Workers AI: الدالة `run` كما في الإنتاج، أو `fetch` (الاختبارات). */
export type AskAiBinding =
  | {
      run(
        model: string,
        inputs: Record<string, unknown>,
        options?: Record<string, unknown>,
      ): Promise<unknown>;
    }
  | { fetch(input: Request | string, init?: RequestInit): Promise<Response> };

export const DB_BINDING_NAME = "DB";
export const MEDIA_BINDING_NAME = "MEDIA";
export const BACKUPS_BINDING_NAME = "BACKUPS";

/** Required bindings for the API to operate (health reporting). Accepts the
 * raw binding env or the wrapped RuntimeEnv (DB resolved into a Db). */
export function apiBindingsConfigured(
  env: Pick<Env, "DB" | "MEDIA"> | { DB: unknown; MEDIA: unknown },
): boolean {
  return Boolean(env.DB && env.MEDIA);
}

/** Google OAuth endpoints (fixed, no client-side discovery). */
export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

/** Accepted Google issuer values per OIDC discovery document. */
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;

/** Session lifetimes (M-02 — المرحلة 1، أمر المالك 25/12/2026، قرار 6
 * المعتمد 25/12/2026): 30 يوماً للمستخدم تتجدد بالاستخدام، بحد أقصى
 * 180 يوماً من created_at، و7 أيام لحساب الإدارة بلا تجديد أبداً. كان
 * العمر 7 أيام ثابتة للجميع (أمر ما قبل الإطلاق 4.6 — SYS-80: التعليق
 * القديم «configurable via settings» كان مضللًا — لا إعداد عمر ولا تجديد
 * منزلق موجودين) — رفعه المالك بقراره 6 في أمر المرحلة 1-أ؛ لا ترحيل
 * مطلوب: created_at وexpires_at موجودان والتجديد أمر مشروط واحد في
 * sessionInfo (المدة عند الإنشاء في createSession، والتجديد بفاصل يوم). */
export const SESSION_USER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** حساب الإدارة: 7 أيام بلا تجديد — الخدمة الإدارية ليست استخداماً متجددًا. */
export const SESSION_ADMIN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** الحد الأعلى من لحظة الإنشاء — لا تتجاوزه أي جلسة مهما تجددت بالاستخدام. */
export const SESSION_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
/** فاصل التجديد: لا كتابة في القاعدة إلا إذا زادت expires_at بيوماً على الأقل —
 * في آخر 30 يوماً قبل الحد لا تتكرر الكتابة مع كل فتح. */
export const SESSION_RENEWAL_INTERVAL_MS = 1 * 24 * 60 * 60 * 1000;

/** OAuth flow lifetime: 10 minutes. */
export const OAUTH_FLOW_TTL_MS = 10 * 60 * 1000;

/** Driver reply window (OD07): 30 minutes — engineering default. */
export const DRIVER_RESPONSE_WINDOW_MS = 30 * 60 * 1000;

/** Pickup/delivery baseline waits (OD07): 10 minutes each. */
export const BASELINE_WAIT_MS = 10 * 60 * 1000;

/** Requester confirmation reminder (contract 21 §3.2-5): 24h — operational. */
export const CONFIRMATION_REMINDER_MS = 24 * 60 * 60 * 1000;

/** Evidence expiry reminder suggestion (OD31): 7 days — operational only. */
export const EVIDENCE_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;

/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 3): عتبات الحداثة الأربع
 * للموجة الجديدة (الكونسبت §17.2 / المواصفة 3.2) ثوابت موثقة لا قيم
 * mk_settings (قرار أمر الموجة 5)؛ الحالان القديمان
 * LISTING_FRESHNESS_* ومستهلكهما (api/reminders.ts المحذوف)
 * حُذفا مع السوق القديم في هذه الخطوة. */
/** اليوم 25: تنبيه «أكّد توفر {العنوان} ليبقى ظاهراً.» (§17.2). */
export const MARKET_FRESHNESS_NOTIFY_MS = 25 * 24 * 60 * 60 * 1000;
/** اليوم 30: الحالة «يحتاج تأكيد التوفر» (يبقى ظاهراً للعامة بتنبيه). */
export const MARKET_FRESHNESS_NEEDS_CONFIRM_MS = 30 * 24 * 60 * 60 * 1000;
/** اليوم 55: التنبيه الأخير «سيُخفى بعد 5 أيام إن لم تؤكد توفره.». */
export const MARKET_FRESHNESS_FINAL_NOTIFY_MS = 55 * 24 * 60 * 60 * 1000;
/** اليوم 60: «مخفي لعدم التأكيد» (نفس قيمة OD-11 القائمة). */
export const MARKET_FRESHNESS_HIDE_MS = 60 * 24 * 60 * 60 * 1000;

/** Allowed media content types for upload (market images + driver evidence). */
export const ALLOWED_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Maximum upload size: 5 MB (engineering default). */
export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

/** Maximum media objects per listing draft (spec §5.1: 1..6). */
export const MAX_LISTING_MEDIA = 6;
