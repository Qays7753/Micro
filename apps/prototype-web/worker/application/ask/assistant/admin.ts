/**
 * إدارة «المساعد الذكي» (أمر خادم المساعد الذكي 31/12/2026 — ذ8): القراءة
 * الواحدة لصفحة الإدارة (الإعدادات، والحالة الصادقة، واستهلاك آخر 30 يوماً،
 * وأسئلة التحسين)، وتحديث الإعدادات بتدقيق كل تغيير بالقيمة قبل وبعد.
 *
 * الحقيقة لا التمنّي: المفتاح مُشغَّل بلا ربط `AI` في بيئة النشر لا يعني
 * «يعمل» — الحالة `no_binding` تقول السبب. وبلا الترحيل 0060 الحالة
 * `unavailable` والحفظ يرمي `AskAdminUnavailableError` فلا يقول «تم».
 *
 * لا نص سؤال ولا جواب يمرّ من هنا: الاستهلاك أعداد من سجل الطلبات (وهو بلا
 * نصوص أصلاً)، والنص الوحيد المعروض نص أسئلة التحسين التي كتبها المستخدم
 * بنفسه ليقرأها المدير.
 */
import { audit } from "../../../audit.ts";
import { withDbTransaction, type Db } from "../../../db/db.ts";
import type { Env } from "../../../env.ts";
import { utcDayStartMs } from "./clock.ts";
import { ASK_MODEL_IDS, ASK_VOICE_MODEL } from "./models.ts";
import { listImprovementQuestions } from "./improve.ts";
import {
  isMissingRelationError,
  readAskSettings,
  askSettingsTableExists,
  type AskSettings,
} from "./settings.ts";
import { askAiBound } from "./gate.ts";
import { readAskUsageTotal } from "./limits.ts";

/** نافذة الاستهلاك المعروضة في صفحة الإدارة. */
export const ASK_ADMIN_USAGE_DAYS = 30;
const DAY_MS = 86_400_000;

/** حالتان صادقتان لكل مفتاح: مطفأ، أو مشغَّل بلا ربط الذكاء فلا يعمل، أو يعمل. */
export type AskAdminState = "off" | "no_binding" | "on" | "unavailable";

export interface AskAdminSettingsPatch {
  assistantEnabled?: boolean;
  voiceEnabled?: boolean;
  modelUnderstand?: string;
  modelExplain?: string;
  modelFallback?: string;
  modelVoice?: string;
  dailyNeuronsCap?: number;
  userDailyAdvice?: number;
  userDailyUnderstand?: number;
  userDailyVoice?: number;
}

/** حدود الأرقام نفسها التي يفرضها الترحيل 0060 على الجدول. */
const CAP_RANGES: Record<
  "dailyNeuronsCap" | "userDailyAdvice" | "userDailyUnderstand" | "userDailyVoice",
  [number, number]
> = {
  dailyNeuronsCap: [0, 10_000_000],
  userDailyAdvice: [0, 1000],
  userDailyUnderstand: [0, 10_000],
  userDailyVoice: [0, 1000],
};

const BOOLEAN_KEYS = ["assistantEnabled", "voiceEnabled"] as const;
const MODEL_KEYS = ["modelUnderstand", "modelExplain", "modelFallback"] as const;

const COLUMNS: Record<keyof AskAdminSettingsPatch, string> = {
  assistantEnabled: "assistant_enabled",
  voiceEnabled: "voice_enabled",
  modelUnderstand: "model_understand",
  modelExplain: "model_explain",
  modelFallback: "model_fallback",
  modelVoice: "model_voice",
  dailyNeuronsCap: "daily_neurons_cap",
  userDailyAdvice: "user_daily_advice",
  userDailyUnderstand: "user_daily_understand",
  userDailyVoice: "user_daily_voice",
};

export class AskAdminUnavailableError extends Error {
  constructor() {
    super("ask_admin_unavailable");
    this.name = "AskAdminUnavailableError";
  }
}

/** الحالة الصادقة لمفتاح: بلا ترحيل لا شيء متاح؛ والمفتاح لا «يعمل» بلا ربط. */
export function askStateOf(
  settings: AskSettings,
  aiBound: boolean,
  kind: "assistant" | "voice",
): AskAdminState {
  if (!settings.present) return "unavailable";
  const switchedOn = kind === "assistant" ? settings.assistantEnabled : settings.voiceEnabled;
  if (!switchedOn) return "off";
  return aiBound ? "on" : "no_binding";
}

