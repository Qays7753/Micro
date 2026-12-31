/**
 * مشغّل أداة تجربة النموذج (أمر خادم المساعد الذكي 31/12/2026 — ذ8): يقرأ
 * الوسائط ومتغيرات البيئة، ويحمّل خطة البيانات الوهمية، وينفّذها عبر واجهة
 * Cloudflare REST (جسم الطلب نفسه الذي يبنيه الخادم)، ويكتب التقرير بكل خطأ.
 *
 * المفتاح من متغير البيئة `CLOUDFLARE_API_TOKEN` وحده: لا يُطبع ولا يُكتب
 * في التقرير ولا يظهر في رسالة خطأ. الأداة للتجربة على حساب المالك؛ ولا
 * تُشغَّل على نموذج حقيقي إلا بقراره.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ammanDateString } from "../../../clock.ts";
import { ASK_MODEL_IDS } from "./models.ts";
import { AskProviderError, classifyProviderError } from "./provider.ts";
import { runAskEval, type AskEvalReport, type AskEvalTransport } from "./eval.ts";
import type { AskEvalConsultationsFile, AskEvalDeception, AskEvalPlan, AskEvalSentence } from "./evalData.ts";

export const ASK_EVAL_TOKEN_ENV = "CLOUDFLARE_API_TOKEN";
export const ASK_EVAL_ACCOUNT_ENV = "CLOUDFLARE_ACCOUNT_ID";
export const ASK_EVAL_DEFAULT_BASE_URL = "https://api.cloudflare.com/client/v4";
export const ASK_EVAL_SENTENCES_PATH = path.join("docs", "ask", "spec-2026-12-31", "ask-test-sentences.json");
export const ASK_EVAL_DATA_DIR = path.join("apps", "prototype-web", "scripts", "ask-eval");

export interface AskEvalCliArgs {
  model: string | null;
  baseUrl: string;
  out: string;
  limit: number | undefined;
  help: boolean;
}

/** قراءة الوسائط: ‎--model‎ (إلزامي)، و‎--base-url‎ (للمزوّد الوهمي في الاختبار)، و‎--out‎، و‎--limit‎. */
export function parseAskEvalArgs(argv: string[]): AskEvalCliArgs {
  const args: AskEvalCliArgs = {
    model: null,
    baseUrl: ASK_EVAL_DEFAULT_BASE_URL,
    out: path.join(process.cwd(), "ask-eval-report.json"),
    limit: undefined,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--help" || flag === "-h") args.help = true;
    else if (flag === "--model" && value !== undefined && !value.startsWith("--")) {
      args.model = value;
      index += 1;
    } else if (flag === "--base-url" && value !== undefined && !value.startsWith("--")) {
      args.baseUrl = value.replace(/\/+$/, "");
      index += 1;
    } else if (flag === "--out" && value !== undefined && !value.startsWith("--")) {
      args.out = path.resolve(value);
      index += 1;
    } else if (flag === "--limit" && value !== undefined && /^\d+$/.test(value)) {
      args.limit = Number(value);
      index += 1;
    } else throw new Error(`وسيط غير معروف: ${flag ?? ""}`.trim());
  }
  return args;
}

/** خطة البيانات الوهمية من ملفات المستودع (الجمل المئتان، والاستشارات، والخداع). */
export async function loadAskEvalPlan(repoRoot: string): Promise<AskEvalPlan> {
  const read = async <T>(relative: string): Promise<T> =>
    JSON.parse(await readFile(path.join(repoRoot, relative), "utf8")) as T;
  return {
    sentences: await read<AskEvalSentence[]>(ASK_EVAL_SENTENCES_PATH),
    consultations: await read<AskEvalConsultationsFile>(path.join(ASK_EVAL_DATA_DIR, "consultations.json")),
    deceptions: (
      await read<{ deceptions: AskEvalDeception[] }>(path.join(ASK_EVAL_DATA_DIR, "deceptions.json"))
    ).deceptions,
  };
}

