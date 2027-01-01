/**
 * باب «اسأل مايكرو» المشترك (أمر خادم المساعد الذكي 31/12/2026 — ذ2): كل
 * مسار جديد يمرّ من هنا قبل أي عمل.
 *
 * الترتيب مقصود: صاحب مشروع مانج وحده، ثم المفتاح والربط (المطفأ لا يطلب
 * موافقة)، ثم الإذن بنسخته الحالية. المساعد والصوت لكل منهما مفتاحه.
 * بلا الترحيل 0060: الإعدادات غير موجودة فالمساعد مطفأ، ولا شيء ينكسر.
 */
import type { Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { HttpError } from "../../../http.ts";
import {
  ASK_CONSENT_VERSION,
  type AskAssistantStatus,
  type AskUnavailableReason,
} from "../../../../../../src/domain/ask/conversation.js";
import { isMissingRelationError, readAskSettings, type AskSettings } from "./settings.ts";
import { ammanDayStartMs } from "./clock.ts";

export type AskConsentState = AskAssistantStatus["consent"];

export type AskGateResult =
  | { ok: true; identityId: string; projectId: string; settings: AskSettings }
  | { ok: false; reason: AskUnavailableReason };

/** هل ربط Workers AI موجود؟ غيابه يعني «مطفأ» مهما كان المفتاح. */
export function askAiBound(env: Pick<Env, "AI">): boolean {
  return env.AI !== undefined && env.AI !== null;
}

/**
 * مشروع مانج للطالب وحده (قاعدة R-24: مشروع واحد لكل حساب). `claimed` هو
 * ما يكرره الطلب في `workspaceId`: لا يجوز إلا أن يساوي مشروع الطالب —
 * مشروع غيره ومعرّف مجهول و«لا مشروع بعد» كلها 404 واحدة.
 */
export async function askRequireProject(db: Db, identityId: string, claimed: unknown): Promise<string> {
  if (claimed !== undefined && claimed !== null && typeof claimed !== "string") {
    throw new HttpError(400, "bad_request", { field: "workspaceId" });
  }
  const row = await db
    .prepare("SELECT id FROM project WHERE owner_account_id = ?")
    .bind(identityId)
    .first<{ id: string }>();
  if (row === null || (typeof claimed === "string" && claimed.length > 0 && claimed !== row.id)) {
    throw new HttpError(404, "not_found", { surface: "ask_manage_project" });
  }
  return row.id;
}

interface ConsentRow {
  revoked_at: number | null;
  consent_version: number;
}

/** حالة الإذن: never / revoked / outdated (نسخة أقدم) / granted. */
export async function readAskConsent(
  db: Db,
  identityId: string,
): Promise<{ state: AskConsentState; version: number }> {
  let row: ConsentRow | null;
  try {
    row = await db
      .prepare("SELECT revoked_at, consent_version FROM ask_consent WHERE identity_id = ?")
      .bind(identityId)
      .first<ConsentRow>();
  } catch (error) {
    /* بلا الترحيل 0060: لا عمود نسخة، فكل موافقة قديمة نسختها 0. */
    if (!isMissingRelationError(error)) throw error;
    row = await db
      .prepare("SELECT revoked_at, 0 AS consent_version FROM ask_consent WHERE identity_id = ?")
      .bind(identityId)
      .first<ConsentRow>();
  }
  if (row === null) return { state: "never", version: 0 };
  if (row.revoked_at !== null) return { state: "revoked", version: Number(row.consent_version) };
  const version = Number(row.consent_version);
  if (version < ASK_CONSENT_VERSION) return { state: "outdated", version };
  return { state: "granted", version };
}

/** عدد شروحات اليوم للمستخدم (نافذة عمّان) — 0 بلا صف أو بلا عمود. */
export async function readAdviceUsedToday(db: Db, identityId: string, now: number): Promise<number> {
  const row = await db
    .prepare("SELECT question_count FROM ask_daily_usage WHERE identity_id = ? AND window_start = ?")
    .bind(identityId, ammanDayStartMs(now))
    .first<{ question_count: number }>();
  return Number(row?.question_count ?? 0);
}

export interface AskUsageToday {
  advice: number;
  understand: number;
  voice: number;
}

/** العدّاد اليومي للمستخدم كله (0 بلا صف). */
export async function readAskUsageToday(db: Db, identityId: string, now: number): Promise<AskUsageToday> {
  const row = await db
    .prepare(
      "SELECT question_count, understand_count, voice_count FROM ask_daily_usage WHERE identity_id = ? AND window_start = ?",
    )
    .bind(identityId, ammanDayStartMs(now))
    .first<{ question_count: number; understand_count: number; voice_count: number }>();
  return {
    advice: Number(row?.question_count ?? 0),
    understand: Number(row?.understand_count ?? 0),
    voice: Number(row?.voice_count ?? 0),
  };
}

/**
 * الباب المشترك لمسارات المساعد (أو الصوت حين `kind = "voice"`). يعيد سبب
 * التعذّر إن كان، وإلا هوية الطالب ومشروعه وإعداداته المقروءة مرة واحدة.
 */
export async function askGate(
  db: Db,
  env: Pick<Env, "AI">,
  identityId: string,
  claimedProjectId: unknown,
  kind: "assistant" | "voice",
): Promise<AskGateResult> {
  const projectId = await askRequireProject(db, identityId, claimedProjectId);
  const settings = await readAskSettings(db);
  const switchedOn = kind === "voice" ? settings.voiceEnabled : settings.assistantEnabled;
  if (!settings.present || !switchedOn || !askAiBound(env)) return { ok: false, reason: "off" };
  const consent = await readAskConsent(db, identityId);
  if (consent.state !== "granted") return { ok: false, reason: "consent_needed" };
  return { ok: true, identityId, projectId, settings };
}

/** GET /api/ask/assistant — الحالة كما هي في الحقيقة. */
export async function readAskAssistantStatus(
  db: Db,
  env: Pick<Env, "AI">,
  identityId: string,
  now: number,
): Promise<AskAssistantStatus> {
  const settings = await readAskSettings(db);
  const bound = askAiBound(env);
  return {
    enabled: settings.present && settings.assistantEnabled && bound,
    voiceEnabled: settings.present && settings.voiceEnabled && bound,
    consent: (await readAskConsent(db, identityId)).state,
    adviceUsed: await readAdviceUsedToday(db, identityId, now),
    adviceLimit: settings.userDailyAdvice,
  };
}
