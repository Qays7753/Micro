/**
 * ح9 — حامل التجربة الكاملة لشاشة «اسأل مايكرو» (أمر 31/12/2026 — DOC-079/WS-277).
 *
 * يُشغّل التطبيق الفعلي محلياً بلا أي خدمة خارجية: قاعدة اختبار PostgreSQL
 * مدمجة (نفسها التي يقومها vitest)، والعامل الحقيقي داخل Miniflare بحامل
 * اختباراته (دخول Google وهمي، وربط `AI` وهمي خلف الاسم نفسه — لا نموذج
 * حقيقي أبداً)، ومشروع بثلاثة أشهر من العمليات من بذر أرقام «اسأل»، وبناء
 * العميل الحقيقي بـVite يُقدَّم من خادم محلي واحد الأصل مع /api (فيعمل
 * الدخول بالكوكي كما في الإنتاج). يُستعمل من `ask-screen-e2e.mjs` وحده.
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const APP = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const WORKER = `${APP}/worker`;
const CACHE = `${APP}/node_modules/.cache/ask-e2e`;

/** موضع Playwright خارج المستودع (ثبّته في مجلد مستقل: npm i playwright@1.57.0). */
const PLAYWRIGHT_DIR = process.env.ASK_E2E_PLAYWRIGHT ?? "/tmp/pw";

export const OUT_DIR = process.env.ASK_E2E_OUTPUT ?? "/tmp/ask-e2e/out";

/** يجمع حامل الاختبارات (TypeScript) في ملف واحد صالح لـNode، ويثبّت جذر العامل. */
async function bundleHarness() {
  mkdirSync(CACHE, { recursive: true });
  const entry = join(CACHE, "harness-entry.ts");
  writeFileSync(
    entry,
    [
      `export { startWorker, signInAs, rawDb } from "${WORKER}/tests/harness.ts";`,
      `export { seedAskProject } from "${WORKER}/tests/ask.figures.seed.ts";`,
      `export { setAskSettings, identityIdOf } from "${WORKER}/tests/askAssistant.helpers.ts";`,
      `export { fileSqlUrl, scopedClient } from "${WORKER}/tests/manage.v2.helpers.ts";`,
      "",
    ].join("\n"),
  );
  const require = createRequire(import.meta.url);
  const esbuild = require("esbuild");
  const out = join(CACHE, "harness.bundle.mjs");
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    packages: "external",
    outfile: out,
    logLevel: "error",
  });
  /* الحامل يجد جذر العامل من موضع ملفه؛ فبعد الجمع يُثبَّت الجذر الحقيقي. */
  const anchor = 'path.join(import.meta.dirname, "..")';
  const text = readFileSync(out, "utf8");
  if (!text.includes(anchor)) throw new Error("harness workerRoot anchor not found");
  writeFileSync(out, text.replace(anchor, JSON.stringify(WORKER)));
  return import(out);
}

