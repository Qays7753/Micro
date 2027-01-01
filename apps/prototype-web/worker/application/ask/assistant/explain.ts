/**
 * الشرح والاستشارة (أمر خادم المساعد الذكي 31/12/2026 — ذ6): حزمة الأرقام حسب
 * الموضوع ← الطلب ← الفحوص الـ11 ← وضع الأرقام والأسماء. فشل الفحص: محاولة
 * ثانية يُذكر فيها سبب الرفض، ثم `failed`. `need`: حتى طلبين إضافيين للأرقام
 * ثم جواب بما توفر. `same`: بصمة مطابقة تعيد الجواب المحفوظ بلا طلب ولا خصم.
 * المساعد لا يصل إلى SQL بيانات المشروع: الأرقام من `AskFigureSource` وحده.
 */
import type { Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { ammanDateString } from "../../../clock.ts";
import type {
  AskExplainBody,
  AskExplainResponse,
  AskTopic,
} from "../../../../../../src/domain/ask/conversation.js";
import {
  ASK_MONEY_MEASURES,
  ASK_ORDER_MEASURES,
  ASK_POSITION_MEASURES,
  ASK_PRODUCT_MEASURES,
  ASK_REPORT_FACTS,
  ASK_SCHEDULE_MEASURES,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskMeasure,
  type AskReportName,
} from "../../../../../../src/domain/ask/contract.js";
import { askGate } from "./gate.ts";
import { createNameTokenizer, stripPhones, type NameTokenizer } from "./privacy.ts";
import {
  appendAnswerToPack,
  buildAskPack,
  requestAccepted,
  type AskFigureSource,
  type AskPack,
} from "./explainPack.ts";
import { HttpError } from "../../../http.ts";
import { rawSqlOf } from "../../../db/db.ts";
import { answerAskRequests } from "../figures/askFigures.js";
import { explainMessages } from "./messages.ts";
import { EXPLAIN_MAX_OUTPUT_TOKENS, EXPLAIN_SCHEMA } from "./schemas.ts";
import { EXPLAIN_PROMPT_VERSION } from "./prompts/explain.ts";
import { runAskModelWithFallback } from "./call.ts";
import { askUserCounterOf, recordAskRejection, releaseAskUserCount, reserveAskUserCount } from "./limits.ts";
import { ammanDayStartMs } from "./clock.ts";
import { checkExplainAnswer, type ExplainCheckOptions, type ExplainCheckResult } from "./explainCheck.ts";
import { registeredNames, unavailableReasonOf } from "./understand.ts";
import { listAskMemory } from "./memory.ts";

export { EXPLAIN_MAX_OUTPUT_TOKENS } from "./schemas.ts";
/** الحد: طلبان إضافيان للأرقام، وسؤالان في الاستشارة كلها. */
export const ASK_NEED_ROUNDS_MAX = 2;
export const ASK_ASKS_MAX = 2;

/** بصمة السؤال والفترة والأرقام ونسخة التعليمات. */
export async function askPackHash(input: {
  text: string;
  mode: string;
  topic: string;
  period: string;
  pack: AskPack;
  promptVersion: string;
}): Promise<string> {
  const figures = [...input.pack.figures.values()].map(figure => [
    figure.token,
    figure.label,
    figure.value.unit,
    figure.value.amount,
    figure.direction,
  ]);
  const serialized = JSON.stringify({
    text: input.text,
    mode: input.mode,
    topic: input.topic,
    period: input.period,
    figures,
    promptVersion: input.promptVersion,
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

const KNOWN_MEASURES: ReadonlySet<string> = new Set<string>([
  ...ASK_MONEY_MEASURES,
  ...ASK_POSITION_MEASURES,
  ...ASK_SCHEDULE_MEASURES,
  ...ASK_ORDER_MEASURES,
  ...ASK_PRODUCT_MEASURES,
]);
const KNOWN_REPORTS: ReadonlySet<string> = new Set<string>(Object.keys(ASK_REPORT_FACTS));

/** طلب رقم من `need` إلى طلب عقد (بفترة السؤال إن ذُكرت، وباسم الشخص إن طُلب).
 * الاسم الذي يخترعه النموذج وليس في قوائم العقد يُسقط — فيُجاب بما توفر، ولا
 * يُرفض الطلب. والرصيد وأمثاله بلا فترة: تُحذف الفترة بدل أن يُرفض الطلب كله. */
export function needRequestsOf(
  needs: Array<{ measure: string | null; report: string | null; person?: string | null }>,
  body: AskExplainBody,
  personNameOf: (token: string) => string | null = () => null,
): AskFigureRequest[] {
  const out: AskFigureRequest[] = [];
  for (const need of needs) {
    const person = need.person ?? null;
    const personName = person === null ? null : personNameOf(person);
    /* شخص غير معروف: رقم الجميع ليس رقمه، فلا يُطلب. */
    if (person !== null && personName === null) continue;
    let base: AskFigureRequest;
    if (need.measure !== null && KNOWN_MEASURES.has(need.measure)) {
      base = {
        type: "measure",
        measure: need.measure as AskMeasure,
        ...(personName === null ? {} : { filter: { personName } }),
      };
    } else if (need.measure === null && need.report !== null && KNOWN_REPORTS.has(need.report)) {
      base = {
        type: "report",
        report: need.report as AskReportName,
        ...(personName === null ? {} : { params: { personName } }),
      };
    } else continue;
    const dated = body.period ? { ...base, period: body.period } : base;
    const accepted = [dated, base].find(requestAccepted);
    if (accepted !== undefined) out.push(accepted);
  }
  return out;
}

/** مصدر الأرقام الحقيقي: دالة الأرقام الواحدة (عمل الوكيل الأول) على قاعدة
 * مشروع الطالب وحده — المساعد لا يصل إلى SQL بيانات المشروع إلا منها. */
export function projectFigureSource(db: Db, projectId: string, today: string): AskFigureSource {
  const sql = rawSqlOf({ DB: db });
  return requests => answerAskRequests(sql, projectId, today, requests);
}

interface Prepared {
  names: NameTokenizer;
  text: string;
  recent: string[];
  memory: string[];
  pack: AskPack;
}

/** كل ما يُرسل، منظّفاً: النص والرسالتان والذاكرة والحزمة. قبل حجز العدّاد. */
async function prepare(
  db: Db,
  projectId: string,
  body: AskExplainBody,
  figures: AskFigureSource,
  today: string,
): Promise<Prepared> {
  const names = createNameTokenizer(await registeredNames(db, projectId));
  const clean = (value: string): string => names.clean(stripPhones(value));
  return {
    names,
    text: clean(body.text),
    recent: body.recent.map(clean),
    memory: (await listAskMemory(db, projectId)).map(line => clean(line.text)),
    pack: await buildAskPack(body.topic, body, names.names, figures, today),
  };
}

/**
 * المسار كله بعد قراءة الجسم. `source` مصدر الأرقام: الافتراضي دالة الأرقام
 * الواحدة لمشروع الطالب؛ ويمرَّر مصدر بديل في الاختبار.
 */
export async function explainAsk(
  db: Db,
  env: Pick<Env, "AI">,
  identityId: string,
  body: AskExplainBody,
  now: number,
  source: AskFigureSource | null = null,
): Promise<AskExplainResponse> {
  const gate = await askGate(db, env, identityId, body.workspaceId, "assistant");
  if (!gate.ok) return { status: "unavailable", reason: gate.reason };
  const today = ammanDateString(now);
  const figures = source ?? projectFigureSource(db, gate.projectId, today);
  let prepared: Prepared;
  try {
    prepared = await prepare(db, gate.projectId, body, figures, today);
  } catch (error) {
    /* طلب أرقام خاطئ من الشاشة يبقى خطأً واضحاً؛ وغيره تعذّر بلا خصم. */
    if (error instanceof HttpError) throw error;
    return { status: "unavailable", reason: "failed" };
  }
  const { names, text, recent, memory, pack } = prepared;
  const period = body.period ? `${body.period.kind}:${body.period.from ?? ""}:${body.period.to}` : "";
  const packHash = await askPackHash({
    text,
    mode: body.mode,
    topic: body.topic,
    period,
    pack,
    promptVersion: EXPLAIN_PROMPT_VERSION,
  });
  if (body.previousPackHash !== undefined && body.previousPackHash === packHash)
    return { status: "same", packHash };

  const windowStart = ammanDayStartMs(now);
  const counter = askUserCounterOf(body.mode === "consult" ? "consult" : "explain");
  if (!(await reserveAskUserCount(db, identityId, windowStart, counter, gate.settings.userDailyAdvice))) {
    return { status: "unavailable", reason: "daily_limit" };
  }
  const release = async (): Promise<void> => releaseAskUserCount(db, identityId, windowStart, counter);
  /** النموذج الذي أجاب آخر نداء (الأساسي أو الاحتياطي) — لسجل الرفض. */
  let answeredBy = gate.settings.modelExplain;
  const call = async (rejectionReason: string | null): Promise<unknown> => {
    const messages = explainMessages(JSON.stringify(EXPLAIN_SCHEMA), {
      today,
      pack: pack.lines,
      notes: pack.notes,
      memory,
      gaps: pack.gaps,
      mode: body.mode,
      text,
      recent,
      rejectionReason,
    });
    const result = await runAskModelWithFallback(db, env.AI!, {
      task: body.mode,
      primaryModel: gate.settings.modelExplain,
      fallbackModel: gate.settings.modelFallback,
      messages,
      schema: EXPLAIN_SCHEMA,
      promptVersion: EXPLAIN_PROMPT_VERSION,
      maxOutputTokens: EXPLAIN_MAX_OUTPUT_TOKENS,
      dailyNeuronsCap: gate.settings.dailyNeuronsCap,
      now,
    });
    if (!result.ok) throw new CapacityError();
    answeredBy = result.model;
    return result.value.json;
  };
  /* كل جواب يرفضه الفحص يُوسَم في السجل برمز الرفض (بلا نص الجواب). */
  const logRejection = (rejected: Extract<ExplainCheckResult, { ok: false }>): Promise<void> =>
    recordAskRejection(db, {
      now,
      task: body.mode,
      model: answeredBy,
      promptVersion: EXPLAIN_PROMPT_VERSION,
      code: rejected.code,
      durationMs: 0,
    });

  const checkOptions = (): ExplainCheckOptions => ({
    mode: body.mode,
    question: text,
    maxSentences: body.mode === "explain" ? 4 : 6,
    sent: [text, ...recent, ...memory, ...pack.lines, ...pack.notes, ...pack.gaps].join("\n"),
  });

  try {
    let json = await call(null);
    // need: حتى طلبين إضافيين للأرقام، ثم جواب بما توفر.
    for (let round = 0; round < ASK_NEED_ROUNDS_MAX; round++) {
      const probe = checkExplainAnswer(json, pack, checkOptions());
      if (!probe.ok || probe.need.length === 0) break;
      const requests = needRequestsOf(probe.need, body, token => {
        const name = names.restore(token.trim());
        return names.names.includes(name) ? name : null;
      });
      if (requests.length === 0) break;
      const answers = await figures(requests);
      requests.forEach((request, index) => appendAnswerToPack(pack, request, answers[index]!, names));
      json = await call(null);
    }
    let checked: ExplainCheckResult = checkExplainAnswer(json, pack, checkOptions());
    if (!checked.ok) {
      await logRejection(checked);
      json = await call(checked.reason);
      checked = checkExplainAnswer(json, pack, checkOptions());
    }
    if (!checked.ok) {
      await logRejection(checked);
      await release();
      return { status: "unavailable", reason: "failed" };
    }
    if (checked.outside) {
      await release();
      return { status: "outside" };
    }
    const used = await db
      .prepare("SELECT question_count FROM ask_daily_usage WHERE identity_id = ? AND window_start = ?")
      .bind(identityId, windowStart)
      .first<{ question_count: number }>();
    const asksExhausted = (body.asksUsed ?? 0) >= ASK_ASKS_MAX;
    return {
      status: "ok",
      answer: checked.answer,
      packHash,
      ask: asksExhausted ? null : checked.ask,
      askOptions: asksExhausted ? [] : checked.askOptions,
      remember: checked.remember,
      adviceUsed: Number(used?.question_count ?? 0),
      adviceLimit: gate.settings.userDailyAdvice,
    };
  } catch (error) {
    await release();
    return {
      status: "unavailable",
      reason: error instanceof CapacityError ? "capacity" : unavailableReasonOf(error),
    };
  }
}

class CapacityError extends Error {}
