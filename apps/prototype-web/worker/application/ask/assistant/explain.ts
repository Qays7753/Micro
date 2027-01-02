/**
 * الشرح والاستشارة (أمر خادم المساعد الذكي 31/12/2026 — ذ6، والنسخة الثالثة
 * 2/1/2027): حزمة الأرقام حسب الموضوع ← الطلب ← الفحص ← وضع الأرقام والأسماء.
 * فشل الفحص: محاولة ثانية واحدة فيها الجواب المرفوض ثم رسالة ثابتة بسبب ثابت
 * (أ4)، ثم «تعذّر الشرح الآن». `need`: حتى طلبين إضافيين للأرقام ثم يُكتب «لا
 * توجد أرقام أخرى»، فلا يُعرض جواب فارغ بعدها (أ5د). `same`: بصمة مطابقة تعيد
 * الجواب المحفوظ بلا طلب ولا خصم. المساعد لا يصل إلى SQL بيانات المشروع: الأرقام
 * من `AskFigureSource` وحده.
 */
import type { Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { ammanDateString } from "../../../clock.ts";
import type {
  AskExplainBody,
  AskExplainResponse,
  AskTopic,
} from "../../../../../../src/domain/ask/conversation.js";
import type { AskFigureRequest } from "../../../../../../src/domain/ask/contract.js";
import { askGate } from "./gate.ts";
import { createNameTokenizer, stripContacts, stripPhones, type NameTokenizer } from "./privacy.ts";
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
import { explainMessages, explainTaskLine, type ExplainRequestInput, type ExplainRetry } from "./messages.ts";
import { EXPLAIN_MAX_OUTPUT_TOKENS, EXPLAIN_SCHEMA, type ExplainNeedMeasure } from "./schemas.ts";
import { EXPLAIN_PROMPT_VERSION } from "./prompts/explain.ts";
import { runAskModelWithFallback } from "./call.ts";
import { askUserCounterOf, recordAskRejection, releaseAskUserCount, reserveAskUserCount } from "./limits.ts";
import { ammanDayStartMs } from "./clock.ts";
import {
  EXPLAIN_REJECTION_REASONS,
  checkExplainAnswer,
  type ExplainCheckOptions,
  type ExplainCheckResult,
} from "./explainCheck.ts";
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

/** طلبات الأرقام من `need`: مقياس من القائمة بفترة السؤال إن قُبلت، وبلا فترة وإلا. */
export function needRequestsOf(
  needs: readonly ExplainNeedMeasure[],
  body: AskExplainBody,
): AskFigureRequest[] {
  const out: AskFigureRequest[] = [];
  for (const measure of needs) {
    const base: AskFigureRequest = { type: "measure", measure };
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
  const clean = (value: string): string => names.clean(stripContacts(stripPhones(value)));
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
  /** «لا توجد أرقام أخرى»: بعد جولات طلب الأرقام يُكتب في الطلب (أ5د). */
  let noMoreFigures = false;
  const requestInput = (): ExplainRequestInput => ({
    task: explainTaskLine(body.mode),
    noMoreFigures,
    previousAsk: body.advisorQuestion ?? null,
    figures: pack.lines,
    notes: pack.notes,
    memory,
    gaps: pack.gaps,
    text,
  });
  /** نداء واحد: بلا محاولة ثانية، أو بالجواب المرفوض وسببه الثابت (أ4). */
  const call = async (retry: ExplainRetry | null): Promise<{ json: unknown; text: string }> => {
    const result = await runAskModelWithFallback(db, env.AI!, {
      task: body.mode,
      primaryModel: gate.settings.modelExplain,
      fallbackModel: gate.settings.modelFallback,
      messages: explainMessages(requestInput(), retry),
      schema: EXPLAIN_SCHEMA,
      promptVersion: EXPLAIN_PROMPT_VERSION,
      maxOutputTokens: EXPLAIN_MAX_OUTPUT_TOKENS,
      dailyNeuronsCap: gate.settings.dailyNeuronsCap,
      now,
    });
    if (!result.ok) throw new CapacityError();
    answeredBy = result.model;
    return { json: result.value.json, text: result.value.text };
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
    noMoreFigures,
  });

  try {
    let last = await call(null);
    /* need: حتى طلبين إضافيين للأرقام؛ فإن بقي طلب بعدها كُتب «لا توجد أرقام أخرى»
     * وطُلب جواب بالموجود، فلا يُعرض جواب فارغ أبداً (أ5د). */
    let pendingNeed = false;
    for (let round = 0; round < ASK_NEED_ROUNDS_MAX; round += 1) {
      const probe = checkExplainAnswer(last.json, pack, checkOptions());
      if (!probe.ok || probe.need.length === 0) break;
      const requests = needRequestsOf(probe.need, body);
      if (requests.length === 0) {
        pendingNeed = true;
        break;
      }
      const answers = await figures(requests);
      requests.forEach((request, index) => appendAnswerToPack(pack, request, answers[index]!, names));
      last = await call(null);
    }
    const beforeFinal = checkExplainAnswer(last.json, pack, checkOptions());
    if (beforeFinal.ok && beforeFinal.need.length > 0) pendingNeed = true;
    if (pendingNeed) {
      noMoreFigures = true;
      last = await call(null);
    }
    let checked: ExplainCheckResult = checkExplainAnswer(last.json, pack, checkOptions());
    if (!checked.ok) {
      await logRejection(checked);
      /* محاولة ثانية واحدة: الجواب المرفوض كما كتبه النموذج، ثم رسالة ثابتة بسبب ثابت. */
      last = await call({
        refusedAnswer: last.text.slice(0, REFUSED_ANSWER_MAX_CHARS),
        reason: EXPLAIN_REJECTION_REASONS[checked.code],
      });
      checked = checkExplainAnswer(last.json, pack, checkOptions());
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

/** أقصى طول للجواب المرفوض يُعاد إرساله في المحاولة الثانية. */
export const REFUSED_ANSWER_MAX_CHARS = 2_000;

class CapacityError extends Error {}
