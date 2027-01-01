/**
 * Worker test harness — real workerd emulation (Miniflare) over the ONE
 * PostgreSQL target (EX-D20). The `DB` binding carries the same
 * Hyperdrive-style shape production uses (a connectionString); inside
 * workerd the postgres.js `workerd` build connects over cloudflare:sockets —
 * the exact production Hyperdrive code path.
 *
 * Each test FILE gets its own isolated database (created once per file,
 * migrations applied in order); every startWorker() truncates it so each test
 * starts from a clean schema, matching the previous per-instance D1 reset.
 * The PostgreSQL server itself is provided by scripts/pg-test-server.mjs
 * (vitest globalSetup — embedded PostgreSQL, or MICRO_TEST_PG_CONNECTION).
 */

import { build } from "esbuild";
import { Miniflare } from "miniflare";
import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { PgDb, sqlClient } from "../db/pg.ts";
import type { Db } from "../db/db.ts";

export const workerRoot = path.join(import.meta.dirname, "..");
const migrationsDir = path.join(workerRoot, "db", "migrations-pg");

let cachedScript: string | null = null;

async function workerScript(): Promise<string> {
  if (cachedScript !== null) return cachedScript;
  const result = await build({
    entryPoints: [path.join(workerRoot, "index.ts")],
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    // postgres.js ships a dedicated workerd build (cloudflare:sockets) —
    // select it, and keep node:/cloudflare: imports external for workerd
    // (resolved natively under the nodejs_compat compatibility flag).
    conditions: ["workerd"],
    external: ["cloudflare:sockets", "node:*"],
    minify: false,
    write: false,
  });
  cachedScript = result.outputFiles[0].text;
  return cachedScript;
}

export interface GoogleMock {
  /** Set the id_token payload the next token exchange will return. */
  nextPayload: Record<string, unknown> | null;
}

/** The injected Ask Micro MOCK provider (Post-Group 6 continuous completion
 * §5): a plain fetch double behind the optional ASK_PROVIDER service
 * binding — NEVER a real provider; production has no such binding and the
 * honest runtime state stays «not configured». */
export interface AskProviderMock {
  /** Set what the mock answers on the next call (a provider-shaped result). */
  nextResult: { answerText: string; citedFactIds?: string[]; draft?: unknown; neuronsUsed?: number } | null;
  /** When set, the mock fails with this HTTP status (provider failure path). */
  failWithStatus?: number;
  /** Every input the mock received (for scope assertions — §5.1). */
  received: {
    question: string;
    role: string;
    facts: Array<{ id: string; value: string | number | boolean; source: string }>;
  }[];
}

/** مزوّد Workers AI الوهمي لاختبارات «اسأل مايكرو» (أمر المساعد الذكي
 * 31/12/2026): يُحقن خلف اسم الربط نفسه `AI`، ولا يكون نموذجاً حقيقياً أبداً.
 * يتكلم بروتوكول REST نفسه الذي يقبلها العامل: طلب {model, inputs, options}
 * وجواب {result} أو {error}. */
export interface AskAiMock {
  /** ما يعيده المزوّد في النداء التالي (شكل أ أو ب كما يريد الاختبار). */
  nextResult: unknown | null;
  /** نص خطأ يرميه المزوّد في النداء التالي وحده (حصة/شبكة…) بدل النتيجة. */
  throwError?: string | null;
  /** كل نداء وصل المزوّد، بترتيبه. */
  calls: Array<{ model: string; inputs: unknown; options: unknown }>;
}

export interface WorkerInstance {
  origin: string;
  mf: Miniflare;
  googleMock: GoogleMock;
  askProviderMock: AskProviderMock;
  fetch: (pathAndQuery: string, init?: RequestInit) => Promise<Response>;
  close: () => Promise<void>;
}

