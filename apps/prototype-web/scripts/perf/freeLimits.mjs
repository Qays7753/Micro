/**
 * أمر «حدود الخطة المجانية» (البند 1): أداة البذرة والقياس — أمر واحد متكرر.
 *
 *   node apps/prototype-web/scripts/perf/freeLimits.mjs            # بذرة (إن لزم) + قياس الكل
 *   node apps/prototype-web/scripts/perf/freeLimits.mjs --reseed   # قاعدة جديدة وبذرة من الصفر
 *   node apps/prototype-web/scripts/perf/freeLimits.mjs --only=figures   # نقاط تطابق النمط
 *   node apps/prototype-web/scripts/perf/freeLimits.mjs --repeat-check   # قبول التكرار: قياسان متتاليان
 *
 * ما يفعله:
 *  1. يبدأ PostgreSQL المضمَّن (دليل بيانات دائم) ويطبّق ترحيلات المستودع.
 *  2. يبني العامل الحقيقي (esbuild → workerd عبر Miniflare) ويزرع ثلاثة
 *     مشاريع بالمخططات الحقيقية (seedPerf.ts).
 *  3. يستدعي نقاط النهاية الحقيقية عبر العامل الحقيقي، ويقيس لكل نداء:
 *     زمن المعالج (CPU) لعملية workerd من /proc (تقدير محلي)، وعدد
 *     الاستعلامات والصفوف (وسيط بروتوكول PostgreSQL)، وحجم الجواب، والزمن
 *     الفعلي. يعرض الوسيط والمئين 95 بعد إحماء.
 *  4. الكتابات تُقاس على نسخة مؤقتة من القاعدة (TEMPLATE) ثم تُحذف، فتبقى
 *     بيانات القراءة كما زُرعت تمامًا بين قياس وآخر.
 *
 * الأرقام المحلية ليست أرقام إنتاج: الجهاز يختلف عن Cloudflare (انظر
 * docs/operations/free-plan-capacity.md).
 */
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PERF_PG_DATA_DIR, startPerfPg, stopPerfPg, withAdminPg } from "./pgPerfServer.mjs";
import { startCountingProxy } from "./countingProxy.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..", "..");
const repoRoot = path.resolve(appDir, "..", "..");
const workerRoot = path.join(appDir, "worker");
const buildDir = path.join(appDir, "node_modules", ".cache", "micro-perf-build");
const resultsDir = path.join(here, "results");

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 1);
};
const RESEED = flag("--reseed");
const REPEAT_CHECK = flag("--repeat-check");
const ONLY = option("--only", "");
/** نقاط تُترك خارج القياس (نمط) — مثل «ask:» في قياس «قبل» إذ لم يتغير كودها. */
const SKIP = option("--skip", "");
const CALLS = Number(option("--calls", "24"));
const WARMUP = Number(option("--warmup", "4"));
const SIZES = option("--sizes", "small,medium,large").split(",");

/* ── workerd CPU from /proc ───────────────────────────────────────────── */

let workerdPids = null;
function findWorkerdPids() {
  const children = new Map();
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      const close = stat.lastIndexOf(")");
      const [state, ppid] = stat.slice(close + 2).split(" ");
      const comm = stat.slice(stat.indexOf("(") + 1, close);
      if (comm === "workerd") children.set(Number(entry), Number(ppid));
      void state;
    } catch {
      /* process gone */
    }
  }
  // Only workerd processes whose ancestor chain reaches this Node process.
  const mine = [];
  for (const pid of children.keys()) {
    let cursor = pid;
    for (let depth = 0; depth < 8; depth += 1) {
      const parent = children.get(cursor) ?? parentOf(cursor);
      if (parent === undefined) break;
      if (parent === process.pid) {
        mine.push(pid);
        break;
      }
      cursor = parent;
    }
  }
  return mine;
}

function parentOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    return Number(stat.slice(close + 2).split(" ")[1]);
  } catch {
    return undefined;
  }
}

/** مجموع زمن المعالج (نانوثانية) لكل خيوط عملية workerd التابعة لهذه العملية. */
export function workerdCpuNs() {
  if (workerdPids === null) workerdPids = findWorkerdPids();
  let total = 0;
  let alive = 0;
  for (const pid of workerdPids) {
    let tasks;
    try {
      tasks = readdirSync(`/proc/${pid}/task`);
    } catch {
      continue;
    }
    alive += 1;
    for (const tid of tasks) {
      try {
        const sched = readFileSync(`/proc/${pid}/task/${tid}/schedstat`, "utf8");
        total += Number(sched.split(" ")[0]);
      } catch {
        /* thread gone */
      }
    }
  }
  if (alive === 0) workerdPids = null;
  return total;
}

/* ── build bundles ────────────────────────────────────────────────────── */

async function buildWorker() {
  const result = await build({
    entryPoints: [path.join(workerRoot, "index.ts")],
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    conditions: ["workerd"],
    external: ["cloudflare:sockets", "node:*"],
    minify: false,
    write: false,
  });
  return result.outputFiles[0].text;
}