/**
 * التحقق من تصحيح الإعدادات: المفاتيح المسموحة حصراً، والقيم من قوائم
 * النماذج وحدود الترحيل نفسها. دالة خالصة تعيد الحقل الخاطئ أو لا شيء.
 */
export function parseAskSettingsPatch(
  raw: unknown,
): { ok: true; patch: AskAdminSettingsPatch } | { ok: false; field: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, field: "settings" };
  const record = raw as Record<string, unknown>;
  const patch: AskAdminSettingsPatch = {};
  for (const [key, value] of Object.entries(record)) {
    if (!Object.prototype.hasOwnProperty.call(COLUMNS, key)) return { ok: false, field: `settings.${key}` };
    if ((BOOLEAN_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== "boolean") return { ok: false, field: `settings.${key}` };
      (patch as Record<string, unknown>)[key] = value;
      continue;
    }
    if ((MODEL_KEYS as readonly string[]).includes(key)) {
      if (typeof value !== "string" || !ASK_MODEL_IDS.includes(value))
        return { ok: false, field: `settings.${key}` };
      (patch as Record<string, unknown>)[key] = value;
      continue;
    }
    if (key === "modelVoice") {
      if (value !== ASK_VOICE_MODEL) return { ok: false, field: "settings.modelVoice" };
      (patch as Record<string, unknown>)[key] = value;
      continue;
    }
    const range = CAP_RANGES[key as keyof typeof CAP_RANGES];
    if (typeof value !== "number" || !Number.isInteger(value) || value < range[0] || value > range[1]) {
      return { ok: false, field: `settings.${key}` };
    }
    (patch as Record<string, unknown>)[key] = value;
  }
  return { ok: true, patch };
}

interface SettingChange {
  key: keyof AskAdminSettingsPatch;
  before: unknown;
  after: unknown;
}

/** الفروق الفعلية فقط: مفتاح بقيمته نفسه ليس تغييراً ولا يُسجَّل. */
function changesOf(current: AskSettings, patch: AskAdminSettingsPatch): SettingChange[] {
  const changes: SettingChange[] = [];
  for (const [key, after] of Object.entries(patch) as Array<[keyof AskAdminSettingsPatch, unknown]>) {
    const before = current[key as keyof AskSettings];
    if (before === after) continue;
    changes.push({ key, before, after });
  }
  return changes;
}

export interface AskAdminImprovement {
  id: string;
  text: string;
  createdAt: number;
  handledAt: number | null;
}

export interface AskAdminUsage {
  days: number;
  requests: number;
  ok: number;
  rejected: number;
  failed: number;
  neurons: number;
  outcomes: Record<string, number>;
  tasks: Record<string, number>;
  /** استهلاك اليوم (نافذة UTC) من سقف الحساب. */
  today: { cap: number; used: number; reserved: number };
  /** سلسلة الأيام الثلاثين: اليوم والعدد والاستهلاك (الأيام الخالية أصفار). */
  series: Array<{ day: string; requests: number; neurons: number }>;
}

const EMPTY_USAGE: AskAdminUsage = {
  days: ASK_ADMIN_USAGE_DAYS,
  requests: 0,
  ok: 0,
  rejected: 0,
  failed: 0,
  neurons: 0,
  outcomes: {},
  tasks: {},
  today: { cap: 0, used: 0, reserved: 0 },
  series: [],
};

function emptyUsage(now: number, cap: number): AskAdminUsage {
  const todayStart = utcDayStartMs(now);
  const series: AskAdminUsage["series"] = [];
  for (let index = ASK_ADMIN_USAGE_DAYS - 1; index >= 0; index -= 1) {
    series.push({
      day: new Date(todayStart - index * DAY_MS).toISOString().slice(0, 10),
      requests: 0,
      neurons: 0,
    });
  }
  return { ...EMPTY_USAGE, today: { cap, used: 0, reserved: 0 }, series };
}

