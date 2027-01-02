/**
 * تشغيل نداء واحد على المزوّد داخل حدّي الحساب (أمر خادم المساعد الذكي
 * 31/12/2026 — ذ3): الحجز قبل الطلب، والوسم في السجل، والتصحيح بعده في كل
 * مسار (نجاح أو رمي)، وتنظيف الحجز العالق عند تعذّر السقف، وتنبيه 80%.
 *
 * النداء نفسه يُمرَّر دالة، فلا يعرف هذا الملف شيئاً عن المزوّد (ذ4 يربطه).
 * عدّاد المستخدم اليومي خارج هذا الملف: يُحجز في المسار مرة لكل طلب،
 * فالمحاولة الثانية بعد رفض الفحص تُحسب على الحساب وحده.
 */
import { randomUUID } from "node:crypto";
import { ASK_TIMEOUTS_MS } from "./provider.ts";
import type { Db } from "../../../db/db.ts";
import { utcDayStartMs } from "./clock.ts";
import { neuronsOfUsage, reserveNeuronsFor } from "./pricing.ts";
import { ASK_FALLBACK_KINDS, AskProviderError, runModel, type AskProviderOutcome } from "./provider.ts";
import { ASK_TEMPERATURES } from "./schemas.ts";
import type { AskAiBinding } from "../../../env.ts";
import type { AskMessage } from "./messages.ts";
import type { JsonSchema } from "./schemas.ts";
import {
  askReserveLimit,
  finishAskCallLog,
  readAskUsageTotal,
  reserveAskNeurons,
  settleAskNeurons,
  startAskCallLog,
  sweepStaleAskReservations,
  warnAskCapacityIfDue,
  type AskTask,
} from "./limits.ts";

export interface AskCallInput {
  task: AskTask;
  model: string;
  promptVersion: string;
  /** تقدير الاستهلاك قبل الطلب (يُحجز به). */
  estimatedNeurons: number;
  dailyNeuronsCap: number;
  now: number;
}

export interface AskCallOutput<T> {
  value: T;
  outcome: string;
  /** الاستهلاك الفعلي إن عُرف، وإلا التقدير. */
  neurons: number;
  tokensIn: number | null;
  tokensOut: number | null;
}

export type AskCallResult<T> = { ok: true; value: T; neurons: number } | { ok: false; reason: "capacity" };

/** نتيجة نداء النموذج: النجاح يعرف النموذج الذي أجاب (الأساسي أو الاحتياطي). */
export type AskModelCallResult<T> =
  { ok: true; value: T; neurons: number; model: string } | { ok: false; reason: "capacity" };

/**
 * حجز على حساب كله ← وسم في السجل ← النداء ← تصحيح. النداء الذي يرمي
 * يصحَّق حجزه أيضاً (يُحسب التقدير، لأن المستهلَك الفعلي مجهول) ثم يُرمى
 * الخطأ كما هو للمسار ليصنّفه. السقف: الشرح والاستشارة حتى 90%، والفهم
 * والصوت حتى 100%. عند تعذّر الحجز تُنظَّف الحجوزات العالقة ثم يُعاد مرة.
 */
