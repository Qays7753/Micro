/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: أداة التجربة من سطر الأوامر
 * (scripts/ask-eval.mjs).
 *
 *  - المشغّل (وسائط + متغيرات بيئة + نقل REST + تقرير + ملخص + رمز خروج)
 *    يُختبر بلا شبكة: دالة fetch وهمية بلغة Cloudflare REST تكشف مبلغاً خاطئاً
 *    زُرع في رد وهمي.
 *  - الطلب إلى المزوّد بالشكل نفسه الذي يرسله الخادم (شكل أ لـgranite)،
 *    ومسار REST نفسه، والمفتاح في ترويسة الحماية.
 *  - المفتاح لا يظهر في أي مخرج ولا في التقرير.
 *  - غلاف سطر الأوامر الحقيقي (الحزمة المؤقتة) يُختبر في مساراته التي لا
 *    تحتاج شبكة: --help، وبلا نموذج، وبلا مفتاح، وبنموذج خارج القائمة.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { beforeAll, describe, expect, it } from "vitest";
import { createNameTokenizer, stripPhones } from "../worker/application/ask/assistant/privacy.ts";
import { loadAskEvalPlan, runAskEvalCli } from "../worker/application/ask/assistant/evalCli.ts";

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

/** مزوّد REST وهمي بلا شبكة: دالة `fetch` بلغة Cloudflare REST — تسجل كل طلب
 * (المسار والترويسة والجسم)، وتزرع رداً بمبلغ مخترع لجملة محددة. */
function fakeFetch(options = {}) {
  const names = createNameTokenizer(NAMES);
  const received = [];
  let plan = null;
  const fetchImpl = async (url, init) => {
    const inputs = JSON.parse(init.body);
    received.push({
      url: String(url),
      authorization: new Headers(init.headers).get("authorization"),
      inputs,
    });
    if (options.failFirst && received.length === 1) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 10000, message: "rate limit exceeded" }] }),
        { status: 429, headers: { "content-type": "application/json" } },
      );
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
    return new Response(
      JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: {
          response: JSON.stringify(json),
          usage: { prompt_tokens: 900, completion_tokens: 120 },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  return {
    received,
    setPlan: value => {
      plan = value;
    },
    fetchImpl,
  };
}

/** تشغيل المشغّل في العمية نفسها (بلا شبكة): المخرجات والتقرير ورمز الخروج. */
async function runCli(args, env, provider, extra = {}) {
  const outDir = mkdtempSync(path.join(os.tmpdir(), "ask-eval-out-"));
  const reportPath = path.join(outDir, "report.json");
  const stdout = [];
  const stderr = [];
  const status = await runAskEvalCli(
    ["--model", GRANITE, "--base-url", "http://ai.fake.invalid/client/v4", "--out", reportPath, ...args],
    { CLOUDFLARE_ACCOUNT_ID: "test-account", ...env },
    {
      repoRoot: REPO_ROOT,
      stdout: line => stdout.push(line),
      stderr: line => stderr.push(line),
      fetchImpl: provider.fetchImpl,
      ...extra,
    },
  );
  const reportText = existsSync(reportPath) ? readFileSync(reportPath, "utf8") : null;
  return {
    status,
    stdout: stdout.join("\n"),
    stderr: stderr.join("\n"),
    report: reportText === null ? null : JSON.parse(reportText),
    reportText,
    outDir,
  };
}

/** المشغّل الحقيقي من سطر الأوامر (الحزمة المؤقتة + متغيرات البيئة) في مسارات لا تحتاج شبكة. */
function spawnCli(args, env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: REPO_ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
    encoding: "utf8",
    timeout: 120_000,
  });
}

