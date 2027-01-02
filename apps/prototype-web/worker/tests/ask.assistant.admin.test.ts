/**
 * أمر خادم المساعد الذكي (31/12/2026) — ذ8: مسارات إدارة «المساعد الذكي».
 *
 * القبول (نص الأمر): غير المدير يأخذ الرفض نفسه في مسارات الإدارة. وتغيير
 * السقف يسري على الطلب التالي. وكل تغيير في سجل الإدارة بالقيمة قبل وبعد.
 * والتشغيل بلا ربط AI يعرض السبب ولا يقول «يعمل». ولا نص سؤال في الصفحة
 * إلا أسئلة التحسين.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  apiGet,
  apiPost,
  rawDb,
  signInAs,
  startWorker,
  type AskAiMock,
  type WorkerInstance,
} from "./harness.ts";
import { setupManageProject } from "./askAssistant.helpers.ts";

let worker: WorkerInstance;
let aiMock: AskAiMock;
let adminCookie: string;
let userCookie: string;
let userProjectId: string;

const ADMIN_EMAIL = "ask-adm-admin@example.test";
const USER_EMAIL = "ask-adm-user@example.test";

async function grantAdmin(): Promise<void> {
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind(ADMIN_EMAIL)
    .run();
}

async function overview(cookie: string): Promise<Response> {
  return apiGet(worker, cookie, "/api/admin/ask");
}

async function putSettings(
  cookie: string,
  settings: Record<string, unknown>,
  reason = "تجربة الإعداد",
): Promise<Response> {
  return worker.fetch("/api/admin/ask", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
      "idempotency-key": `ask-adm-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify({ settings, reason }),
  });
}

async function auditRows(action: string): Promise<Array<Record<string, unknown>>> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT action, object_type, object_id, result, meta_json FROM network_audit_event WHERE action = ? ORDER BY id",
    )
    .bind(action)
    .all<Record<string, unknown>>();
  return rows.results;
}

/** إعادة تطبيق 0060 كاملاً بعد حذفه في اختبار «بلا الترحيل» (كل عباراته idempotent). */
async function reapply0060(): Promise<void> {
  const db = await rawDb(worker);
  const sql = readFileSync(new URL("../db/migrations-pg/0060_ask_assistant.sql", import.meta.url), "utf8");
  const statements = sql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0);
  for (const statement of statements) await db.prepare(statement).run();
}

/** رد جاهز للاستشارة: مصدر الأرقام الافتراضي غير متاح (عمل الوكيل الأول غير
 * مدموج)، فالحزمة بلا أرقام ومعها نقص بيانات — والجواب السليم يذكر النقص في
 * أول جملة ولا يذكر رقماً. */
const SOUND_ANSWER = {
  answer: "نقص البيانات: أرقام الوضع العام غير متاحة الآن.",
  reasoning: "",
  used: [],
  need: [],
  ask: null,
  ask_options: [],
  remember: null,
  outside: false,
};

