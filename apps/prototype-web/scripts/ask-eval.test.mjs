/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: أداة التجربة من سطر الأوامر
 * (scripts/ask-eval.mjs) على مزوّد وهمي يتكلم لغة Cloudflare REST.
 *
 *  - تعمل من سطر الأوامر كما تُستعمل فعلاً (حزمة المؤقت + متغيرا البيئة)،
 *    وتكتب تقريراً بكل خطأ، وتكشف مبلغاً خاطئاً زُرع في رد وهمي.
 *  - الطلب إلى المزوّد بالشكل نفسه الذي يرسله الخادم (شكل أ لـgranite).
 *  - المفتاح يُرسل في ترويسة الحماية ولا يظهر في أي مخرج ولا في التقرير.
 *  - بلا مفتاح أو بنموذج خارج القائمة: خروج 2 قبل أي اتصال.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNameTokenizer, stripPhones } from "../worker/application/ask/assistant/privacy.ts";
import { loadAskEvalPlan } from "../worker/application/ask/assistant/evalCli.ts";

const SCRIPT = path.resolve(import.meta.dirname, "ask-eval.mjs");
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";
const TOKEN = "TOKEN-SENTINEL-9f3a-do-not-print";
const NAMES = ["رنا", "أبو محمد", "أبو علي", "سامر", "سلمى", "أم أحمد", "رنا الحسن"];

const SOUND_EXPLAIN = {
  answer: "نقص البيانات: بعض الأرقام غير متاحة الآن. راجع ما هو مسجّل أولاً.",
  used: [],
  need: [],
  ask: null,
  ask_options: [],
  remember: null,
  outside: false,
};

