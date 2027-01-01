/**
 * خادم الصوت (أمر خادم المساعد الذكي 31/12/2026 — ذ9): `POST /api/ask/transcribe`
 * يحوّل تسجيلاً قصيراً إلى نص يعرض على المستخدم ليراجعه قبل الإرسال.
 *
 * الشروط بالترتيب: مفتاح الصوت، والإذن الحالي، وحد المستخدم اليومي (60)،
 * وسقف الحساب بالحجز نفسه (الصوت لا يُحسب من العشرين). النموذج من
 * `model_voice` بجسم الطلب المحدد في الأمر، والاستهلاك من المدة الفعلية
 * (46.6 Neurons للدقيقة؛ بلا مدة تُحسب ستون ثانية)، وأطول من ستين ثانية
 * `too_long` بلا نص.
 *
 * الصوت والنص لا يُحفظان ولا يُسجَّلان: سجل الطلبات أعداد ومهام فقط، ولا
 * يمرّ نص ولا صوت إلى أي جدول ولا إلى أي سطر تدقيق أو إشعار.
 */
import type { Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { ammanDayStartMs } from "./clock.ts";
import type { AskTranscribeResponse } from "../../../../../../src/domain/ask/conversation.js";
import { ASK_TEXT_MAX_CHARS, ASK_VOICE_MAX_SECONDS } from "../../../../../../src/domain/ask/conversation.js";
import { askGate } from "./gate.ts";
import { runAskCall } from "./call.ts";
import { runVoiceModel } from "./provider.ts";
import { voiceNeuronsOf, voiceReserveNeuronsOf } from "./pricing.ts";
import { releaseAskUserCount, reserveAskUserCount } from "./limits.ts";
import { unavailableReasonOf } from "./understand.ts";

/** نسخة تعليمات الصوت (نص `initial_prompt`) — تدخل في سجل الطلبات. */
export const ASK_VOICE_PROMPT_VERSION = "voice-1";

/**
 * كلمات مالية قصيرة من معجم «اسأل مايكرو» (§3 من 2-UNDERSTANDING.md) تساعد
 * النموذج على المصطلح المحلي. بلا أسماء أشخاص ولا أرقام ولا بيانات مشروع.
 */
export const ASK_VOICE_INITIAL_PROMPT =
  "مصاري، كاش، درج، بنك، حساب، فيزا، كليك، بعت، مبيعات، دفعت، صرفت، مصروف، مصاريف، قبضت، سددت، بالدين، ربح، خسارة، طلب، زبون، عربون، كهربا، مي، طحين، سكر، زبدة، كرتون، بنزين، راتب، اشتراك، إعلان";

/** بايتات إلى base64 بدفعات (الدالة الأصلية لا تتحمل مليوني بايت في نداء واحد). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

/**
 * التفريغ كله بعد قراءة الجسم والتحقق من نوعه وحجمه في المسار.
 */
export async function transcribeAsk(
  db: Db,
  env: Pick<Env, "AI">,
  identityId: string,
  audio: Uint8Array,
  now: number,
): Promise<AskTranscribeResponse> {
  const gate = await askGate(db, env, identityId, undefined, "voice");
  if (!gate.ok) return { status: "unavailable", reason: gate.reason };
  const windowStart = ammanDayStartMs(now);
  if (
    !(await reserveAskUserCount(db, identityId, windowStart, "voice_count", gate.settings.userDailyVoice))
  ) {
    return { status: "unavailable", reason: "daily_limit" };
  }
  const release = async (): Promise<void> => releaseAskUserCount(db, identityId, windowStart, "voice_count");
  try {
    const call = await runAskCall(
      db,
      {
        task: "voice",
        model: gate.settings.modelVoice,
        promptVersion: ASK_VOICE_PROMPT_VERSION,
        estimatedNeurons: voiceReserveNeuronsOf(audio.byteLength),
        dailyNeuronsCap: gate.settings.dailyNeuronsCap,
        now,
      },
      async () => {
        const outcome = await runVoiceModel(env.AI!, {
          model: gate.settings.modelVoice,
          audio: bytesToBase64(audio),
          initialPrompt: ASK_VOICE_INITIAL_PROMPT,
        });
        return {
          value: outcome,
          outcome: "ok",
          neurons: voiceNeuronsOf(outcome.duration),
          tokensIn: null,
          tokensOut: null,
        };
      },
    );
    if (!call.ok) {
      await release();
      return { status: "unavailable", reason: "capacity" };
    }
    const { text, duration } = call.value;
    /* الصمت والطول استُهلكا نداءً حقيقياً عند المزوّد، فيبقيان على عدّاد المستخدم. */
    if (duration !== null && duration > ASK_VOICE_MAX_SECONDS) return { status: "too_long" };
    if (text.length === 0) return { status: "no_speech" };
    return {
      status: "ok",
      text: text.slice(0, ASK_TEXT_MAX_CHARS),
      seconds: duration ?? ASK_VOICE_MAX_SECONDS,
    };
  } catch (error) {
    await release();
    return { status: "unavailable", reason: unavailableReasonOf(error) };
  }
}