async function consultOnce(): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await apiPost(worker, userCookie, "/api/ask/explain", {
    workspaceId: userProjectId,
    mode: "consult",
    text: "شو الوضع العام؟",
    recent: [],
    topic: "general",
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("ذ8: مسارات إدارة المساعد الذكي", () => {
  beforeEach(async () => {
    aiMock = { nextResult: SOUND_ANSWER, calls: [] };
    worker = await startWorker({ ai: aiMock });
    const admin = await signInAs(worker, { sub: "ask-adm-admin", email: ADMIN_EMAIL });
    await grantAdmin();
    adminCookie = admin.cookieHeader;
    const user = await signInAs(worker, { sub: "ask-adm-user", email: USER_EMAIL });
    userCookie = user.cookieHeader;
    userProjectId = await setupManageProject(worker, user.cookieHeader, "الإدارة");
    await apiPost(worker, userCookie, "/api/ask/consent", { version: 1 });
  }, 60_000);

  afterEach(async () => {
    await worker.close();
  });

  it("غير المدير يأخذ الرفض نفسه في مسارات الإدارة، والزائر 401", async () => {
    // المرجع: رفض مسار إداري قائم.
    const reference = await apiGet(worker, userCookie, "/api/admin/problem-reports?offset=0");
    expect(reference.status).toBe(403);
    const referenceBody = (await reference.json()) as { error: { code: string; details: unknown } };
    const reads = [await overview(userCookie), await apiGet(worker, null, "/api/admin/ask")];
    expect(reads.map(response => response.status)).toEqual([403, 401]);
    const body = (await reads[0]!.json()) as { error: { code: string; details: unknown } };
    expect(body.error).toEqual(referenceBody.error);
    const writes = [
      await putSettings(userCookie, { assistantEnabled: true }),
      await apiPost(worker, userCookie, "/api/admin/ask/improvements/imp-0001/handled", { handled: true }),
      await worker.fetch("/api/admin/ask/improvements/imp-0001/handled", {
        method: "POST",
        headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1" },
        body: JSON.stringify({ handled: true }),
      }),
    ];
    expect(writes.map(response => response.status)).toEqual([403, 403, 401]);
    for (const response of writes.slice(0, 2)) {
      expect(((await response.json()) as { error: { code: string; details: unknown } }).error).toEqual(
        referenceBody.error,
      );
    }
    // رفض غير المدير لا يغيّر شيئاً ولا يكتب سجل إدارة.
    expect(await auditRows("admin_ask_setting_update")).toEqual([]);
    // الحامل يفرّغ الجداول بعد الترحيل، فلا سطر إعدادات إلا أن ينشئه تغيير
    // حقيقي: رفض غير المدير لا ينشئه ولا يشغّل شيئاً.
    const settings = await (
      await rawDb(worker)
    )
      .prepare("SELECT assistant_enabled FROM ask_settings WHERE id = 1")
      .first<{ assistant_enabled: boolean }>();
    expect(settings === null || settings.assistant_enabled === false).toBe(true);
  });

  it("القراءة: الحالة صادقة — مطفأ، ثم مشغَّل مع الربط فيقول «يعمل»، والنماذج من القائمة", async () => {
    const off = (await (await overview(adminCookie)).json()) as {
      settings: Record<string, unknown>;
      state: Record<string, string>;
      aiBound: boolean;
      migrationApplied: boolean;
      models: string[];
      voiceModels: string[];
    };
    expect(off.settings.assistantEnabled).toBe(false);
    expect(off.state.assistant).toBe("off");
    expect(off.state.voice).toBe("off");
    expect(off.aiBound).toBe(true);
    expect(off.migrationApplied).toBe(true);
    expect(off.models).toEqual([
      "@cf/ibm-granite/granite-4.0-h-micro",
      "@cf/zai-org/glm-4.7-flash",
      "@cf/google/gemma-4-26b-a4b-it",
    ]);
    expect(off.voiceModels).toEqual(["@cf/openai/whisper-large-v3-turbo"]);
    expect(off.settings.modelVoice).toBe("@cf/openai/whisper-large-v3-turbo");

    const on = await putSettings(adminCookie, { assistantEnabled: true, voiceEnabled: true });
    expect(on.status).toBe(200);
    const onBody = (await on.json()) as { state: Record<string, string>; changes: string[] };
    expect(onBody.state).toEqual({ assistant: "on", voice: "on" });
    expect(onBody.changes.sort()).toEqual(["assistantEnabled", "voiceEnabled"]);
    const read = (await (await overview(adminCookie)).json()) as {
      state: Record<string, string>;
      settings: { updatedAt: number };
    };
    expect(read.state).toEqual({ assistant: "on", voice: "on" });
    expect(read.settings.updatedAt).toBeGreaterThan(0);
  });

  it("التشغيل بلا ربط AI يُحفظ ويعرض السبب ولا يقول «يعمل»", async () => {
    // عامل بلا ربط AI: بيئة نشر لم يُربط فيها الذكاء بعد.
    const unbound = await startWorker();
    try {
      const unboundAdmin = await signInAs(unbound, {
        sub: "ask-adm-admin2",
        email: "ask-adm-admin2@example.test",
      });
      const db = await rawDb(unbound);
      await db
        .prepare(
          "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
            "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
        )
        .bind("ask-adm-admin2@example.test")
        .run();
      const before = (await (await apiGet(unbound, unboundAdmin.cookieHeader, "/api/admin/ask")).json()) as {
        aiBound: boolean;
        state: Record<string, string>;
      };
      expect(before.aiBound).toBe(false);

      const saved = await unbound.fetch("/api/admin/ask", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: unbound.origin,
          "x-micro-api": "1",
          cookie: unboundAdmin.cookieHeader,
          "idempotency-key": "ask-adm-unbound-1",
        },
        body: JSON.stringify({
          settings: { assistantEnabled: true, voiceEnabled: true },
          reason: "تجربة الإعداد",
        }),
      });
      expect(saved.status).toBe(200);
      const savedBody = (await saved.json()) as { state: Record<string, string>; changes: string[] };
      expect(savedBody.changes.sort()).toEqual(["assistantEnabled", "voiceEnabled"]);
      expect(savedBody.state).toEqual({ assistant: "no_binding", voice: "no_binding" });
      const read = (await (await apiGet(unbound, unboundAdmin.cookieHeader, "/api/admin/ask")).json()) as {
        state: Record<string, string>;
        settings: { assistantEnabled: boolean; voiceEnabled: boolean };
      };
      // المفتاحان مُشغَّلان فعلاً (حُفظا)، والحالة لا تقول «يعمل» بل السبب.
      expect(read.settings).toMatchObject({ assistantEnabled: true, voiceEnabled: true });
      expect(read.state).toEqual({ assistant: "no_binding", voice: "no_binding" });
    } finally {
      await unbound.close();
    }
  });

  it("كل تغيير في سجل الإدارة بالقيمة قبل وبعد والسبب، ولا سجل بلا تغيير، والقيم من القوائم", async () => {
    const changed = await putSettings(adminCookie, {
      assistantEnabled: true,
      dailyNeuronsCap: 5000,
      modelExplain: "@cf/zai-org/glm-4.7-flash",
    });
    expect(changed.status).toBe(200);
    const changedBody = (await changed.json()) as { changes: string[] };
    expect(changedBody.changes.sort()).toEqual(["assistantEnabled", "dailyNeuronsCap", "modelExplain"]);
    const rows = await auditRows("admin_ask_setting_update");
    expect(rows).toHaveLength(3);
    const metaOf = (key: string): Record<string, unknown> =>
      JSON.parse(String(rows.find(row => row.object_id === key)?.meta_json)) as Record<string, unknown>;
    expect(metaOf("assistantEnabled")).toEqual({
      key: "assistantEnabled",
      before: false,
      after: true,
      reason: "تجربة الإعداد",
    });
    expect(metaOf("dailyNeuronsCap")).toEqual({
      key: "dailyNeuronsCap",
      before: 9000,
      after: 5000,
      reason: "تجربة الإعداد",
    });
    expect(metaOf("modelExplain")).toEqual({
      key: "modelExplain",
      before: "@cf/ibm-granite/granite-4.0-h-micro",
      after: "@cf/zai-org/glm-4.7-flash",
      reason: "تجربة الإعداد",
    });

    // القيم نفسها مرة أخرى: 200 بلا تغيير وبلا سجل جديد.
    const same = await putSettings(adminCookie, { dailyNeuronsCap: 5000 });
    expect(same.status).toBe(200);
    expect(((await same.json()) as { changes: string[] }).changes).toEqual([]);
    expect(await auditRows("admin_ask_setting_update")).toHaveLength(3);

    // قيم خارج القوائم والحدود: 400 ولا تغيير.
    const bad = [
      { modelUnderstand: "@cf/unknown/model" },
      { modelVoice: "@cf/ibm-granite/granite-4.0-h-micro" },
      { dailyNeuronsCap: -1 },
      { userDailyAdvice: 1001 },
      { userDailyUnderstand: 10001 },
      { userDailyVoice: 1001 },
      { assistantEnabled: "yes" },
      { noSuchField: 1 },
    ];
    for (const settings of bad) {
      const response = await putSettings(adminCookie, settings);
      expect(response.status).toBe(400);
    }
    const noReason = await worker.fetch("/api/admin/ask", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({ settings: { assistantEnabled: false } }),
    });
    expect(noReason.status).toBe(400);
    const stored = await (
      await rawDb(worker)
    )
      .prepare("SELECT assistant_enabled, daily_neurons_cap, model_explain FROM ask_settings WHERE id = 1")
      .first<Record<string, unknown>>();
    expect(stored).toEqual({
      assistant_enabled: true,
      daily_neurons_cap: 5000,
      model_explain: "@cf/zai-org/glm-4.7-flash",
    });
  });

  it("تغيير السقف يسري على الطلب التالي: سقف صغير يجعل الاستشارة التالية «capacity»، ورفعه يعيدها", async () => {
    // المفتاح يعمل أولاً.
    await putSettings(adminCookie, { assistantEnabled: true });
    // قبل التغيير: السقف الافتراضي 9000 يتّسع للتقدير، فالجواب يأتي.
    const before = await consultOnce();
    expect(before.body.status).toBe("ok");

    // سقف 10 Neurons: حد الشرح 90% منها = 9 (10 × 0.9 = 9)، وتقدير الاستشارة
    // نحو 20 Neurons فأكثر (نحو 8000 حرف دخول برمز لكل حرف = 12.3، و700 رمز
    // خروج = 7.1)، فلا يُحجز.
    await putSettings(adminCookie, { dailyNeuronsCap: 10 });
    const capped = await consultOnce();
    expect(capped.body).toEqual({ status: "unavailable", reason: "capacity" });

    // رفع السقف يعيد العمل في الطلب التالي مباشرة (بلا إعادة نشر ولا إعادة تشغيل).
    await putSettings(adminCookie, { dailyNeuronsCap: 9000 });
    const restored = await consultOnce();
    expect(restored.body.status).toBe("ok");
  });

  it("الاستهلاك آخر 30 يوماً: العدد والنجاح والرفض والاستهلاك، وأسئلة التحسين مع «تمت المعالجة»", async () => {
    // طلبان ناجحان، وطلب يرفضه الفحص مرتين (رقم خارج الحزمة).
    await putSettings(adminCookie, { assistantEnabled: true });
    expect((await consultOnce()).body.status).toBe("ok");
    expect((await consultOnce()).body.status).toBe("ok");
    aiMock.nextResult = {
      ...SOUND_ANSWER,
      answer: "نقص البيانات: أرقام الوضع العام غير متاحة، وربحك 1234 دينار هذا الشهر.",
    };
    const rejected = await consultOnce();
    expect(rejected.body).toEqual({ status: "unavailable", reason: "failed" });

    const adminId = (await (
      await rawDb(worker)
    )
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(ADMIN_EMAIL)
      .first<{ id: string }>())!.id;
    const db = await rawDb(worker);
    for (const [id, text, ageDays] of [
      ["imp-open-1", "الجواب ذكر رقماً غير موجود", 2],
      ["imp-open-2", "الجواب كان طويلاً جداً", 1],
      ["imp-done-1", "الصيغة غير واضحة", 3],
    ] as const) {
      await db
        .prepare(
          "INSERT INTO ask_improvement_question (id, identity_id, question_text, created_at, handled_at) " +
            "VALUES (?, 'idt-x', ?, ?, ?)",
        )
        .bind(id, text, Date.now() - ageDays * 86_400_000, id === "imp-done-1" ? Date.now() : null)
        .run();
    }

    const body = (await (await overview(adminCookie)).json()) as {
      usage: {
        days: number;
        requests: number;
        ok: number;
        rejected: number;
        failed: number;
        neurons: number;
        outcomes: Record<string, number>;
        tasks: Record<string, number>;
      };
      improvements: Array<{ id: string; text: string; handledAt: number | null }>;
    };
    // الطلبان الناجحان: سطرا نداء «ok». والطلب المرفوض: محاولتان، كل محاولة
    // نداءً «ok» من المزوّد (المزوّد أجاب) وسطر رفض من الفحص — الاحتياطي لا
    // يُستدعى لأن رفض الفحص ليس خطأ مزوّد. سطور السجل: 4 «ok» و2 «rejected»؛
    // والعدّ الصادق (مراجعة الإغلاق 01/01/2027): 4 نداءات = 2 قبلها الفحص +
    // 2 رفضها الفحص + 0 فشل مزوّد، وسطور الرفض ليست نداءات.
    expect(body.usage.requests).toBe(4);
    expect(body.usage.ok).toBe(2);
    expect(body.usage.rejected).toBe(2);
    expect(body.usage.failed).toBe(0);
    expect(body.usage.ok + body.usage.rejected + body.usage.failed).toBe(body.usage.requests);
    expect(body.usage.outcomes).toEqual({ ok: 4, "rejected:number_in_text": 2 });
    expect(body.usage.tasks).toEqual({ consult: 4 });
    expect(body.usage.neurons).toBeGreaterThan(0);
    expect(body.usage.days).toBe(30);
    // غير المعالجة أولاً ثم الأحدث، والمعالجة بعدها.
    expect(body.improvements.map(row => [row.id, row.handledAt === null])).toEqual([
      ["imp-open-2", true],
      ["imp-open-1", true],
      ["imp-done-1", false],
    ]);

    // «تمت المعالجة» والتراجع: سطر تدقيق بالقيمة قبل وبعد وبلا نص السؤال.
    const mark = await apiPost(worker, adminCookie, "/api/admin/ask/improvements/imp-open-1/handled", {
      handled: true,
    });
    expect(mark.status).toBe(200);
    expect(((await mark.json()) as { handledAt: number | null }).handledAt).not.toBeNull();
    const unmark = await apiPost(worker, adminCookie, "/api/admin/ask/improvements/imp-open-1/handled", {
      handled: false,
    });
    expect(((await unmark.json()) as { handledAt: number | null }).handledAt).toBeNull();
    const audit = await auditRows("admin_ask_improvement_handled");
    expect(audit).toHaveLength(2);
    expect(JSON.parse(String(audit[0]!.meta_json))).toEqual({ before: false, after: true });
    expect(audit.every(row => !String(row.meta_json).includes("رقماً"))).toBe(true);
    const missing = await apiPost(worker, adminCookie, "/api/admin/ask/improvements/imp-none-1/handled", {
      handled: true,
    });
    expect(missing.status).toBe(404);
  });

  it("لا نص سؤال في صفحة الإدارة ولا في سجل الإدارة", async () => {
    await putSettings(adminCookie, { assistantEnabled: true });
    const marker = "سؤال-مميز-للاختبار-٧٧";
    await apiPost(worker, userCookie, "/api/ask/understand", { text: `${marker} كم ربحت`, recent: [] });
    await apiPost(worker, userCookie, "/api/ask/explain", {
      workspaceId: userProjectId,
      mode: "consult",
      text: `شو رأيك ${marker}`,
      recent: [],
      topic: "general",
    });
    const page = await (await overview(adminCookie)).text();
    expect(page).not.toContain(marker);
    const db = await rawDb(worker);
    const audit = await db
      .prepare("SELECT COUNT(*)::int AS n FROM network_audit_event WHERE meta_json LIKE ?")
      .bind(`%${marker}%`)
      .first<{ n: number }>();
    expect(Number(audit?.n ?? 0)).toBe(0);
  });

  it("بلا الترحيل: القراءة تقول السبب، والحفظ 503 واضحاً ولا يقول «تم»", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "DROP TABLE IF EXISTS ask_settings, ask_call_log, ask_usage_total, ask_improvement_question, ask_memory",
      )
      .run();
    try {
      const read = await overview(adminCookie);
      expect(read.status).toBe(200);
      const body = (await read.json()) as {
        state: Record<string, string>;
        settings: { assistantEnabled: boolean };
        migrationApplied: boolean;
        usage: { requests: number; series: unknown[] };
        improvements: unknown[];
      };
      expect(body.state).toEqual({ assistant: "unavailable", voice: "unavailable" });
      expect(body.migrationApplied).toBe(false);
      expect(body.settings.assistantEnabled).toBe(false);
      expect(body.usage.requests).toBe(0);
      expect(body.usage.series).toHaveLength(30);
      expect(body.improvements).toEqual([]);
      const saved = await putSettings(adminCookie, { assistantEnabled: true });
      expect(saved.status).toBe(503);
      expect(((await saved.json()) as { error: { code: string } }).error.code).toBe(
        "ask_settings_unavailable",
      );
      const marked = await apiPost(worker, adminCookie, "/api/admin/ask/improvements/imp-0001/handled", {
        handled: true,
      });
      expect(marked.status).toBe(503);
      expect(((await marked.json()) as { error: { code: string } }).error.code).toBe(
        "ask_improve_unavailable",
      );
      // وحالة المستخدم كذلك مطفأة صادقة.
      expect(await (await apiGet(worker, userCookie, "/api/ask/assistant")).json()).toMatchObject({
        enabled: false,
        voiceEnabled: false,
      });
    } finally {
      await reapply0060();
    }
  });
});