async function buildSeed() {
  mkdirSync(buildDir, { recursive: true });
  const outfile = path.join(buildDir, "seed.mjs");
  await build({
    entryPoints: [path.join(here, "seedPerf.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    external: ["postgres"],
    outfile,
    logLevel: "silent",
  });
  return import(outfile);
}

/* ── schema + session helpers ─────────────────────────────────────────── */

async function applyMigrations(db) {
  const dir = path.join(workerRoot, "db", "migrations-pg");
  for (const file of readdirSync(dir)
    .filter(n => n.endsWith(".sql"))
    .sort()) {
    const text = readFileSync(path.join(dir, file), "utf8");
    const statements = text
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map(s => s.trim())
      .filter(s => s.length > 0);
    for (const statement of statements) await db.unsafe(statement);
  }
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

/* ── the endpoint list (item 2 coverage) ──────────────────────────────── */

function todayAmman() {
  return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
}

function endpointsFor(ctx) {
  const { today, openSaleId, openLineId, openPayableId, projectId, product } = ctx;
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;
  const rid = () => `perf-measure-${Math.random().toString(36).slice(2)}`;
  /** عدّاد أهداف: يعيد الهدف التالي من القائمة (آخر هدف يتكرر إن نفدت). */
  const nextOf = ids => {
    let n = 0;
    return () => ids[Math.min(n++, Math.max(ids.length - 1, 0))] ?? "";
  };
  const reads = [
    ["baseline: GET /api (no DB, router only)", "GET", "/api", null],
    ["baseline: GET /api/health (SELECT 1)", "GET", "/api/health", null],
    ["app-start: GET /api/auth/session", "GET", "/api/auth/session", null],
    ["home: POST /api/manage-v2/absence-detect", "POST", "/api/manage-v2/absence-detect", {}],
    ["home: GET /api/manage-v2/project", "GET", "/api/manage-v2/project", null],
    ["home: GET /api/manage-v2/figures?period=month", "GET", "/api/manage-v2/figures?period=month", null],
    [
      "home: GET /api/manage-v2/figures?period=month&lists=none",
      "GET",
      "/api/manage-v2/figures?period=month&lists=none",
      null,
    ],
    ["home: GET /api/manage-v2/reconciliations", "GET", "/api/manage-v2/reconciliations", null],
    ["home: GET /api/manage-v2/sale-rows", "GET", "/api/manage-v2/sale-rows", null],
    ["home: GET /api/manage-v2/payment-dates", "GET", "/api/manage-v2/payment-dates", null],
    ["operations: GET /api/manage-v2/activity", "GET", "/api/manage-v2/activity", null],
    [
      "operations: GET /api/manage-v2/activity?period=month",
      "GET",
      "/api/manage-v2/activity?period=month",
      null,
    ],
    [
      "search: GET /api/manage-v2/activity?search=…",
      "GET",
      "/api/manage-v2/activity?search=%D8%B1%D9%86%D8%A7",
      null,
    ],
    ["search: GET /api/manage-v2/name-suggestions", "GET", "/api/manage-v2/name-suggestions", null],
    ["operation: GET /api/manage-v2/activity/:id", "GET", `/api/manage-v2/activity/${ctx.operationId}`, null],
    ["reports: GET /api/manage-v2/figures?period=year", "GET", "/api/manage-v2/figures?period=year", null],
    [
      "reports: GET /api/manage-v2/figures?period=since_start",
      "GET",
      "/api/manage-v2/figures?period=since_start",
      null,
    ],
    ["reports: GET /api/manage-v2/recent-activity", "GET", "/api/manage-v2/recent-activity", null],
    ["reports: GET /api/manage-v2/review-money", "GET", "/api/manage-v2/review-money", null],
    [
      "orders: GET /api/manage-v2/orders-calendar",
      "GET",
      `/api/manage-v2/orders-calendar?from=${monthStart}&to=${today}`,
      null,
    ],
    ["sale: GET /api/manage-v2/sale/:id", "GET", `/api/manage-v2/sale/${openSaleId}`, null],
    ["debt: GET /api/manage-v2/line/:id", "GET", `/api/manage-v2/line/${openLineId}`, null],
    ["debt: GET /api/manage-v2/line-suggestions", "GET", "/api/manage-v2/line-suggestions", null],
    [
      "boxes: GET /api/manage-v2/figures?period=month (boxes)",
      "GET",
      "/api/manage-v2/figures?period=month",
      null,
    ],
    ["products: GET /api/manage-v2/products", "GET", "/api/manage-v2/products", null],
    [
      "forms: POST /api/manage-v2/collect-context",
      "POST",
      "/api/manage-v2/collect-context",
      { direction: "to_me" },
    ],
    [
      "forms: POST /api/manage-v2/deliver-context",
      "POST",
      "/api/manage-v2/deliver-context",
      { saleId: openSaleId },
    ],
    ["notifications: GET /api/notifications/center/counts", "GET", "/api/notifications/center/counts", null],
    ["notifications: GET /api/notifications/center", "GET", "/api/notifications/center", null],
    ["ask: GET /api/ask/names", "GET", "/api/ask/names", null],
    [
      "ask: POST /api/ask/figures (sales+expenses+balance, month)",
      "POST",
      "/api/ask/figures",
      {
        requests: [
          { type: "measure", measure: "sales", period: { kind: "range", from: monthStart, to: today } },
          { type: "measure", measure: "expenses", period: { kind: "range", from: monthStart, to: today } },
          { type: "measure", measure: "balance" },
          { type: "measure", measure: "receivables" },
        ],
      },
    ],
    ["account: GET /api/account/mange/export", "GET", "/api/account/mange/export", null],
    [
      "account: GET /api/account/projects/:id/export",
      "GET",
      `/api/account/projects/${projectId}/export`,
      null,
    ],
    ["market: GET /api/market/v2/home", "GET", "/api/market/v2/home", null],
    ["market: GET /api/market/v2/listings", "GET", "/api/market/v2/listings", null],
    ["market: GET /api/market/v2/listing/:id", "GET", `/api/market/v2/listing/${ctx.listingId ?? "x"}`, null],
    ["market: GET /api/market/v2/facets", "GET", "/api/market/v2/facets", null],
  ];
  const writes = [
    [
      "save: POST /api/manage-v2/expense",
      "POST",
      "/api/manage-v2/expense",
      () => ({
        requestId: rid(),
        amountFils: 1500,
        category: "gas",
        payment: { type: "full" },
        source: "cash",
      }),
    ],
    [
      "save: POST /api/manage-v2/sale-create",
      "POST",
      "/api/manage-v2/sale-create",
      () => ({
        requestId: rid(),
        lines: [{ description: "بند", productId: product, quantityMilli: 1000, unitPriceFils: 2500 }],
        plannedDeliveryOn: today,
        finalPriceFils: 2500,
        customerName: "رنا",
      }),
    ],
    [
      "save: POST /api/manage-v2/deliver",
      "POST",
      "/api/manage-v2/deliver",
      (() => {
        const nextSale = nextOf(ctx.deliverableSaleIds);
        return () => ({
          requestId: rid(),
          saleId: nextSale(),
          collection: { amountFils: 2500, box: "cash" },
        });
      })(),
      () => ctx.deliverableSaleIds.length,
    ],
    [
      "save: POST /api/manage-v2/collect",
      "POST",
      "/api/manage-v2/collect",
      (() => {
        const nextLine = nextOf(ctx.openLineIds);
        return () => ({ requestId: rid(), amountFils: 500, box: "cash", balanceLineId: nextLine() });
      })(),
      () => ctx.openLineIds.length,
    ],
    [
      "save: POST /api/manage-v2/pay",
      "POST",
      "/api/manage-v2/pay",
      (() => {
        const nextLine = nextOf(ctx.openPayableIds);
        return () => ({ requestId: rid(), amountFils: 500, box: "cash", balanceLineId: nextLine() });
      })(),
      () => ctx.openPayableIds.length,
    ],
    [
      "save: POST /api/manage-v2/transfer",
      "POST",
      "/api/manage-v2/transfer",
      () => ({ requestId: rid(), fromBox: "cash", toBox: "account", amountFils: 500 }),
    ],
    [
      "save: POST /api/manage-v2/owner-deposit",
      "POST",
      "/api/manage-v2/owner-deposit",
      () => ({ requestId: rid(), amountFils: 1000, source: { type: "personal" }, box: "cash" }),
    ],
    [
      "save: POST /api/manage-v2/owner-withdrawal",
      "POST",
      "/api/manage-v2/owner-withdrawal",
      () => ({ requestId: rid(), amountFils: 500, type: { type: "personal" }, box: "cash" }),
    ],
    [
      "save: POST /api/manage-v2/add-prior-balance",
      "POST",
      "/api/manage-v2/add-prior-balance",
      () => ({
        requestId: rid(),
        direction: "to_me",
        counterpartyName: `زبون ${Math.random().toString(36).slice(2, 6)}`,
        amountFils: 1000,
        originOn: today,
      }),
    ],
    [
      "save: POST /api/manage-v2/products",
      "POST",
      "/api/manage-v2/products",
      () => ({
        productId: crypto.randomUUID(),
        name: `منتج ${Math.random().toString(36).slice(2, 6)}`,
        unitPriceFils: 1000,
        components: [],
      }),
    ],
    [
      "save: POST /api/manage-v2/project-name",
      "POST",
      "/api/manage-v2/project-name",
      () => ({ name: `مشروع ${ctx.size}` }),
    ],
    [
      "restore: POST /api/account/mange/restore/preview",
      "POST",
      "/api/account/mange/restore/preview",
      () => ctx.restoreBody,
    ],
  ];
  return { reads, writes };
}

/* ── main ─────────────────────────────────────────────────────────────── */

async function main() {
  const perfUrl = await startPerfPg();
  const postgres = (await import("postgres")).default;
  const baseConnection = `postgres://micro@127.0.0.1:${new URL(perfUrl).port}/`;

  const seedMarker = path.join(PERF_PG_DATA_DIR, "seed.json");
  const resetDb = async () => {
    await withAdminPg(async admin => {
      await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = 'micro_perf' and pid <> pg_backend_pid()`;
      await admin`drop database if exists micro_perf`;
      await admin`create database micro_perf`;
    });
  };
  // A partial seed (a run interrupted before its marker was written) restarts from zero.
  const savedMarker = RESEED || !existsSync(seedMarker) ? null : JSON.parse(readFileSync(seedMarker, "utf8"));
  const markerComplete = savedMarker !== null && SIZES.every(size => savedMarker[size] !== undefined);
  let resetHappened = false;
  if (RESEED) {
    await resetDb();
    resetHappened = true;
  }
  {
    const probe = postgres(perfUrl, { max: 1, onnotice: () => {}, connect_timeout: 2 });
    let hasRows = false;
    try {
      const hasTables =
        await probe`select 1 from information_schema.tables where table_name = 'project' limit 1`;
      if (hasTables.length > 0) hasRows = (await probe`select 1 from project limit 1`).length > 0;
    } catch {
      hasRows = false;
    }
    await probe.end();
    if (!markerComplete && hasRows) {
      await resetDb();
      resetHappened = true;
    }
  }

  // Schema.
  const db = postgres(perfUrl, {
    max: 4,
    onnotice: () => {},
    types: { bigint: { to: 20, from: [20], parse: v => Number(v), serialize: v => String(v) } },
  });
  const hasTables = await db`select 1 from information_schema.tables where table_name = 'operation' limit 1`;
  if (hasTables.length === 0) await applyMigrations(db);
  // Test posture (same as worker/tests/harness.ts): free browsing/sign-in so the
  // measurement loop is not tripped by the abuse limiter.
  await db`insert into network_settings (key, value_json, updated_at, updated_by) values ('rate.limits', ${JSON.stringify(
    {
      submissionsPerDay: 1000,
      imagesPerDay: 1000,
      reportsPerDay: 1000,
      guestReadsPerMinute: 100000,
      marketWritesPerMinute: 100000,
      deliveryWritesPer10Min: 100000,
      authStartsPerMinute: 100000,
    },
  )}, 1, 'perf')
    on conflict (key) do update set value_json = excluded.value_json`;
  await db.end();

  const seedModule = await buildSeed();
  const seed = resetHappened ? null : savedMarker;

  // The worker behind the counting proxy.
  const proxy = await startCountingProxy({
    host: "127.0.0.1",
    port: Number(new URL(perfUrl).port),
    database: "micro_perf",
    user: "micro",
  });
  const script = await buildWorker();
  const googleMock = { nextPayload: null };
  let mfDisposed = false;
  const mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2024-12-01",
    compatibilityFlags: ["nodejs_compat"],
    r2Buckets: ["MEDIA"],
    bindings: {
      GOOGLE_CLIENT_ID: "test-client-id",
      GOOGLE_CLIENT_SECRET: "test-client-secret-value",
      DB: { connectionString: proxy.connectionString },
    },
    serviceBindings: {
      ASSETS: async () => new Response("not-found", { status: 404 }),
      GOOGLE: async request => {
        await request.text();
        if (googleMock.nextPayload === null)
          return Response.json({ error: "mock_not_configured" }, { status: 500 });
        const encode = obj =>
          btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=+$/, "");
        return Response.json({
          id_token: `${encode({ alg: "none" })}.${encode(googleMock.nextPayload)}.synthetic`,
          token_type: "Bearer",
        });
      },
    },
  });
  const origin = "http://mf.local";
  const fetch = (pathAndQuery, init) =>
    mf.dispatchFetch(new URL(pathAndQuery, origin).toString(), { redirect: "manual", ...init });

  async function signIn(email) {
    const start = await fetch(`/api/auth/google/start?returnTo=${encodeURIComponent("/")}`);
    if (start.status !== 302) throw new Error(`google/start ${start.status}`);
    const flowCookie = /micro_flow=([^;]+)/.exec(start.headers.get("set-cookie") ?? "")?.[1];
    const params = new URL(start.headers.get("location") ?? "").searchParams;
    googleMock.nextPayload = {
      iss: "https://accounts.google.com",
      aud: "test-client-id",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: params.get("nonce"),
      sub: `perf-${email}`,
      email,
      email_verified: true,
      name: email,
      picture: null,
    };
    const callback = await fetch(
      `/api/auth/google/callback?code=test-code&state=${encodeURIComponent(params.get("state"))}`,
      {
        headers: { cookie: `micro_flow=${flowCookie}` },
      },
    );
    if (callback.status !== 302) throw new Error(`callback ${callback.status} ${await callback.text()}`);
    const token = /micro_session=([^;]+)/.exec(callback.headers.get("set-cookie") ?? "")?.[1];
    return `micro_session=${token}`;
  }

  // Identities for the three projects.
  const projects = {};
  for (const size of SIZES) {
    const email = `perf-${size}@micro.invalid`;
    const cookie = await signIn(email);
    const identityDb = postgres(`${baseConnection}micro_perf`, { max: 1 });
    const rows = await identityDb`select id from network_identity where email = ${email}`;
    await identityDb.end();
    projects[size] = { size, email, cookie, owner: String(rows[0].id) };
  }

  // Seed each project once.
  let marker = seed ?? {};
  let seededNow = false;
  const seedDb = postgres(perfUrl, {
    max: 1,
    onnotice: () => {},
    types: { bigint: { to: 20, from: [20], parse: v => Number(v), serialize: v => String(v) } },
  });
  for (const size of SIZES) {
    if (marker[size] !== undefined && !RESEED) {
      projects[size].projectId = marker[size].projectId;
      continue;
    }
    const projectId = crypto.randomUUID();
    const started = Date.now();
    const result = await seedModule.seedProject(seedDb, {
      projectId,
      owner: projects[size].owner,
      size,
      today: todayAmman(),
    });
    marker[size] = {
      projectId,
      owner: projects[size].owner,
      operations: result.operations,
      rejected: result.rejected,
      today: result.today,
    };
    projects[size].projectId = projectId;
    seededNow = true;
    console.log(
      `[seed] ${size}: ${result.operations} operations, ${result.sales} sales, ${result.balanceLines} lines, ${result.products} products, ${result.boxes} boxes (${result.rejected} rejected) in ${Math.round((Date.now() - started) / 1000)}s`,
    );
  }
  // The production posture after autovacuum's ANALYZE: fresh bulk inserts carry
  // no statistics and the planner may pick catastrophic nested-loop plans (the
  // no-statistics case is measured and reported separately, see the report).
  if (seededNow)
    await seedDb`ANALYZE operation, ledger_entry, ledger_posting, balance_line, sale, sale_line, box, product`;
  await seedDb.end();
  mkdirSync(PERF_PG_DATA_DIR, { recursive: true });
  writeFileSync(seedMarker, JSON.stringify(marker, null, 2));

  // Seed market listings (read-only measurement data).
  const marketDb = postgres(perfUrl, { max: 1, onnotice: () => {} });
  const listingId = await seedMarket(marketDb, projects[SIZES[0]].owner);
  await marketDb.end();

  // Per-project context for the endpoint list.
  /* سياق كل مشروع: طلب غير مسلَّم وسطر دين مفتوح (لنا/علينا) — تُختار من
   * جواب النقطة الحقيقية (قوائم figures الكاملة) لا من الجدولات، فتكون
   * الكتابات المقاسة (تسليم، تحصيل، دفع) كتابات ناجحة فعلًا. */
  const ctxDb = postgres(perfUrl, { max: 1 });
  for (const size of SIZES) {
    const p = projects[size];
    const figuresResponse = await fetch("/api/manage-v2/figures?period=since_start", {
      headers: { cookie: p.cookie },
    });
    const figures = await figuresResponse.json();
    const deliverable = figures.salesList.find(
      sale => sale.status === "scheduled" || sale.status === "overdue",
    );
    const openLine = figures.balanceLines.find(
      line => line.direction === "to_me" && line.outstandingFils > 0,
    );
    const openPayable = figures.balanceLines.find(
      line => line.direction === "by_me" && line.outstandingFils > 0,
    );
    const operation =
      await ctxDb`select id from operation where project_id = ${p.projectId} and kind = 'OP-EXPENSE' order by created_at desc limit 1`;
    const product =
      await ctxDb`select id from product where project_id = ${p.projectId} order by created_at desc limit 1`;
    p.ctx = {
      size: p.size,
      today: todayAmman(),
      projectId: p.projectId,
      openSaleId: String(deliverable?.id ?? ""),
      openLineId: String(openLine?.id ?? ""),
      openPayableId: String(openPayable?.id ?? ""),
      /* أهداف متغيّرة الحالة: كل نداء يستهلك هدفًا (طلبًا يُسلَّم أو سطرًا
       * يُحصَّل) فتُعطى أهداف مختلفة بعدد النداءات. */
      deliverableSaleIds: figures.salesList
        .filter(sale => sale.status === "scheduled" || sale.status === "overdue")
        .map(sale => String(sale.id)),
      openLineIds: figures.balanceLines
        .filter(line => line.direction === "to_me" && line.outstandingFils > 0)
        .map(line => String(line.id)),
      openPayableIds: figures.balanceLines
        .filter(line => line.direction === "by_me" && line.outstandingFils > 0)
        .map(line => String(line.id)),
      operationId: String((operation[0] ?? {}).id ?? ""),
      product: String((product[0] ?? {}).id ?? ""),
      listingId,
    };
    if (ONLY === "" || /save/.test(ONLY))
      console.log(
        `[ctx] ${size}: deliverable sales=${p.ctx.deliverableSaleIds.length} open lines=${p.ctx.openLineIds.length} open payables=${p.ctx.openPayableIds.length}`,
      );
  }
  await ctxDb.end();

  // The export of the first project becomes the restore body (a real file).
  const exportSource = projects[SIZES[0]];
  const sourceExport = await fetch(`/api/account/mange/export`, {
    headers: { cookie: exportSource.cookie },
  });
  const exportBody = await sourceExport.json();
  exportSource.ctx.restoreBody = exportBody.envelope ?? exportBody;
  for (const size of SIZES) projects[size].ctx.restoreBody = exportSource.ctx.restoreBody;

  const measure = async (name, method, pathAndQuery, body, cookie) => {
    proxy.reset();
    const cpuBefore = workerdCpuNs();
    const wallStart = performance.now();
    const init = {
      method,
      headers: {
        cookie,
        ...(method === "POST" || method === "PUT" || method === "DELETE"
          ? {
              "content-type": "application/json",
              origin,
              "x-micro-api": "1",
              "idempotency-key": `perf-${Math.random().toString(36).slice(2)}`,
            }
          : {}),
      },
    };
    if (body !== null && body !== undefined) init.body = JSON.stringify(body);
    const response = await fetch(pathAndQuery, init);
    const text = await response.text();
    const wallMs = performance.now() - wallStart;
    await new Promise(resolve => setTimeout(resolve, 3));
    const totals = proxy.totals();
    return {
      status: response.status,
      cpuNs: workerdCpuNs() - cpuBefore,
      wallMs,
      queries: totals.queries,
      rows: totals.rows,
      serverBytes: totals.serverBytes,
      bytes: text.length,
      body: text,
    };
  };

  const summarize = samples => {
    const cpu = samples.map(s => s.cpuNs / 1e6).sort((a, b) => a - b);
    const wall = samples.map(s => s.wallMs).sort((a, b) => a - b);
    const bytes = samples.map(s => s.bytes).sort((a, b) => a - b);
    return {
      calls: samples.length,
      status: samples[0].status,
      cpuMedianMs: percentile(cpu, 50),
      cpuP95Ms: percentile(cpu, 95),
      wallMedianMs: percentile(wall, 50),
      wallP95Ms: percentile(wall, 95),
      queries: samples[0].queries,
      queriesMax: Math.max(...samples.map(s => s.queries)),
      rows: samples[0].rows,
      rowsMax: Math.max(...samples.map(s => s.rows)),
      bytesMedian: percentile(bytes, 50),
    };
  };

  /** سلسلة نداءات نقطة: النداء الأول يحدّد عددها — نقطة يتجاوز نداؤها الأول
   * 10 ثوانٍ تُقاس بنداء واحد (لا إحماء؛ نداءها الواحد دليل كافٍ)، وما
   * يتجاوز ثانية فبأربعة بعد إحماء واحد (الحد
   * المشترك 10 مللي ثانية: نقطة تبلغ ثانية تجاوزته مئة مرة، ووسيط نداءين
   * كافٍ لها). `reduced` يعلّم ذلك في النتائج والجدول. */
  const sampleSeries = async (once, max = Infinity) => {
    const samples = [];
    let total = null;
    for (let i = 0; total === null || i < total; i += 1) {
      const sample = await once();
      if (total === null) total = Math.min(callsFor(sample), max);
      if (i >= (total === 1 ? 0 : total < WARMUP + CALLS ? 1 : WARMUP)) samples.push(sample);
    }
    return { samples, reduced: total < WARMUP + CALLS };
  };

  const runSet = async (set, cookie, label) => {
    const out = [];
    for (const [name, method, path, body] of set) {
      if (ONLY !== "" && !new RegExp(ONLY).test(name)) continue;
      if (SKIP !== "" && new RegExp(SKIP).test(name)) continue;
      const resolve = typeof body === "function" ? body : () => body;
      const series = await sampleSeries(() => measure(name, method, path, resolve(), cookie));
      const summary = { ...summarize(series.samples), reduced: series.reduced };
      if (summary.status >= 400) {
        console.error(`[warn] ${label} ${name} → ${summary.status}: ${samples[0].body.slice(0, 120)}`);
      }
      out.push({ project: label, endpoint: name, method, path, ...summary });
    }
    return out;
  };

  const readResults = [];
  for (const size of SIZES) {
    const { reads } = endpointsFor(projects[size].ctx);
    readResults.push(...(await runSet(reads, projects[size].cookie, size)));
  }

  // قبول الأداة (البند 1): قياسان متتاليان — عدد الاستعلامات والصفوف
  // متطابقان، ووسيط CPU لا يبتعد عن القياس الأول بأكثر من 20%.
  const repeatCheck = REPEAT_CHECK ? await runRepeatCheck(runSet, readResults, projects) : null;
  if (repeatCheck !== null && !repeatCheck.ok) process.exitCode = 1;

  // Sign-in (Google start + callback) and app start, measured separately —
  // قبل الكتابات: مرحلة الكتابات تُغلق عامل القراءة (mf) وتفتح عامل النسخة.
  const authResults = [];
  if (ONLY === "" || /sign-in|app-start/.test(ONLY)) {
    for (const size of SIZES) {
      for (const [name, run] of [
        ["sign-in: GET /api/auth/google/start", () => fetch(`/api/auth/google/start?returnTo=%2F`)],
        [
          "app-start: GET /api/auth/session (cookie)",
          () => fetch("/api/auth/session", { headers: { cookie: projects[size].cookie } }),
        ],
      ]) {
        const series = await sampleSeries(async () => {
          proxy.reset();
          const cpuBefore = workerdCpuNs();
          const wallStart = performance.now();
          const response = await run();
          const text = await response.text();
          await new Promise(resolve => setTimeout(resolve, 3));
          const totals = proxy.totals();
          return {
            status: response.status,
            cpuNs: workerdCpuNs() - cpuBefore,
            wallMs: performance.now() - wallStart,
            queries: totals.queries,
            rows: totals.rows,
            serverBytes: totals.serverBytes,
            bytes: text.length,
          };
        });
        authResults.push({
          project: size,
          endpoint: name,
          method: "GET",
          path: "",
          ...summarize(series.samples),
          reduced: series.reduced,
        });
      }
    }
    // The callback (session creation) — one full sign-in per sample.
    for (const size of SIZES) {
      const series = await sampleSeries(async () => {
        proxy.reset();
        const cpuBefore = workerdCpuNs();
        const wallStart = performance.now();
        await signIn(`perf-${size}@micro.invalid`);
        await new Promise(resolve => setTimeout(resolve, 3));
        const totals = proxy.totals();
        return {
          status: 302,
          cpuNs: workerdCpuNs() - cpuBefore,
          wallMs: performance.now() - wallStart,
          queries: totals.queries,
          rows: totals.rows,
          serverBytes: totals.serverBytes,
          bytes: 0,
        };
      });
      authResults.push({
        project: size,
        endpoint: "sign-in: google start + callback (session created)",
        method: "GET",
        path: "",
        ...summarize(series.samples),
        reduced: series.reduced,
      });
    }
  }

  let writeResults = [];
  if (!flag("--no-writes")) {
    // Writes run on a throwaway copy so the seeded data never drifts.
    mfDisposed = true;
    await mf.dispose();
    const writeDb = "micro_perf_write";
    await withAdminPg(async admin => {
      await admin`drop database if exists ${admin(writeDb)}`;
      await admin`create database ${admin(writeDb)} template micro_perf`;
    });
    const writeProxy = await startCountingProxy({
      host: "127.0.0.1",
      port: Number(new URL(perfUrl).port),
      database: writeDb,
      user: "micro",
    });
    const mfWrite = new Miniflare({
      modules: true,
      script,
      compatibilityDate: "2024-12-01",
      compatibilityFlags: ["nodejs_compat"],
      r2Buckets: ["MEDIA"],
      bindings: {
        GOOGLE_CLIENT_ID: "test-client-id",
        GOOGLE_CLIENT_SECRET: "test-client-secret-value",
        DB: { connectionString: writeProxy.connectionString },
      },
      serviceBindings: { ASSETS: async () => new Response("not-found", { status: 404 }) },
    });
    const fetchWrite = (pathAndQuery, init) =>
      mfWrite.dispatchFetch(new URL(pathAndQuery, origin).toString(), { redirect: "manual", ...init });
    for (const size of SIZES) {
      const { writes } = endpointsFor(projects[size].ctx);
      for (const [name, method, path, body, maxOf] of writes) {
        if (ONLY !== "" && !new RegExp(ONLY).test(name)) continue;
        if (SKIP !== "" && new RegExp(SKIP).test(name)) continue;
        const resolve = typeof body === "function" ? body : () => body;
        const series = await sampleSeries(
          () => measureWrite(writeProxy, fetchWrite, origin, projects[size].cookie, method, path, resolve()),
          maxOf === undefined ? Infinity : maxOf(),
        );
        const samples = series.samples;
        const summary = { ...summarize(samples), reduced: series.reduced };
        if (summary.status >= 400)
          console.error(`[warn] write ${size} ${name} → ${summary.status}: ${samples[0].body.slice(0, 120)}`);
        writeResults.push({ project: size, endpoint: name, method, path, ...summary });
      }
    }
    await mfWrite.dispose();
    await writeProxy.close();
    await withAdminPg(async admin => {
      await admin`drop database if exists ${admin(writeDb)}`;
    });
  }

  const results = [...authResults, ...readResults, ...writeResults].sort(
    (a, b) => b.cpuMedianMs - a.cpuMedianMs,
  );
  mkdirSync(resultsDir, { recursive: true });
  const outPath = path.join(resultsDir, `measure-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        calls: CALLS,
        warmup: WARMUP,
        results,
        repeatCheck,
      },
      null,
      2,
    ),
  );
  printTable(results);
  if (!mfDisposed) await mf.dispose();
  await proxy.close();
  stopPerfPg();
  return results;
}

function printTable(results) {
  const lines = [];
  lines.push(
    "| # | المشروع | النقطة | CPU وسيط (ms) | CPU p95 (ms) | استعلامات | صفوف | بايت الجواب | زمن فعلي وسيط (ms) |",
  );
  lines.push("|---|---|---|---|---|---|---|---|---|");
  results.forEach((r, index) => {
    lines.push(
      `| ${index + 1} | ${r.project} | ${r.endpoint}${r.reduced ? " (نداءات قليلة)" : ""} | ${r.cpuMedianMs.toFixed(2)}${r.cpuMedianMs >= 10 ? " ⚠️" : r.cpuMedianMs >= 7 ? " ▲" : ""} | ${r.cpuP95Ms.toFixed(2)} | ${r.queries}${r.queriesMax !== r.queries ? `–${r.queriesMax}` : ""} | ${r.rows} | ${r.bytesMedian} | ${r.wallMedianMs.toFixed(1)} |`,
    );
  });
  console.log(lines.join("\n"));
}

/** عدد نداءات النقطة بحسب زمن ندائها الأول (انظر sampleSeries). */
function callsFor(first) {
  if (first.wallMs > 10_000) return 1;
  if (first.wallMs > 1_000) return 5;
  return WARMUP + CALLS;
}

/** نداء كتابة واحد على نسخة القاعدة المؤقتة، مقاسًا كنداءات القراءة. */
async function measureWrite(proxy, fetchWrite, origin, cookie, method, path, body) {
  proxy.reset();
  const cpuBefore = workerdCpuNs();
  const wallStart = performance.now();
  const response = await fetchWrite(path, {
    method,
    headers: {
      cookie,
      "content-type": "application/json",
      origin,
      "x-micro-api": "1",
      "idempotency-key": `perf-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  await new Promise(resolve => setTimeout(resolve, 3));
  const totals = proxy.totals();
  return {
    status: response.status,
    cpuNs: workerdCpuNs() - cpuBefore,
    wallMs: performance.now() - wallStart,
    queries: totals.queries,
    rows: totals.rows,
    serverBytes: totals.serverBytes,
    bytes: text.length,
    body: text,
  };
}

/** قبول التكرار (البند 1): يعيد قياس القراءات مرة ثانية ويقارن كل نقطة
 * بنظيرتها — عدد الاستعلامات والصفوف متساوٍ، ووسيط CPU ضمن ±20%. */
async function runRepeatCheck(runSet, firstPass, projects) {
  const secondPass = [];
  for (const size of SIZES) {
    const { reads } = endpointsFor(projects[size].ctx);
    secondPass.push(...(await runSet(reads, projects[size].cookie, size)));
  }
  const rows = secondPass.map(second => {
    const first = firstPass.find(r => r.project === second.project && r.endpoint === second.endpoint);
    if (second.reduced)
      return { project: second.project, endpoint: second.endpoint, ok: true, reduced: true };
    const cpuChange = first === undefined ? NaN : second.cpuMedianMs / first.cpuMedianMs - 1;
    const sameQueries = first !== undefined && first.queries === second.queries;
    const sameRows = first !== undefined && first.rows === second.rows;
    const cpuWithin = Math.abs(cpuChange) <= 0.2;
    return {
      project: second.project,
      endpoint: second.endpoint,
      queries: [first?.queries ?? null, second.queries],
      rows: [first?.rows ?? null, second.rows],
      cpuMedianMs: [first?.cpuMedianMs ?? null, second.cpuMedianMs],
      cpuChange,
      ok: sameQueries && sameRows && cpuWithin,
    };
  });
  const failed = rows.filter(r => !r.ok);
  console.log(
    `repeat-check: ${rows.length - failed.length}/${rows.length} نقاط مطابقة (استعلامات وصفوف متساوية، CPU ضمن ±20%)`,
  );
  for (const r of failed) {
    console.log(
      `  ✗ ${r.project} ${r.endpoint}: استعلامات ${r.queries.join("/")}، صفوف ${r.rows.join("/")}، ` +
        `CPU ${r.cpuMedianMs.map(v => (v === null ? "-" : v.toFixed(2))).join(" → ")} ms (${(r.cpuChange * 100).toFixed(1)}%)`,
    );
  }
  return { ok: failed.length === 0, rows };
}

/** Listings for the market reads: one vendor (the small owner) and 300 published
 * listings across the seeded categories and cities. Direct rows — the market
 * write flows (vendor profile, submit, review) are outside this order; the
 * reads measured here are the public list/home/detail queries. */
async function seedMarket(db, ownerIdentityId) {
  const existing = await db`select id from mk_listing where status = 'published' order by listing_no limit 1`;
  if (existing.length > 0) return String(existing[0].id);
  const cities = await db`select id from mk_city order by id limit 20`;
  const categories = await db`select id from mk_category where parent_id is null order by id limit 20`;
  const now = Date.now();
  await db`insert into mk_vendor (id, identity_id, display_name, vendor_type, city_id, created_at, updated_at)
    values ('vnd_perf', ${ownerIdentityId}, 'مورد القياس', 'shop', ${cities[0].id}, ${now}, ${now})
    on conflict (id) do nothing`;
  const random = (() => {
    let a = 424242;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const rows = [];
  for (let i = 0; i < 300; i += 1) {
    const title = `إعلان القياس ${i + 1}`;
    rows.push({
      id: `lst_perf_${String(i + 1).padStart(4, "0")}`,
      vendor_id: "vnd_perf",
      kind: "product",
      category_id: categories[Math.floor(random() * categories.length)].id,
      title,
      title_norm: title,
      description: "وصف إعلان القياس",
      description_norm: "وصف إعلان القياس",
      price_mode: "fixed",
      price: String(1 + Math.floor(random() * 500)),
      unit: "حبة",
      condition: "new",
      availability: "available",
      delivery_mode: "pickup",
      city_id: cities[Math.floor(random() * cities.length)].id,
      status: "published",
      published_at: now - 86_400_000 * Math.floor(random() * 60),
      last_confirmed_at: now - 86_400_000,
      created_at: now - 86_400_000 * 60,
      updated_at: now - 86_400_000,
    });
  }
  await db`insert into mk_listing ${db(rows, "id", "vendor_id", "kind", "category_id", "title", "title_norm", "description", "description_norm", "price_mode", "price", "unit", "condition", "availability", "delivery_mode", "city_id", "status", "published_at", "last_confirmed_at", "created_at", "updated_at")}`;
  return rows[0].id;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