/** استهلاك آخر 30 يوماً من سجل الطلبات — أعداد فقط، بلا نصوص. */
export async function readAskAdminUsage(db: Db, now: number, cap: number): Promise<AskAdminUsage> {
  const usage = emptyUsage(now, cap);
  const since = utcDayStartMs(now) - (ASK_ADMIN_USAGE_DAYS - 1) * DAY_MS;
  try {
    const outcomes = await db
      .prepare(
        "SELECT outcome, COUNT(*)::int AS n FROM ask_call_log WHERE called_at >= ? AND outcome <> 'reserved' GROUP BY outcome",
      )
      .bind(since)
      .all<{ outcome: string; n: number }>();
    const tasks = await db
      .prepare(
        "SELECT task, COUNT(*)::int AS n FROM ask_call_log WHERE called_at >= ? AND outcome <> 'reserved' " +
          "AND outcome NOT LIKE 'rejected:%' GROUP BY task",
      )
      .bind(since)
      .all<{ task: string; n: number }>();
    const byDay = await db
      .prepare(
        "SELECT (called_at / ?)::bigint AS day_index, COUNT(*)::int AS n, COALESCE(SUM(neurons), 0)::int AS neurons " +
          "FROM ask_call_log WHERE called_at >= ? AND outcome <> 'reserved' AND outcome NOT LIKE 'rejected:%' " +
          "GROUP BY 1 ORDER BY 1",
      )
      .bind(DAY_MS, since)
      .all<{ day_index: number; n: number; neurons: number }>();
    const todayStart = utcDayStartMs(now);
    const series = usage.series.map(item => ({ ...item }));
    for (const row of byDay.results) {
      const index = series.findIndex(
        item => Math.floor(Date.parse(`${item.day}T00:00:00Z`) / DAY_MS) === Number(row.day_index),
      );
      if (index >= 0)
        series[index] = { ...series[index]!, requests: Number(row.n), neurons: Number(row.neurons) };
    }
    for (const row of outcomes.results) usage.outcomes[row.outcome] = Number(row.n);
    for (const row of tasks.results) usage.tasks[row.task] = Number(row.n);
    /* النداء = سطر واحد في السجل؛ والجواب المرفوض سطر إضافي `rejected:<رمز>` بجانب
     * ندائه الناجح `ok`، فلا يُعدّ نداءً. إذن: النداءات = كل السطور ما عدا
     * سطور الرفض، والناجحة = ok − المرفوضة، وفشل المزوّد = الباقي؛ ومجموع
     * النجاح والرفض والفشل يساوي النداءات (مراجعة الإغلاق 01/01/2027). */
    const rejectedRows = Object.entries(usage.outcomes)
      .filter(([outcome]) => outcome.startsWith("rejected:"))
      .reduce((sum, [, count]) => sum + count, 0);
    for (const [outcome, count] of Object.entries(usage.outcomes)) {
      if (outcome.startsWith("rejected:")) {
        usage.rejected += count;
        continue;
      }
      usage.requests += count;
      if (outcome === "ok") usage.ok += count;
      else usage.failed += count;
    }
    usage.ok = Math.max(0, usage.ok - rejectedRows);
    const total = await readAskUsageTotal(db, todayStart);
    usage.neurons = series.reduce((sum, item) => sum + item.neurons, 0);
    usage.today = { cap, used: total.used, reserved: total.reserved };
    usage.series = series;
    return usage;
  } catch (error) {
    if (isMissingRelationError(error)) return usage;
    throw error;
  }
}

export interface AskAdminOverview {
  settings: Omit<AskSettings, "present">;
  state: { assistant: AskAdminState; voice: AskAdminState };
  aiBound: boolean;
  migrationApplied: boolean;
  models: readonly string[];
  voiceModels: readonly string[];
  usage: AskAdminUsage;
  improvements: AskAdminImprovement[];
}

/** القراءة الواحدة لصفحة الإدارة. */
export async function readAskAdminOverview(
  db: Db,
  env: Pick<Env, "AI">,
  now: number,
): Promise<AskAdminOverview> {
  const migrationApplied = await askSettingsTableExists(db);
  const settings = await readAskSettings(db);
  const aiBound = askAiBound(env);
  return {
    settings: {
      assistantEnabled: settings.assistantEnabled,
      voiceEnabled: settings.voiceEnabled,
      modelUnderstand: settings.modelUnderstand,
      modelExplain: settings.modelExplain,
      modelFallback: settings.modelFallback,
      modelVoice: settings.modelVoice,
      dailyNeuronsCap: settings.dailyNeuronsCap,
      userDailyAdvice: settings.userDailyAdvice,
      userDailyUnderstand: settings.userDailyUnderstand,
      userDailyVoice: settings.userDailyVoice,
      updatedAt: settings.updatedAt,
      updatedBy: settings.updatedBy,
    },
    state: {
      assistant: askStateOf(settings, aiBound, "assistant"),
      voice: askStateOf(settings, aiBound, "voice"),
    },
    aiBound,
    migrationApplied,
    models: ASK_MODEL_IDS,
    voiceModels: [ASK_VOICE_MODEL],
    usage: migrationApplied
      ? await readAskAdminUsage(db, now, settings.dailyNeuronsCap)
      : emptyUsage(now, settings.dailyNeuronsCap),
    improvements: migrationApplied
      ? [...(await listImprovementQuestions(db, false)), ...(await listImprovementQuestions(db, true))]
      : [],
  };
}

