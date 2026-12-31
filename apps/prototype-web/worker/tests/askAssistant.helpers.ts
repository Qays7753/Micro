/**
 * أدوات اختبارات «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026) — مشتركة
 * بين ملفات ask.assistant.*.test.ts. الحامل يفرّغ كل الجداول قبل كل اختبار،
 * وصف `ask_settings` الذي يزرعه الترحيل يذهب معها، فكل اختبار يريد مساعداً
 * يعمل يزرع صف الإعدادات نفسه.
 */
import type { Db } from "../db/db.ts";
import { apiPost, rawDb, type WorkerInstance } from "./harness.ts";

export type AskAiMockEnv = {
  AI: { fetch: (input: Request | string, init?: RequestInit) => Promise<Response> };
};

/** بيئة فيها ربط `AI` — الحامل يحقن المزوّد الوهمي خلف الاسم نفسه. */
export function aiEnv(): AskAiMockEnv {
  return {
    AI: { fetch: async () => new Response("{}", { headers: { "content-type": "application/json" } }) },
  };
}

/** زرع/تعديل صف الإعدادات الواحد (id = 1). */
export async function setAskSettings(
  db: Db,
  values: {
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
  },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO ask_settings (id, assistant_enabled, voice_enabled) VALUES (1, ?, ?) " +
        "ON CONFLICT (id) DO UPDATE SET assistant_enabled = EXCLUDED.assistant_enabled, voice_enabled = EXCLUDED.voice_enabled",
    )
    .bind(values.assistantEnabled === true, values.voiceEnabled === true)
    .run();
  const sets: string[] = [];
  const binds: unknown[] = [];
  const columns: Array<[string, unknown]> = [
    ["model_understand", values.modelUnderstand],
    ["model_explain", values.modelExplain],
    ["model_fallback", values.modelFallback],
    ["model_voice", values.modelVoice],
    ["daily_neurons_cap", values.dailyNeuronsCap],
    ["user_daily_advice", values.userDailyAdvice],
    ["user_daily_understand", values.userDailyUnderstand],
    ["user_daily_voice", values.userDailyVoice],
  ];
  for (const [column, value] of columns) {
    if (value === undefined) continue;
    sets.push(`${column} = ?`);
    binds.push(value);
  }
  if (sets.length > 0) {
    await db
      .prepare(`UPDATE ask_settings SET ${sets.join(", ")} WHERE id = 1`)
      .bind(...binds)
      .run();
  }
}

/** مشروع مانج حقيقي عبر مساره، ومعرّفه من القاعدة. */
export async function setupManageProject(
  worker: WorkerInstance,
  cookie: string,
  label: string,
): Promise<string> {
  const setup = await apiPost(worker, cookie, "/api/manage-v2/setup", {
    requestId: `ask-setup-${label}`,
    projectName: `مشروع ${label}`,
    boxes: [{ kind: "cash", opening: { openingFils: 30_000 } }],
  });
  if (setup.status !== 200) throw new Error(`manage setup failed: ${setup.status} ${await setup.text()}`);
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM project WHERE name = ?")
    .bind(`مشروع ${label}`)
    .first<{ id: string }>();
  if (!row) throw new Error("manage project missing");
  return row.id;
}

/** هوية بريد من القاعدة. */
export async function identityIdOf(worker: WorkerInstance, email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`identity ${email} missing`);
  return row.id;
}