describe("ذ8: بدون مساعد مفتوح", () => {
  it("المساعد مطفأ: طلب المستخدم التالي بعد إطفاء المفتاح يُرفض فوراً", async () => {
    aiMock = { nextResult: SOUND_ANSWER, calls: [] };
    worker = await startWorker({ ai: aiMock });
    try {
      const admin = await signInAs(worker, { sub: "ask-adm-admin3", email: "ask-adm-admin3@example.test" });
      const db = await rawDb(worker);
      await db
        .prepare(
          "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
            "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
        )
        .bind("ask-adm-admin3@example.test")
        .run();
      const user = await signInAs(worker, { sub: "ask-adm-user3", email: "ask-adm-user3@example.test" });
      userCookie = user.cookieHeader;
      userProjectId = await setupManageProject(worker, user.cookieHeader, "الإطفاء");
      await apiPost(worker, userCookie, "/api/ask/consent", { version: 1 });
      await putSettings(admin.cookieHeader, { assistantEnabled: true });
      expect((await consultOnce()).body.status).toBe("ok");
      await putSettings(admin.cookieHeader, { assistantEnabled: false });
      expect((await consultOnce()).body).toEqual({ status: "unavailable", reason: "off" });
      expect(await overview(admin.cookieHeader).then(response => response.json())).toMatchObject({
        state: { assistant: "off" },
      });
    } finally {
      await worker.close();
    }
  });
});