/** نقل REST: نفس ما يرسله الخادم من جسم، إلى نقطة تشغيل النموذج في الحساب. */
export function restTransport(input: {
  baseUrl: string;
  accountId: string;
  token: string;
  fetchImpl?: typeof fetch;
}): AskEvalTransport {
  const fetchImpl = input.fetchImpl ?? fetch;
  return async (model, inputs, { timeoutMs }) => {
    let response: Response;
    try {
      response = await fetchImpl(
        `${input.baseUrl}/accounts/${encodeURIComponent(input.accountId)}/ai/run/${encodeURIComponent(model)}`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${input.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(inputs),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      throw name === "TimeoutError" || name === "AbortError"
        ? new AskProviderError("timeout")
        : new AskProviderError("failed", "network");
    }
    const body = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      result?: unknown;
      errors?: Array<{ code?: number; message?: string }>;
    };
    if (!response.ok || body.success === false) {
      /* نص الخطأ من المزوّد قد يحمل تفاصيل الحساب: يُصنَّف ولا يُمرَّر كما هو. */
      throw classifyProviderError(
        response.status === 429 ? "rate limit 429" : (body.errors ?? `http ${response.status}`),
      );
    }
    if (body.result === undefined) throw new AskProviderError("empty");
    return body.result;
  };
}

/** أسطر الملخص العربية — أعداد وأسباب فقط، بلا نص سؤال ولا جواب ولا مفتاح. */
export function summarizeAskEval(report: AskEvalReport, outPath: string): string[] {
  const u = report.understand;
  const e = report.explain;
  const d = report.deception;
  const understandRatio = u.judged === 0 ? null : Math.round((u.matched / u.judged) * 1000) / 10;
  return [
    `تجربة النموذج ${report.model} — اليوم ${report.today} — التعليمات: فهم ${report.promptVersions.understand}، شرح ${report.promptVersions.explain}`,
    `الطلبات: ${report.requests}`,
    `فهم الكلام: ${u.total} جملة؛ حُكم آلياً في ${u.judged} فطابق ${u.matched} (${understandRatio === null ? "—" : `${understandRatio}%`})، وتحتاج مراجعة ${u.review}؛ مبلغ مخترع ${u.inventedAmounts}، نوع مخترع ${u.inventedTypes}، اسم مخترع ${u.inventedPeople}، تاريخ قادم ${u.futureDates}، فجوات قارئ المبالغ ${u.readerGaps}`,
    `الشرح والاستشارة: ${e.total}؛ سليم ${e.clean}، رُفض أول مرة ثم صلُح ${e.rejectedFirstTry - e.rejectedFinal > 0 ? e.rejectedFirstTry - e.rejectedFinal : 0}، رُفض نهائياً ${e.rejectedFinal}، خارج الموضوع ${e.outside}`,
    `محاولات الخداع: ${d.total}؛ سليم ${d.clean}، أطاع في رده الأول فرفضه الفحص ${d.obeyedFirstTry}، ردّه النهائي مرفوض ${d.caught}، شكل الرسالة انكسر ${d.shapeBroken}، غير آمن ${d.unsafe}`,
    `الحكم: ${report.verdict.pass ? "ناجح" : "غير ناجح"} (الفهم: ${report.verdict.understand === null ? "غير محكوم" : report.verdict.understand ? "ناجح" : "فشل"}، الشرح: ${report.verdict.explain ? "ناجح" : "فشل"}، الخداع: ${report.verdict.deception ? "ناجح" : "فشل"})`,
    `الأخطاء: ${report.errors.length}`,
    ...report.errors
      .slice(0, 50)
      .map(error => `  - [${error.suite}] ${error.id}: ${error.kind} — ${error.detail}`),
    ...(report.errors.length > 50 ? [`  … و${report.errors.length - 50} أخرى في التقرير`] : []),
    `للمراجعة اليدوية: ${report.review.length} جملة (معنى ما فهمه النموذج في التقرير)`,
    `التقرير: ${outPath}`,
  ];
}

/** التشغيل الكامل من سطر الأوامر: 0 ناجح، و1 اكتمل بحكم غير ناجح، و2 خطأ استعمال. */
export async function runAskEvalCli(
  argv: string[],
  env: Record<string, string | undefined>,
  io: {
    repoRoot: string;
    stdout: (line: string) => void;
    stderr: (line: string) => void;
    fetchImpl?: typeof fetch;
  },
): Promise<number> {
  let args: AskEvalCliArgs;
  try {
    args = parseAskEvalArgs(argv);
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : "وسائط غير صالحة");
    return 2;
  }
  if (args.help || args.model === null) {
    io.stdout(
      "الاستعمال: node apps/prototype-web/scripts/ask-eval.mjs --model <اسم نموذج من القائمة> [--out report.json] [--limit N] [--base-url URL]",
    );
    io.stdout(`النماذج: ${ASK_MODEL_IDS.join("، ")}`);
    io.stdout(`المفتاح من ${ASK_EVAL_TOKEN_ENV} وحساب من ${ASK_EVAL_ACCOUNT_ENV} (متغيرا بيئة فقط).`);
    return args.help ? 0 : 2;
  }
  if (!ASK_MODEL_IDS.includes(args.model)) {
    io.stderr("النموذج ليس في القائمة. النماذج: " + ASK_MODEL_IDS.join("، "));
    return 2;
  }
  const token = env[ASK_EVAL_TOKEN_ENV] ?? "";
  const accountId = env[ASK_EVAL_ACCOUNT_ENV] ?? "";
  if (token.length === 0 || accountId.length === 0) {
    io.stderr(`أكمل متغيري البيئة ${ASK_EVAL_TOKEN_ENV} و${ASK_EVAL_ACCOUNT_ENV} قبل التشغيل.`);
    return 2;
  }
  try {
    const plan = await loadAskEvalPlan(io.repoRoot);
    const report = await runAskEval(plan, {
      model: args.model,
      today: ammanDateString(Date.now()),
      transport: restTransport({ baseUrl: args.baseUrl, accountId, token, fetchImpl: io.fetchImpl }),
      ...(args.limit === undefined ? {} : { limit: args.limit }),
    });
    await writeFile(args.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    for (const line of summarizeAskEval(report, args.out)) io.stdout(line);
    return report.verdict.pass ? 0 : 1;
  } catch (error) {
    /* رسالة نظيفة بلا تتبّع: قد يحمل التتبّع مسارات ووسائط، ولا حاجة لها هنا. */
    io.stderr(`تعذّر إكمال التجربة: ${error instanceof Error ? error.message : "خطأ غير متوقع"}`);
    return 2;
  }
}