export async function runAskCall<T>(
  db: Db,
  input: AskCallInput,
  call: () => Promise<AskCallOutput<T>>,
): Promise<AskCallResult<T>> {
  const windowStart = utcDayStartMs(input.now);
  const limit = askReserveLimit(input.task, input.dailyNeuronsCap);
  let reserved = await reserveAskNeurons(db, windowStart, input.estimatedNeurons, limit);
  if (!reserved) {
    await sweepStaleAskReservations(db, input.now);
    reserved = await reserveAskNeurons(db, windowStart, input.estimatedNeurons, limit);
    if (!reserved) return { ok: false, reason: "capacity" };
  }
  const id = randomUUID();
  await startAskCallLog(db, {
    id,
    now: input.now,
    task: input.task,
    model: input.model,
    promptVersion: input.promptVersion,
    reserved: input.estimatedNeurons,
  });
  let output: AskCallOutput<T>;
  try {
    output = await call();
  } catch (error) {
    await settleAskNeurons(db, windowStart, input.estimatedNeurons, input.estimatedNeurons);
    await finishAskCallLog(db, id, {
      /* سبب معروف من المزوّد (مهلة/حصة/رد فارغ/مقطوع/ليس JSON/وضع JSON)، وإلا failed. */
      outcome: error instanceof AskProviderError ? error.kind : "failed",
      durationMs: Date.now() - input.now,
      tokensIn: null,
      tokensOut: null,
      neurons: input.estimatedNeurons,
    });
    throw error;
  }
  await settleAskNeurons(db, windowStart, input.estimatedNeurons, output.neurons);
  await finishAskCallLog(db, id, {
    outcome: output.outcome,
    durationMs: Date.now() - input.now,
    tokensIn: output.tokensIn,
    tokensOut: output.tokensOut,
    neurons: output.neurons,
  });
  await warnIfDue(db, windowStart, input);
  return { ok: true, value: output.value, neurons: output.neurons };
}

/** تنبيه 80% بعد التصحيح؛ فشله لا يفشل الطلب. */
async function warnIfDue(db: Db, windowStart: number, input: AskCallInput): Promise<void> {
  try {
    const total = await readAskUsageTotal(db, windowStart);
    await warnAskCapacityIfDue(db, windowStart, total.used, input.dailyNeuronsCap, input.now);
  } catch {
    /* التنبيه أفضل جهد؛ العدّاد نفسه صُحِّح قبلها. */
  }
}

/**
 * نداء النموذج الأساسي ثم الاحتياطي عند خطأ المزوّد فقط (أمر ذ4)، وكل نداء
 * له حجزه وسطره في السجل (فالاحتياطي نموذج آخر بسعر آخر). الحصة وفشل
 * الفحص يرجعان كما هما؛ وسقف الحساب يوقف قبل أي نداء.
 */
export async function runAskModelWithFallback(
  db: Db,
  binding: AskAiBinding,
  input: {
    task: keyof typeof ASK_TEMPERATURES;
    primaryModel: string;
    fallbackModel: string;
    messages: AskMessage[];
    schema: JsonSchema;
    promptVersion: string;
    maxOutputTokens: number;
    dailyNeuronsCap: number;
    now: number;
  },
): Promise<AskModelCallResult<AskProviderOutcome>> {
  const inputChars = input.messages.reduce((sum, message) => sum + message.content.length, 0);
  const one = async (model: string): Promise<AskModelCallResult<AskProviderOutcome>> => {
    const result = await runAskCall(
      db,
      {
        task: input.task,
        model,
        promptVersion: input.promptVersion,
        estimatedNeurons: reserveNeuronsFor(model, inputChars, input.maxOutputTokens),
        dailyNeuronsCap: input.dailyNeuronsCap,
        now: input.now,
      },
      async () => {
        const outcome = await runModel(binding, {
          task: input.task,
          model,
          messages: input.messages,
          schema: input.schema,
          limits: { maxOutputTokens: input.maxOutputTokens },
          temperature: ASK_TEMPERATURES[input.task],
        });
        return {
          value: outcome,
          outcome: "ok",
          neurons: neuronsOfUsage(model, outcome.usage, inputChars, outcome.text.length),
          tokensIn: outcome.usage?.tokensIn ?? null,
          tokensOut: outcome.usage?.tokensOut ?? null,
        };
      },
    );
    return result.ok ? { ...result, model } : result;
  };
  try {
    return await one(input.primaryModel);
  } catch (error) {
    if (!(error instanceof AskProviderError) || !ASK_FALLBACK_KINDS.has(error.kind)) throw error;
    return await one(input.fallbackModel);
  }
}