/**
 * تحديث الإعدادات: الفروق الفعلية فقط، وفي معاملة واحدة مع تدقيق كل تغيير
 * بالقيمة قبل وبعد والسبب. بلا الترحيل يرمي `AskAdminUnavailableError` فلا
 * يقول «تم». يعيد الإعدادات الجديدة ومفاتيح ما تغيّر فقط.
 */
export async function updateAskSettings(
  db: Db,
  adminIdentityId: string,
  patch: AskAdminSettingsPatch,
  reason: string,
  now: number,
): Promise<{ settings: AskSettings; changes: Array<keyof AskAdminSettingsPatch> }> {
  if (!(await askSettingsTableExists(db))) throw new AskAdminUnavailableError();
  return withDbTransaction(db, async tx => {
    const current = await readAskSettings(tx);
    const changes = changesOf(current, patch);
    if (changes.length === 0) return { settings: current, changes: [] };
    /* السطر الواحد: تحديث، وإن كان غائباً (قاعدة فارغة) يُنشأ بالقيم
     * المتغيرة وحدها والباقي بقيم الجدول الافتراضية — فلا يضيع التغيير بصمت. */
    const columns = changes.map(change => COLUMNS[change.key]);
    const values = columns.map(() => "?").join(", ");
    const assignments = columns.map(column => `${column} = EXCLUDED.${column}`).join(", ");
    await tx
      .prepare(
        `INSERT INTO ask_settings (id, ${columns.join(", ")}, updated_at, updated_by) VALUES (1, ${values}, ?, ?) ` +
          `ON CONFLICT (id) DO UPDATE SET ${assignments}, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
      )
      .bind(...changes.map(change => change.after), now, adminIdentityId)
      .run();
    for (const change of changes) {
      await audit(
        tx,
        {
          actorIdentityId: adminIdentityId,
          action: "admin_ask_setting_update",
          objectType: "ask_settings",
          objectId: change.key,
          result: "success",
          meta: { key: change.key, before: change.before, after: change.after, reason },
        },
        now,
      );
    }
    return { settings: await readAskSettings(tx), changes: changes.map(change => change.key) };
  });
}

/** هل سؤال التحسين موجود وما حالته؟ (null إن لم يوجد؛ والجدول الغائب يرمي.) */
async function improvementState(db: Db, id: string): Promise<boolean | null> {
  try {
    const row = await db
      .prepare("SELECT handled_at IS NOT NULL AS handled FROM ask_improvement_question WHERE id = ?")
      .bind(id)
      .first<{ handled: boolean }>();
    return row === null ? null : Boolean(row.handled);
  } catch (error) {
    if (isMissingRelationError(error)) throw new AskAdminUnavailableError();
    throw error;
  }
}

/** تعليم «تمت المعالجة» أو الترجاع عنه، مع سطر تدقيق بالقيمة قبل وبعد وبلا نص السؤال. */
export async function setAskImprovementHandled(
  db: Db,
  adminIdentityId: string,
  id: string,
  handled: boolean,
  now: number,
): Promise<{ handledAt: number | null } | null> {
  const before = await improvementState(db, id);
  if (before === null) return null;
  if (before === handled) return { handledAt: handled ? now : null };
  return withDbTransaction(db, async tx => {
    const result = await tx
      .prepare("UPDATE ask_improvement_question SET handled_at = ? WHERE id = ?")
      .bind(handled ? now : null, id)
      .run();
    if (Number(result.meta.changes ?? 0) !== 1) return null;
    await audit(
      tx,
      {
        actorIdentityId: adminIdentityId,
        action: "admin_ask_improvement_handled",
        objectType: "ask_improvement_question",
        objectId: id,
        result: "success",
        meta: { before, after: handled },
      },
      now,
    );
    return { handledAt: handled ? now : null };
  });
}