/** مزوّد الذكاء الوهمي: يجيب بحسب المهمة (فهم/شرح/استشارة/صوت) — لا نموذج حقيقي. */
function aiMock() {
  const json = value => ({
    response: JSON.stringify(value),
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
  const mock = {
    throwError: null,
    calls: [],
    /** ما يطلبه السكربت لكل مهمة؛ يعيَّن قبل كل موقف. */
    script: {
      understand: { kind: "question", confidence: "high", question_ids: [11] },
      voice: "كم صافي الربح هذا الشهر؟",
    },
    get nextResult() {
      const last = mock.calls.at(-1);
      const task = last?.inputs?.task;
      if (task === "transcribe") return { text: mock.script.voice, transcription_info: { duration: 3 } };
      if (task === "understand") return json(mock.script.understand);
      /* جواب يمرّ فحوص الشرح الإحدى عشرة (بلا أرقام، رموز من الحزمة، وذكر النقص). */
      return json({
        answer:
          mock.script.answer ?? "نقص البيانات: بعض الأرقام غير مكتملة. رصيدك {{f1}}. راجع التحصيل أولاً.",
        used: mock.script.used ?? ["f1"],
        need: [],
        ask: mock.script.ask ?? null,
        ask_options: mock.script.askOptions ?? [],
        remember: mock.script.remember ?? null,
        outside: false,
      });
    },
  };
  return mock;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

/** خادم محلي واحد الأصل: العميل المبني من القرص، وكل /api إلى العامل الحقيقي. */
function serveClient(worker, publicDir, port) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const headers = { ...request.headers };
      delete headers.host;
      delete headers["content-length"];
      /* العامل يقارن Origin بأصل تقديمه (حماية CSRF كما في الإنتاج حيث يقدّم العميل
       * والـAPI من أصل واحد)؛ فالخادم المحلي يقدّم العميل والـAPI من أصل واحد
       * أيضاً ويعيد كتابة Origin إلى أصل العامل. */
      if (headers.origin) headers.origin = worker.origin;
      const upstream = await worker.fetch(`${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
      });
      const responseHeaders = {};
      upstream.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      response.writeHead(upstream.status, responseHeaders);
      response.end(Buffer.from(await upstream.arrayBuffer()));
      return;
    }
    const target = join(publicDir, url.pathname);
    const file = existsSync(target) && !target.endsWith("/") ? target : join(publicDir, "index.html");
    response.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve({ server, port })));
}

/** يبني العميل الحقيقي بـVite (طور التطوير: الكود نفسه بلا ضغط ولا بوابة ميزانية). */
async function buildClient(outDir) {
  process.env.MICRO_DEV_TOOLS ??= "0";
  const require = createRequire(import.meta.url);
  const { build } = await import(require.resolve("vite"));
  await build({
    root: `${APP}/client`,
    configFile: `${APP}/vite.config.ts`,
    mode: "development",
    logLevel: "error",
    build: { outDir, emptyOutDir: true },
  });
}

/** يرفع كل شيء ويعيد ما يحتاجه السكربت: العنوان، وكوكي الجلسة، وأدوات الحالة. */
export async function startApp({ port = 4317 } = {}) {
  mkdirSync(OUT_DIR, { recursive: true });
  const pgSetup = (await import(`${APP}/scripts/pg-test-server.mjs`)).default;
  const stopDatabase = await pgSetup();
  const harness = await bundleHarness();
  const ai = aiMock();
  const worker = await harness.startWorker({ ai });
  const owner = await harness.signInAs(worker, {
    sub: `e2e-${randomUUID().slice(0, 8)}`,
    email: "e2e-owner@example.com",
    name: "مالك التجربة",
  });
  const identity = await harness.identityIdOf(worker, owner.identityEmail);
  const sql = harness.scopedClient(await harness.fileSqlUrl(worker));
  /* مشروع فيه ثلاثة أشهر من العمليات (11/2026 حتى 01/2027) مملوك للحساب الداخل. */
  const seed = await harness.seedAskProject(sql, { owner: identity });
  await sql.end();
  const db = await harness.rawDb(worker);
  const settings = values => harness.setAskSettings(db, values);
  await settings({ assistantEnabled: false, voiceEnabled: false });
  const publicDir = join(CACHE, "public");
  await buildClient(publicDir);
  const { server, port: bound } = await serveClient(worker, publicDir, port);
  const cookie = {
    name: "micro_session",
    value: /micro_session=([^;]+)/.exec(owner.cookieHeader)[1],
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    secure: false,
    sameSite: "Lax",
  };
  const playwright = createRequire(`${PLAYWRIGHT_DIR}/package.json`);
  return {
    origin: `http://127.0.0.1:${bound}`,
    cookie,
    ai,
    settings,
    projectId: seed.projectId,
    chromium: playwright("playwright").chromium,
    close: async () => {
      server.close();
      await worker.close();
      await stopDatabase();
    },
  };
}

/** ينتظر حتى يطابق نص العنصر النمط (يُقرأ النص من جديد في كل محاولة). */
export async function expectPageText(page, locator, pattern, timeout = 15000) {
  await locator.waitFor({ state: "visible", timeout });
  const deadline = Date.now() + timeout;
  for (;;) {
    const text = (await locator.textContent()) ?? "";
    if (pattern.test(text)) return text;
    if (Date.now() > deadline) throw new Error(`«${text.slice(0, 120)}» لا يطابق ${pattern}`);
    await page.waitForTimeout(200);
  }
}

/** ضبط معدل النداء: حد الخادم 30 نداء أرقام أو أسماء أو فحص مسودة في الدقيقة لكل
 * حساب (نافذة ثابتة)، والسكربت أسرع من مستخدم حقيقي — فينتظر قبل النداء إن اقترب. */
const COUNTED_PATHS = new Set(["/api/ask/figures", "/api/ask/names", "/api/ask/draft-check"]);
export function ratePacer(page) {
  const counted = [];
  return {
    note(path) {
      if (COUNTED_PATHS.has(path)) counted.push(Date.now());
    },
    async wait() {
      for (;;) {
        const recent = counted.filter(at => Date.now() - at < 60_000);
        if (recent.length < 24) return;
        const wait = 60_000 - (Date.now() - Math.min(...recent)) + 1000;
        console.log(`  … انتظار ${Math.round(wait / 1000)} ثانية قبل حد المعدل`);
        await page.waitForTimeout(wait);
      }
    },
  };
}

/** صورة بعرض وبخط، مع فحص ألا يوجد تمرير أفقي ولا عنصر يخرج عن العرض. */
export async function shoot(page, name, width, fontScale = 1) {
  /* شاشة البداية (الشعار) تختفي بعد وقت محدود؛ لا تُصوَّر الشاشة وهي فوقها. */
  await page.locator(".micro-launch-splash").waitFor({ state: "detached", timeout: 10000 });
  await page.setViewportSize({ width, height: 720 });
  const style =
    fontScale === 1 ? null : await page.addStyleTag({ content: `html{font-size:${fontScale * 100}%}` });
  await page.waitForTimeout(250);
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth;
    const clipped = [...document.querySelectorAll("[data-testid='ask-surface'] *")]
      .filter(element => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > width + 1 || box.left < -1);
      })
      .slice(0, 3)
      .map(element => `${element.tagName.toLowerCase()}.${String(element.className).split(" ")[0]}`);
    return { scroll, width, clipped };
  });
  const file = join(OUT_DIR, `${name}-${width}${fontScale === 1 ? "" : `-font${fontScale * 100}`}.png`);
  await page.screenshot({ path: file, fullPage: true });
  if (style) await style.evaluate(node => node.remove());
  if (overflow.scroll > overflow.width || overflow.clipped.length > 0)
    throw new Error(`تمرير أفقي أو قصّ في ${name} (${width}, خط ${fontScale}): ${JSON.stringify(overflow)}`);
}