export interface HarnessOptions {
  bindings?: Record<string, unknown>;
  /** أمر حدود الخطة المجانية (البندان 1 و7): عنوان اتصال بديل لربط DB —
   * يمرّ عبر وسيط العدّ (scripts/perf/countingProxy.mjs) ليُعدّ ما يمرّ على
   * السلك من استعلامات وصفوف؛ حين يغيب يبقى اتصال قاعدة هذا الملف المباشر. */
  dbConnectionString?: string;
  /** Inject the Ask Micro MOCK provider binding (tests only — §5). */
  askProvider?: AskProviderMock;
  /** Inject the MOCK Workers AI binding named `AI` (tests only). */
  ai?: AskAiMock;
}

/* ── Per-file isolated database ─────────────────────────────────────────── */

const fileTag = Math.random().toString(36).slice(2, 10);
let fileDatabaseName: string | null = null;
let fileDb: Db | null = null;
let truncateStatement: string | null = null;

function adminConnectionString(): string {
  const value = process.env.MICRO_TEST_PG_CONNECTION;
  if (!value) {
    throw new Error(
      "MICRO_TEST_PG_CONNECTION is not set — run tests through vitest (the pg-test-server.mjs globalSetup boots an embedded PostgreSQL) or point the variable at an existing server.",
    );
  }
  return value;
}

function databaseUrl(name: string): string {
  const admin = adminConnectionString();
  const withoutDb = admin.replace(/\/[^/]*$/, "");
  return `${withoutDb}/${name}`;
}

async function applyMigrations(db: Db): Promise<void> {
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const sql = readFileSync(path.join(migrationsDir, file), "utf8");
    const statements = sql
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map(statement => statement.trim())
      .filter(statement => statement.length > 0);
    for (const statement of statements) {
      await db.prepare(statement).run();
    }
  }
}

