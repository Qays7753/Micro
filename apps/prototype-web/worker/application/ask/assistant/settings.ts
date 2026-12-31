/**
 * إعدادات «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026 — ذ1): القراءة
 * في مكان واحد. كل مسار يريد أن يعرف «هل المساعد يعمل؟ وأي نموذج؟ وما
 * السقوف؟» يمرّ من هنا.
 *
 * القاعدة قبل الترحيل 0060: الجدول غائب، فالمساعد والصوت مطفأان ولا شيء
 * ينكسر — القارئ يعيد القيم الافتراضية مع `present = false`، ولا يتحول
 * الخطأ إلى «يعمل» ولا إلى فشل للمسار.
 */
import type { Db } from "../../../db/db.ts";

export interface AskSettings {
  assistantEnabled: boolean;
  voiceEnabled: boolean;
  modelUnderstand: string;
  modelExplain: string;
  modelFallback: string;
  modelVoice: string;
  dailyNeuronsCap: number;
  userDailyAdvice: number;
  userDailyUnderstand: number;
  userDailyVoice: number;
  updatedAt: number;
  updatedBy: string | null;
  /** الجدول موجود (الترحيل 0060 مطبَّق). */
  present: boolean;
}

/** القيم الافتراضية نفسها التي يكتبها الترحيل: مطفأ، والأرخص أولاً. */
export const ASK_SETTINGS_DEFAULTS: Omit<AskSettings, "present"> = Object.freeze({
  assistantEnabled: false,
  voiceEnabled: false,
  modelUnderstand: "@cf/ibm-granite/granite-4.0-h-micro",
  modelExplain: "@cf/ibm-granite/granite-4.0-h-micro",
  modelFallback: "@cf/zai-org/glm-4.7-flash",
  modelVoice: "@cf/openai/whisper-large-v3-turbo",
  dailyNeuronsCap: 9000,
  userDailyAdvice: 20,
  userDailyUnderstand: 200,
  userDailyVoice: 60,
  updatedAt: 0,
  updatedBy: null,
});

interface AskSettingsRow {
  assistant_enabled: boolean;
  voice_enabled: boolean;
  model_understand: string;
  model_explain: string;
  model_fallback: string;
  model_voice: string;
  daily_neurons_cap: number;
  user_daily_advice: number;
  user_daily_understand: number;
  user_daily_voice: number;
  updated_at: number;
  updated_by: string | null;
}

/** هل الخطأ «الجدول أو العمود غير موجود»؟ (42P01 جدول، 42703 عمود) */
export function isMissingRelationError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "42P01" || code === "42703";
}

/** هل جدول الإعدادات موجود؟ (الترحيل 0060 مطبَّق) */
export async function askSettingsTableExists(db: Db): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM information_schema.tables " +
        "WHERE table_schema = current_schema() AND table_name = 'ask_settings'",
    )
    .first<{ n: number }>();
  return Number(row?.n ?? 0) > 0;
}

/** قراءة الإعدادات — المكان الواحد. بلا الجدول: الافتراضي المطفأ. */
export async function readAskSettings(db: Db): Promise<AskSettings> {
  try {
    const row = await db
      .prepare(
        "SELECT assistant_enabled, voice_enabled, model_understand, model_explain, model_fallback, model_voice, " +
          "daily_neurons_cap, user_daily_advice, user_daily_understand, user_daily_voice, updated_at, updated_by " +
          "FROM ask_settings WHERE id = 1",
      )
      .first<AskSettingsRow>();
    if (row === null) return { ...ASK_SETTINGS_DEFAULTS, present: true };
    return {
      assistantEnabled: Boolean(row.assistant_enabled),
      voiceEnabled: Boolean(row.voice_enabled),
      modelUnderstand: row.model_understand,
      modelExplain: row.model_explain,
      modelFallback: row.model_fallback,
      modelVoice: row.model_voice,
      dailyNeuronsCap: Number(row.daily_neurons_cap),
      userDailyAdvice: Number(row.user_daily_advice),
      userDailyUnderstand: Number(row.user_daily_understand),
      userDailyVoice: Number(row.user_daily_voice),
      updatedAt: Number(row.updated_at),
      updatedBy: row.updated_by,
      present: true,
    };
  } catch (error) {
    if (isMissingRelationError(error)) return { ...ASK_SETTINGS_DEFAULTS, present: false };
    throw error;
  }
}