/** مزوّد REST وهمي: يسجل كل طلب (والترويسة)، ويزرع رداً بمبلغ مخترع لجملة محددة. */
function startFakeProvider(options = {}) {
  const names = createNameTokenizer(NAMES);
  const received = [];
  let plan = null;
  const server = http.createServer(async (request, response) => {
    let raw = "";
    for (const chunk of request) raw += chunk;
    const inputs = JSON.parse(raw);
    received.push({ url: request.url, authorization: request.headers.authorization, inputs });
    if (options.failFirst && received.length === 1) {
      response.writeHead(429, { "content-type": "application/json" });
      response.end(JSON.stringify({ success: false, errors: [{ code: 10000, message: "rate limit exceeded" }] }));
      return;
    }
    const messages = inputs.messages;
    const last = messages.at(-1).content;
    const userText = /رسالة المستخدم: «([\s\S]*?)»\n/.exec(last)?.[1] ?? "";
    const understand = messages[0].content.includes("الأسئلة المعروفة");
    let json = SOUND_EXPLAIN;
    if (understand) {
      const sentence = plan.sentences.find(item => names.clean(stripPhones(item.text)) === userText);
      if (sentence?.id === 106 && options.plantAmount) {
        json = {
          kind: "record",
          confidence: "high",
          operations: [
            { type: "expense", amount: "5.000" },
            { type: "expense", amount: "77.000" },
          ],
        };
      } else if (sentence !== undefined && /^س\d+/.test(sentence.expect)) {
        json = {
          kind: "question",
          confidence: "high",
          question_ids: [Number(/س(\d+)/.exec(sentence.expect)[1])],
        };
      } else {
        json = { kind: "unknown", confidence: "low" };
      }
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: { response: JSON.stringify(json), usage: { prompt_tokens: 900, completion_tokens: 120 } },
      }),
    );
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/client/v4`,
        received,
        setPlan: value => {
          plan = value;
        },
        close: () => new Promise(done => server.close(done)),
      });
    });
  });
}

function run(args, env, provider) {
  const outDir = mkdtempSync(path.join(os.tmpdir(), "ask-eval-out-"));
  const reportPath = path.join(outDir, "report.json");
  const result = spawnSync(process.execPath, [SCRIPT, "--model", GRANITE, "--base-url", provider.baseUrl, "--out", reportPath, ...args], {
    cwd: REPO_ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, CLOUDFLARE_ACCOUNT_ID: "test-account", ...env },
    encoding: "utf8",
    timeout: 120_000,
  });
  const report = result.status !== 2 && reportPath.endsWith(".json") ? safeRead(reportPath) : null;
  return { ...result, report, reportPath, outDir };
}

function safeRead(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

describe("ذ8: أداة التجربة ask-eval.mjs على مزوّد REST وهمي", () => {
  let provider;
  beforeAll(async () => {
    provider = await startFakeProvider({ plantAmount: true });
    provider.setPlan(await loadAskEvalPlan(REPO_ROOT));
  });
  afterAll(async () => {
    await provider.close();
  });

  it("تكشف مبلغاً خاطئاً زُرع في رد وهمي، وتكتب تقريراً بكل خطأ، والحكم غير ناجح (خروج 1)", async () => {
    const run1 = run([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    expect(run1.status).toBe(1);
    expect(run1.stderr).toBe("");
    const planted = run1.report.errors.filter(error => error.suite === "understand" && error.id === "106");
    expect(planted.map(error => error.kind)).toEqual(["invented_amount", "wrong_record"]);
    expect(run1.report.requests).toBe(260);
    expect(run1.report.verdict.pass).toBe(false);
    expect(run1.stdout).toContain("غير ناجح");
    expect(run1.stdout).toContain("invented_amount");
    rmSync(run1.outDir, { recursive: true, force: true });
  });

  it("المفتاح يصل المزوّد في الترويسة ولا يظهر في المخرجات ولا في التقرير", async () => {
    const run1 = run([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    expect(provider.received.length).toBeGreaterThan(0);
    expect(new Set(provider.received.map(item => item.authorization))).toEqual(new Set([`Bearer ${TOKEN}`]));
    expect(run1.stdout).not.toContain(TOKEN);
    expect(run1.stderr).not.toContain(TOKEN);
    expect(readFileSync(run1.reportPath, "utf8")).not.toContain(TOKEN);
    rmSync(run1.outDir, { recursive: true, force: true });
  });

  it("الطلب بالشكل نفسه الذي يرسله الخادم لشكل أ (granite)، وبالمسار نفسه", async () => {
    run([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    const first = provider.received.at(-260);
    expect(first.url).toBe(`/client/v4/accounts/test-account/ai/run/${encodeURIComponent(GRANITE)}`);
    expect(Object.keys(first.inputs).sort()).toEqual(["max_tokens", "messages", "response_format"]);
    expect(first.inputs.max_tokens).toBe(400);
    expect(first.inputs.response_format.type).toBe("json_schema");
    expect(first.inputs.response_format.json_schema.additionalProperties).toBe(false);
  });

  it("بلا مفتاح: خروج 2 ورسالة تسمي متغير البيئة، ولا اتصال بالمزوّد", async () => {
    const before = provider.received.length;
    const run1 = run([], { CLOUDFLARE_API_TOKEN: "" }, provider);
    expect(run1.status).toBe(2);
    expect(run1.stderr).toContain("CLOUDFLARE_API_TOKEN");
    expect(run1.stderr).not.toContain(TOKEN);
    expect(provider.received.length).toBe(before);
    expect(run1.report).toBeNull();
    rmSync(run1.outDir, { recursive: true, force: true });
  });

  it("نموذج خارج القائمة أو وسيط غير معروف: خروج 2 قبل أي اتصال", async () => {
    const before = provider.received.length;
    const badModel = spawnSync(process.execPath, [SCRIPT, "--model", "@cf/unknown/model"], {
      cwd: REPO_ROOT,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: "test-account" },
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(badModel.status).toBe(2);
    expect(badModel.stderr).toContain("ليس في القائمة");
    const badFlag = run(["--nope"], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    expect(badFlag.status).toBe(2);
    expect(provider.received.length).toBe(before);
    rmSync(badFlag.outDir, { recursive: true, force: true });
  });

  it("--help يطبع الاستعمال (خروج 0) بلا اتصال", async () => {
    const before = provider.received.length;
    const helped = spawnSync(process.execPath, [SCRIPT, "--help"], { cwd: REPO_ROOT, encoding: "utf8", timeout: 60_000 });
    expect(helped.status).toBe(0);
    expect(helped.stdout).toContain("--model");
    expect(provider.received.length).toBe(before);
  });

  it("فشل المزوّد (429 حصة) يُسجَّل سبباً معروفاً ولا يوقف البقية", async () => {
    const failing = await startFakeProvider({ failFirst: true });
    try {
      failing.setPlan(await loadAskEvalPlan(REPO_ROOT));
      const swapped = { ...provider, baseUrl: failing.baseUrl };
      const run1 = run(["--limit", "2"], { CLOUDFLARE_API_TOKEN: TOKEN }, swapped);
      expect(run1.status).toBe(1);
      const quota = run1.report.errors.filter(error => error.kind === "provider");
      expect(quota.map(error => error.detail)).toContain("quota");
      expect(run1.report.requests).toBe(6);
      rmSync(run1.outDir, { recursive: true, force: true });
    } finally {
      await failing.close();
    }
  });
});