async function ensureFileDatabase(): Promise<Db> {
  if (fileDb !== null && fileDatabaseName !== null) return fileDb;
  const name = `micro_tf_${fileTag}`;
  const admin = postgres(adminConnectionString(), { max: 1 });
  const existing = await admin`select 1 as ok from pg_database where datname = ${name}`;
  if (existing.length === 0) {
    await admin`create database ${admin(name)}`;
  }
  await admin.end();
  fileDatabaseName = name;
  fileDb = new PgDb(sqlClient(databaseUrl(name)));
  await applyMigrations(fileDb);
  // One truncate statement for every public table (identity counters reset).
  const tables = await fileDb
    .prepare("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    .all<{ tablename: string }>();
  truncateStatement = `TRUNCATE TABLE ${tables.results.map(t => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`;
  return fileDb;
}

async function resetFileDatabase(): Promise<void> {
  const db = await ensureFileDatabase();
  if (truncateStatement === null) throw new Error("truncate statement missing");
  await db.prepare(truncateStatement).run();
  // Test posture: the limiter MECHANICS are covered by a dedicated focused
  // test; every other test signs in and browses freely (all requests share
  // one emulated IP, so production defaults would trip mid-suite).
  await db
    .prepare(
      "INSERT INTO network_settings (key, value_json, updated_at, updated_by) VALUES ('rate.limits', ?, 1, 'harness')",
    )
    .bind(
      JSON.stringify({
        submissionsPerDay: 1000,
        imagesPerDay: 1000,
        reportsPerDay: 1000,
        guestReadsPerMinute: 100000,
        /* MK-36 (security-fix order step 2): market-write limiter posture —
         * same free-browsing seed as the rest; the focused mechanics test
         * seeds its own low limit. */
        marketWritesPerMinute: 100000,
        /* أمر ما قبل الإطلاق 3.4 (SYS-13): حد كتابات التوصيل — نفس بذرة
         * التصفح الحر؛ اختبار الميكانيكا المركز يبذر حده المنخفض بنفسه. */
        deliveryWritesPer10Min: 100000,
        authStartsPerMinute: 100000,
      }),
    )
    .run();
}

/** Start the emulated worker with R2 and mocked ASSETS + GOOGLE bindings. */
export async function startWorker(options: HarnessOptions = {}): Promise<WorkerInstance> {
  await resetFileDatabase();
  const script = await workerScript();
  const googleMock: GoogleMock = { nextPayload: null };
  const askMock: AskProviderMock = options.askProvider ?? { nextResult: null, received: [] };
  const aiMock: AskAiMock | null = options.ai ?? null;
  const mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2024-12-01",
    compatibilityFlags: ["nodejs_compat"],
    r2Buckets: ["MEDIA"],
    // Enables directly triggering the worker's `scheduled` export through
    // dispatchFetch("/cdn-cgi/handler/scheduled") — used by reminders tests.
    unsafeTriggerHandlers: true,
    bindings: {
      GOOGLE_CLIENT_ID: "test-client-id",
      GOOGLE_CLIENT_SECRET: "test-client-secret-value",
      DB: { connectionString: options.dbConnectionString ?? databaseUrl(fileDatabaseName ?? "micro_base") },
      ...options.bindings,
    },
    serviceBindings: {
      ASSETS: async (request: Request) => {
        const pathname = new URL(request.url).pathname;
        if (pathname === "/index.html")
          return new Response("<!doctype html><title>Micro</title>", {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        return new Response("not-found", { status: 404 });
      },
      GOOGLE: async (request: Request) => {
        const form = new URLSearchParams(await request.text());
        void form;
        if (googleMock.nextPayload === null) {
          return Response.json({ error: "mock_not_configured" }, { status: 500 });
        }
        const encode = (obj: unknown) =>
          btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
        const idToken = `${encode({ alg: "none" })}.${encode(googleMock.nextPayload)}.synthetic`;
        return Response.json({ id_token: idToken, token_type: "Bearer" });
      },
      /* The Ask Micro MOCK provider — present ONLY when a test passes the
       * askProvider option (the production shape has NO binding: asking
       * stays an honest 501). The mock records every input it receives so
       * tests can prove the scope boundary (§5.1). */
      ...(options.askProvider === undefined
        ? {}
        : {
            ASK_PROVIDER: async (request: Request) => {
              const input = (await request.json()) as {
                question: string;
                role: string;
                facts: Array<{ id: string; value: string | number | boolean; source: string }>;
              };
              askMock.received.push(input);
              if (askMock.failWithStatus !== undefined) {
                return new Response("mock provider failure", { status: askMock.failWithStatus });
              }
              if (askMock.nextResult === null) {
                return Response.json({ error: "mock_not_configured" }, { status: 500 });
              }
              return Response.json(askMock.nextResult);
            },
          }),
      /* أمر «اسأل مايكرو» (31/12/2026): الربط الوهمي `AI` — يوجد فقط حين
       * يمرره الاختبار، وإلا فالمساعد مطفأ كما في الإنتاج بلا ربط. */
      ...(aiMock === null
        ? {}
        : {
            AI: async (request: Request) => {
              const call = (await request.json()) as { model: string; inputs: unknown; options: unknown };
              aiMock.calls.push(call);
              /* بروتوكول REST نفسه: نتيجة خام، أو { success: false, errors }. الخطأ
               * المضبوط يُرمى في النداء التالي وحده ثم يُلغى (فيُختبر الاحتياطي). */
              if (aiMock.throwError) {
                const message = aiMock.throwError;
                aiMock.throwError = null;
                return Response.json({ success: false, errors: [{ code: 1000, message }] }, { status: 500 });
              }
              if (aiMock.nextResult === null) {
                return Response.json(
                  { success: false, errors: [{ code: 1000, message: "mock_not_configured" }] },
                  { status: 500 },
                );
              }
              return Response.json(aiMock.nextResult);
            },
          }),
    },
  });
  const origin = "http://mf.local";
  return {
    mf,
    origin,
    googleMock,
    askProviderMock: askMock,
    // Redirects must surface as responses (the browser would follow them,
    // never the test transport).
    fetch: (pathAndQuery: string, init?: RequestInit): Promise<Response> =>
      mf.dispatchFetch(new URL(pathAndQuery, origin).toString(), {
        redirect: "manual",
        ...init,
      } as never) as unknown as Promise<Response>,
    close: () => mf.dispose(),
  };
}

export interface SignInResult {
  cookieHeader: string;
  identityEmail: string;
}

/** Complete the real OIDC redirect flow against the synthetic Google. */
export async function signInAs(
  worker: WorkerInstance,
  profile: { sub: string; email: string; name?: string },
  returnTo = "/",
): Promise<SignInResult> {
  const startResponse = await worker.fetch(`/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`);
  if (startResponse.status !== 302) {
    throw new Error(`google/start failed: ${startResponse.status} ${await startResponse.text()}`);
  }
  const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1];
  if (!flowCookie) throw new Error("google/start did not set the flow cookie");
  const location = startResponse.headers.get("location") ?? "";
  const params = new URL(location).searchParams;
  const state = params.get("state");
  const nonce = params.get("nonce");
  if (!state || !nonce) throw new Error("google/start missing state/nonce");
  worker.googleMock.nextPayload = {
    iss: "https://accounts.google.com",
    aud: "test-client-id",
    exp: Math.floor(Date.now() / 1000) + 3600,
    nonce,
    sub: profile.sub,
    email: profile.email,
    email_verified: true,
    name: profile.name ?? profile.email,
    picture: null,
  };
  const callbackResponse = await worker.fetch(
    `/api/auth/google/callback?code=test-code&state=${encodeURIComponent(state)}`,
    { headers: { cookie: `micro_flow=${flowCookie}` } },
  );
  if (callbackResponse.status !== 302) {
    throw new Error(`callback failed: ${callbackResponse.status} ${await callbackResponse.text()}`);
  }
  const setCookie = callbackResponse.headers.get("set-cookie");
  const token = /micro_session=([^;]+)/.exec(setCookie ?? "")?.[1];
  if (!token) throw new Error("callback did not set the session cookie");
  return { cookieHeader: `micro_session=${token}`, identityEmail: profile.email };
}