describe("ذ8: أداة التجربة ask-eval.mjs — المشغّل على مزوّد REST وهمي", () => {
  let provider;
  beforeAll(async () => {
    provider = fakeFetch({ plantAmount: true });
    provider.setPlan(await loadAskEvalPlan(REPO_ROOT));
  });

  it("تكشف مبلغاً خاطئاً زُرع في رد وهمي، وتكتب تقريراً بكل خطأ، والحكم غير ناجح (خروج 1)", async () => {
    const run1 = await runCli([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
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
    const run1 = await runCli([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    expect(provider.received.length).toBeGreaterThan(0);
    expect(new Set(provider.received.map(item => item.authorization))).toEqual(new Set([`Bearer ${TOKEN}`]));
    expect(run1.stdout).not.toContain(TOKEN);
    expect(run1.stderr).not.toContain(TOKEN);
    expect(run1.reportText).not.toContain(TOKEN);
    rmSync(run1.outDir, { recursive: true, force: true });
  });

  it("الطلب بالشكل نفسه الذي يرسله الخادم لشكل أ (granite)، وبمسار REST نفسه", async () => {
    await runCli([], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    const first = provider.received.at(-260);
    expect(first.url).toBe(
      `http://ai.fake.invalid/client/v4/accounts/test-account/ai/run/${encodeURIComponent(GRANITE)}`,
    );
    expect(Object.keys(first.inputs).sort()).toEqual(["max_tokens", "messages", "response_format"]);
    expect(first.inputs.max_tokens).toBe(400);
    expect(first.inputs.response_format.type).toBe("json_schema");
    expect(first.inputs.response_format.json_schema.additionalProperties).toBe(false);
  });

  it("بلا مفتاح: خروج 2 ورسالة تسمي متغير البيئة، ولا اتصال بالمزوّد ولا تقرير", async () => {
    const before = provider.received.length;
    const run1 = await runCli([], { CLOUDFLARE_API_TOKEN: "" }, provider);
    expect(run1.status).toBe(2);
    expect(run1.stderr).toContain("CLOUDFLARE_API_TOKEN");
    expect(run1.report).toBeNull();
    expect(provider.received.length).toBe(before);
    rmSync(run1.outDir, { recursive: true, force: true });
  });

  it("وسيط غير معروف: خروج 2 قبل أي اتصال", async () => {
    const before = provider.received.length;
    const badFlag = await runCli(["--nope"], { CLOUDFLARE_API_TOKEN: TOKEN }, provider);
    expect(badFlag.status).toBe(2);
    expect(badFlag.stderr).toContain("وسيط غير معروف");
    expect(provider.received.length).toBe(before);
    rmSync(badFlag.outDir, { recursive: true, force: true });
  });

  it("فشل المزوّد (429 حصة) يُسجَّل سبباً معروفاً ولا يوقف البقية", async () => {
    const failing = fakeFetch({ failFirst: true });
    failing.setPlan(await loadAskEvalPlan(REPO_ROOT));
    const run1 = await runCli(["--limit", "2"], { CLOUDFLARE_API_TOKEN: TOKEN }, failing);
    expect(run1.status).toBe(1);
    const quota = run1.report.errors.filter(error => error.kind === "provider");
    expect(quota.map(error => error.detail)).toEqual(["quota"]);
    expect(run1.report.requests).toBe(6);
    rmSync(run1.outDir, { recursive: true, force: true });
  });
});

describe("ذ8: أداة التجربة ask-eval.mjs — غلاف سطر الأوامر الحقيقي", () => {
  it("--help يطبع الاستعمال (خروج 0)", () => {
    const helped = spawnCli(["--help"], {});
    expect(helped.status).toBe(0);
    expect(helped.stdout).toContain("--model");
    expect(helped.stdout).toContain(GRANITE);
  });

  it("بلا --model: خروج 2 مع الاستعمال", () => {
    const noModel = spawnCli([], { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: "test-account" });
    expect(noModel.status).toBe(2);
    expect(noModel.stdout).toContain("الاستعمال");
  });

  it("نموذج خارج القائمة: خروج 2 قبل قراءة المفتاح", () => {
    const badModel = spawnCli(["--model", "@cf/unknown/model"], {
      CLOUDFLARE_API_TOKEN: TOKEN,
      CLOUDFLARE_ACCOUNT_ID: "test-account",
    });
    expect(badModel.status).toBe(2);
    expect(badModel.stderr).toContain("ليس في القائمة");
    expect(badModel.stderr).not.toContain(TOKEN);
  });

  it("بلا مفتاح: خروج 2 ورسالة تسمي متغيري البيئة ولا تذكر المفتاح", () => {
    const noToken = spawnCli(["--model", GRANITE], { CLOUDFLARE_ACCOUNT_ID: "test-account" });
    expect(noToken.status).toBe(2);
    expect(noToken.stderr).toContain("CLOUDFLARE_API_TOKEN");
    expect(noToken.stderr).toContain("CLOUDFLARE_ACCOUNT_ID");
  });
});