/** Authenticated JSON POST with the API/CSRF headers. Every command POST
 * carries a fresh Idempotency-Key — the same posture as the real network
 * client (apiFetch callers), which never issues a command POST without one
 * (SRV-03: booking creation REQUIRES the key server-side). */
export async function apiPost(
  worker: WorkerInstance,
  cookie: string | null,
  pathAndQuery: string,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  return worker.fetch(pathAndQuery, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      ...(cookie ? { cookie } : {}),
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

/** Authenticated JSON GET. */
export async function apiGet(
  worker: WorkerInstance,
  cookie: string | null,
  pathAndQuery: string,
): Promise<Response> {
  return worker.fetch(pathAndQuery, { headers: cookie ? { cookie } : {} });
}

/**
 * Owner supplement §10.2-7-1 (2026-11-22): grant the per-user Ask consent
 * through the real API so a question is allowed — every test that expects a
 * served answer grants first (asking requires the revocable consent).
 */
export async function grantAskConsent(worker: WorkerInstance, cookie: string): Promise<void> {
  const response = await apiPost(worker, cookie, "/api/ask/consent", {});
  if (response.status !== 201) {
    throw new Error(`ask consent grant failed: ${response.status}`);
  }
}

/**
 * Post-Group 6 W1 (EX-D24): create the caller's single project explicitly
 * through the real API — the honest test posture for every business flow
 * (no implicit workspace creation exists anymore).
 */
export async function createWorkspace(
  worker: WorkerInstance,
  cookie: string,
  displayName = "مشروع الاختبار",
): Promise<string> {
  const response = await apiPost(worker, cookie, "/api/workspaces", { displayName });
  if (response.status !== 201) {
    throw new Error(`workspace creation failed: ${response.status} ${await response.text()}`);
  }
  const body = (await response.json()) as { workspace: { id: string } };
  return body.workspace.id;
}

/** Direct database access for seeding/inspecting state (bypasses the API). */
export async function rawDb(worker: WorkerInstance): Promise<Db> {
  void worker;
  const db = await ensureFileDatabase();
  return db;
}

/** Connection URL of THIS file's isolated database — resolvable before any
 * worker exists (أمر حدود الخطة المجانية: the counting proxy must point at
 * the same database the worker will use). */
export async function fileDatabaseUrl(): Promise<string> {
  await ensureFileDatabase();
  return databaseUrl(fileDatabaseName ?? "micro_base");
}
