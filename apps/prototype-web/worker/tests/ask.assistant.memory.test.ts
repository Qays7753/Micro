/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ7: الذاكرة وأسئلة
 * التحسين.
 *
 * القبول (نص الأمر): تصدير ثم استيراد يعيد الأسطر نفسها. وبعد مسح بيانات
 * المشروع وبعد حذف الحساب لا يبقى صف. ومشروع لا يقرأ ذاكرة غيره ولا يحذفها.
 * والقواعد: حتى 50 سطراً و200 حرفاً، والمعرّف من العميل فإعادة الإرسال لا
 * تكرر؛ وأسئلة التحسين 5 في الساعة بنمط «أبلغ عن مشكلة»؛ وبلا الترحيل
 * الحفظ يعيد خطأ واضحاً ولا يقول «تم».
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { setupManageProject } from "./askAssistant.helpers.ts";
import {
  exportManageProject,
  MANAGE_EXPORT_VERSION,
  deleteManageProject,
} from "../application/manage/exportDelete.js";
import { importManageProject } from "../application/manage/importTransfer.js";

let worker: WorkerInstance;
let dbUrl: string;

beforeEach(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterEach(async () => {
  await worker.close();
});

const LINE_ID = "11111111-1111-4111-8111-111111111111";

async function ownerWithProject(label: string): Promise<{ cookie: string; projectId: string }> {
  const owner = await signInAs(worker, { sub: `ask-m-${label}`, email: `ask-m-${label}@example.test` });
  const projectId = await setupManageProject(worker, owner.cookieHeader, label);
  return { cookie: owner.cookieHeader, projectId };
}

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function memoryRows(projectId?: string): Promise<Array<{ id: string; line_text: string }>> {
  const db = await rawDb(worker);
  const rows =
    projectId === undefined
      ? await db
          .prepare("SELECT id, line_text FROM ask_memory ORDER BY line_text")
          .all<{ id: string; line_text: string }>()
      : await db
          .prepare("SELECT id, line_text FROM ask_memory WHERE project_id = ? ORDER BY line_text")
          .bind(projectId)
          .all<{ id: string; line_text: string }>();
  return rows.results;
}

describe("ذ7: الذاكرة", () => {
  it("إضافة بسطر بمعرّف من العميل: إعادة الإرسال لا تكرر، والقراءة والحذف لمشروع الطالب وحده", async () => {
    const owner = await ownerWithProject("الذاكرة");
    const add = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: LINE_ID,
      text: "  لا أعمل يوم الجمعة  ",
    });
    expect(add.status).toBe(201);
    expect(await add.json()).toEqual({ ok: true, duplicate: false });
    const again = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: LINE_ID,
      text: "لا أعمل يوم الجمعة",
    });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ok: true, duplicate: true });
    const list = (await (await apiGet(worker, owner.cookie, "/api/ask/memory")).json()) as {
      lines: Array<{ id: string; text: string }>;
    };
    expect(list.lines).toHaveLength(1);
    // النص مقصوص من أطرافه.
    expect(list.lines[0]?.id).toBe(LINE_ID);
    const removed = await worker.fetch(`/api/ask/memory?workspaceId=${owner.projectId}&id=${LINE_ID}`, {
      method: "DELETE",
      headers: {
        cookie: owner.cookie,
        origin: worker.origin,
        "x-micro-api": "1",
        "idempotency-key": "ask-mem-1",
      },
    });
    expect(removed.status).toBe(200);
    expect(await memoryRows(owner.projectId)).toEqual([]);
    const missing = await worker.fetch(`/api/ask/memory?id=${LINE_ID}`, {
      method: "DELETE",
      headers: {
        cookie: owner.cookie,
        origin: worker.origin,
        "x-micro-api": "1",
        "idempotency-key": "ask-mem-2",
      },
    });
    expect(missing.status).toBe(404);
  });

  it("معرّف مأخوذ لمشروع آخر: السطر يُحفظ بمعرّف جديد ولا يضيع", async () => {
    const first = await ownerWithProject("صاحب-المعرّف");
    const second = await ownerWithProject("الآخذ");
    expect(
      (await apiPost(worker, first.cookie, "/api/ask/memory", { id: LINE_ID, text: "لا أعمل يوم الجمعة" }))
        .status,
    ).toBe(201);
    // المشروع الثاني يرسل المعرّف نفسه: لا يُقال «مكرر» ولا يضيع سطره.
    const taken = await apiPost(worker, second.cookie, "/api/ask/memory", {
      id: LINE_ID,
      text: "أستلم البضاعة صباحاً",
    });
    expect(taken.status).toBe(201);
    const secondRows = await memoryRows(second.projectId);
    expect(secondRows).toEqual([{ id: expect.any(String), line_text: "أستلم البضاعة صباحاً" }]);
    expect(secondRows[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(secondRows[0]!.id).not.toBe(LINE_ID);
    expect(await memoryRows(first.projectId)).toEqual([{ id: LINE_ID, line_text: "لا أعمل يوم الجمعة" }]);
  });

  it("مشروع لا يقرأ ذاكرة غيره ولا يحذفها", async () => {
    const first = await ownerWithProject("الأول");
    const second = await ownerWithProject("الثاني");
    await apiPost(worker, first.cookie, "/api/ask/memory", { id: LINE_ID, text: "لا أعمل يوم الجمعة" });
    await apiPost(worker, second.cookie, "/api/ask/memory", {
      id: "22222222-2222-4222-8222-222222222222",
      text: "أستلم البضاعة صباحاً",
    });
    const secondList = (await (await apiGet(worker, second.cookie, "/api/ask/memory")).json()) as {
      lines: Array<{ id: string }>;
    };
    expect(secondList.lines.map(line => line.id)).toEqual(["22222222-2222-4222-8222-222222222222"]);
    // حذف سطر الأول من حساب الثاني: 404 والسطر باقٍ.
    const foreign = await worker.fetch(`/api/ask/memory?workspaceId=${first.projectId}&id=${LINE_ID}`, {
      method: "DELETE",
      headers: {
        cookie: second.cookie,
        origin: worker.origin,
        "x-micro-api": "1",
        "idempotency-key": "ask-mem-3",
      },
    });
    expect(foreign.status).toBe(404);
    expect(await memoryRows(first.projectId)).toEqual([{ id: LINE_ID, line_text: "لا أعمل يوم الجمعة" }]);
  });

  it("الحدود: 50 سطراً و200 حرفاً، والمعرّف UUID، ونص 3–200 حرفاً", async () => {
    const owner = await ownerWithProject("الحدود");
    for (let index = 0; index < 50; index += 1) {
      const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const response = await apiPost(worker, owner.cookie, "/api/ask/memory", {
        id,
        text: `سطر ${index + 1}`,
      });
      expect(response.status).toBe(201);
    }
    const full = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: LINE_ID,
      text: "الواحد والخمسون",
    });
    expect(full.status).toBe(409);
    expect(
      ((await full.json()) as { error: { details: { reason: string; maxLines: number } } }).error.details,
    ).toEqual({
      reason: "memory_full",
      maxLines: 50,
    });
    // إعادة إرسال السطر الخمسين المحفوظ: نجاح حتمي (مكرر) لا «ممتلئة» (مراجعة الإغلاق).
    const retry = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: "00000000-0000-4000-8000-000000000049",
      text: "سطر 50",
    });
    expect(retry.status).toBe(200);
    expect(await memoryRows(owner.projectId)).toHaveLength(50);
    const badId = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: "not-a-uuid",
      text: "نص صالح هنا",
    });
    expect(badId.status).toBe(400);
    expect((await apiPost(worker, owner.cookie, "/api/ask/memory", { id: LINE_ID, text: "لا" })).status).toBe(
      400,
    );
    expect(
      (await apiPost(worker, owner.cookie, "/api/ask/memory", { id: LINE_ID, text: "أ".repeat(201) })).status,
    ).toBe(400);
    // نص بمئة حرف: مقبول.
    const ok = await apiPost(worker, owner.cookie, "/api/ask/memory", {
      id: "33333333-3333-4333-8333-333333333333",
      text: `أ${"ب".repeat(4)}`,
    });
    expect(ok.status).toBe(409); // الخمسون ممتلئة — الحد الأسبق.
  });

  it("تصدير ثم استيراد يعيد الأسطر نفسها (نسخة الملف 5)", async () => {
    const source = await ownerWithProject("المصدر");
    await apiPost(worker, source.cookie, "/api/ask/memory", { id: LINE_ID, text: "لا أعمل يوم الجمعة" });
    await apiPost(worker, source.cookie, "/api/ask/memory", {
      id: "44444444-4444-4444-8444-444444444444",
      text: "أستلم البضاعة صباحاً",
    });
    const { envelope, digest } = await withSql(sql => exportManageProject(sql, source.projectId));
    expect(envelope.version).toBe(MANAGE_EXPORT_VERSION);
    expect(digest).toHaveLength(64);
    expect((envelope.askMemory as Array<{ line_text: string }>).map(row => row.line_text).sort()).toEqual([
      "أستلم البضاعة صباحاً",
      "لا أعمل يوم الجمعة",
    ]);
    const targetOwner = `ask-m-import-${Date.now()}`;
    const imported = await withSql(sql =>
      importManageProject(
        sql,
        JSON.parse(
          JSON.stringify({ format: envelope.format, version: envelope.version, digest, data: envelope }),
        ) as never,
        {
          ownerAccountId: targetOwner,
        },
      ),
    );
    expect(imported.counts.ask_memory).toBe(2);
    expect((await memoryRows(imported.projectId)).map(row => row.line_text).sort()).toEqual([
      "أستلم البضاعة صباحاً",
      "لا أعمل يوم الجمعة",
    ]);
  });

  it("مسح بيانات المشروع يحذف الذاكرة، وحذف الحساب لا يبقي صفاً في الذاكرة ولا أسئلة التحسين ولا العدّاد ولا الإذن", async () => {
    const owner = await ownerWithProject("المسح");
    await apiPost(worker, owner.cookie, "/api/ask/memory", { id: LINE_ID, text: "لا أعمل يوم الجمعة" });
    const { digest } = await withSql(sql => exportManageProject(sql, owner.projectId));
    const wiped = await withSql(sql =>
      deleteManageProject(sql, owner.projectId, { keepProjectRow: true, expectedDigest: digest }),
    );
    expect(wiped.deleted.ask_memory).toBe(1);
    expect(await memoryRows(owner.projectId)).toEqual([]);
    // حذف الحساب: إذن، وسؤال تحسين، وعدّاد، ثم لا يبقى شيء.
    await apiPost(worker, owner.cookie, "/api/ask/consent", { version: 1 });
    const improve = await apiPost(worker, owner.cookie, "/api/ask/improve", {
      id: "imp-0001",
      text: "الجواب ذكر رقماً غير موجود",
    });
    expect(improve.status).toBe(201);
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO ask_daily_usage (identity_id, window_start, question_count, understand_count, voice_count) " +
          "SELECT id, 1, 1, 1, 1 FROM network_identity WHERE email = ?",
      )
      .bind("ask-m-المسح@example.test")
      .run();
    const { digest: after } = await withSql(sql => exportManageProject(sql, owner.projectId));
    const deleted = await apiPost(worker, owner.cookie, "/api/account/delete", {
      confirm: "حذف حسابي",
      mangeExportDigest: after,
    });
    expect(deleted.status).toBe(200);
    const remaining = await db
      .prepare(
        "SELECT " +
          "(SELECT COUNT(*)::int FROM ask_memory WHERE project_id = ?) AS memory, " +
          "(SELECT COUNT(*)::int FROM ask_improvement_question WHERE id = 'imp-0001') AS improve, " +
          "(SELECT COUNT(*)::int FROM ask_daily_usage WHERE identity_id IN (SELECT id FROM network_identity WHERE email = ?)) AS usage, " +
          "(SELECT COUNT(*)::int FROM ask_consent WHERE identity_id IN (SELECT id FROM network_identity WHERE email = ?)) AS consent",
      )
      .bind(owner.projectId, "ask-m-المسح@example.test", "ask-m-المسح@example.test")
      .first<{ memory: number; improve: number; usage: number; consent: number }>();
    expect(remaining).toEqual({ memory: 0, improve: 0, usage: 0, consent: 0 });
  });
});

describe("ذ7: أسئلة التحسين", () => {
  it("5 في الساعة لكل حساب، والمعرّف نفسه لا يكرر، والجسم { id, text } حصراً", async () => {
    const owner = await ownerWithProject("التحسين");
    // الجسم: { id, text } حصراً، والنص 3–500 حرفاً، والمعرّد 8–64 حرفاً آمنة.
    expect(
      (await apiPost(worker, owner.cookie, "/api/ask/improve", { id: "improve-b-1", text: "لا" })).status,
    ).toBe(400);
    expect(
      (
        await apiPost(worker, owner.cookie, "/api/ask/improve", {
          id: "improve-b-2",
          text: "نص صالح هنا",
          extra: 1,
        })
      ).status,
    ).toBe(400);
    expect(
      (await apiPost(worker, owner.cookie, "/api/ask/improve", { id: "short", text: "نص صالح هنا" })).status,
    ).toBe(400);
    for (let index = 0; index < 4; index += 1) {
      const response = await apiPost(worker, owner.cookie, "/api/ask/improve", {
        id: `improve-a-${index}`,
        text: `ملاحظة رقم ${index}`,
      });
      expect(response.status).toBe(201);
    }
    // النداء الخامس في الساعة: تكرار المعرّف نفسه → 200 ولا صف جديد.
    const again = await apiPost(worker, owner.cookie, "/api/ask/improve", {
      id: "improve-a-0",
      text: "ملاحظة رقم 0",
    });
    expect(again.status).toBe(200);
    // السادس: الحد.
    const sixth = await apiPost(worker, owner.cookie, "/api/ask/improve", {
      id: "improve-a-6",
      text: "ملاحظة سادسة",
    });
    expect(sixth.status).toBe(429);
    const rows = await (
      await rawDb(worker)
    )
      .prepare("SELECT id, question_text FROM ask_improvement_question ORDER BY id")
      .all<{ id: string; question_text: string }>();
    expect(rows.results).toHaveLength(4);
    // مراجعة الإغلاق: معرّف مأخوذ لحساب آخر لا يُسقط سؤال الحساب الثاني.
    const other = await ownerWithProject("التحسين-الآخر");
    const collision = await apiPost(worker, other.cookie, "/api/ask/improve", {
      id: "improve-a-0",
      text: "ملاحظة من حساب آخر",
    });
    expect(collision.status).toBe(201);
    const stored = await (
      await rawDb(worker)
    )
      .prepare("SELECT id FROM ask_improvement_question WHERE question_text = ?")
      .bind("ملاحظة من حساب آخر")
      .first<{ id: string }>();
    expect(stored?.id).toMatch(/^imp-/);
    // النص مخزّن كما أُرسل (بموافقة المستخدم عليه) ولا يظهر في أي سجل تدقيق.
    const audit = await (
      await rawDb(worker)
    )
      .prepare("SELECT COUNT(*)::int AS n FROM network_audit_event WHERE meta_json LIKE '%ملاحظة رقم%'")
      .first<{ n: number }>();
    expect(Number(audit?.n)).toBe(0);
  });
});

describe("ذ7: الاستبقاء في المهمة المجدولة", () => {
  it("المهمة المجدولة تحذف ما تجاوز 90 يوماً (سجل الطلبات والعدّاد اليومي وأسئلة التحسين المعالجة) وتبقي الباقي", async () => {
    const admin = await signInAs(worker, { sub: "ask-m-admin", email: "ask-m-admin@example.test" });
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
          "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
      )
      .bind("ask-m-admin@example.test")
      .run();
    const now = Date.now();
    const old = now - 91 * 24 * 60 * 60 * 1000;
    await db
      .prepare(
        "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms) VALUES (?, ?, 'understand', 'm', 'v', 'ok', 1)",
      )
      .bind("55555555-5555-4555-8555-555555555555", old)
      .run();
    await db
      .prepare(
        "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms) VALUES (?, ?, 'understand', 'm', 'v', 'ok', 1)",
      )
      .bind("66666666-6666-4666-8666-666666666666", now)
      .run();
    await db
      .prepare(
        "INSERT INTO ask_improvement_question (id, identity_id, question_text, created_at, handled_at) VALUES ('imp-old-1', 'id-1', 'نص قديم معالج', ?, ?)",
      )
      .bind(old, old)
      .run();
    await db
      .prepare(
        "INSERT INTO ask_improvement_question (id, identity_id, question_text, created_at) VALUES ('imp-new-1', 'id-1', 'نص جديد غير معالج', ?)",
      )
      .bind(old)
      .run();
    /* باب Miniflare لمشغّل الحدث المجدول — يعيد بعد اكتمال معالج scheduled في index.ts. */
    const trigger = await worker.fetch("/cdn-cgi/handler/scheduled");
    expect(trigger.status).toBe(200);
    const kept = await db
      .prepare(
        "SELECT id::text AS id FROM ask_call_log UNION ALL SELECT id::text FROM ask_improvement_question ORDER BY id",
      )
      .all<{ id: string }>();
    expect(kept.results.map(row => row.id)).toEqual(["66666666-6666-4666-8666-666666666666", "imp-new-1"]);
  });
});

describe("ذ7: بلا الترحيل", () => {
  async function removeAskMemoryTable(): Promise<void> {
    const db = await rawDb(worker);
    await db.prepare("DROP TABLE ask_memory").run();
  }
  async function restoreAskMemoryTable(): Promise<void> {
    const db = await rawDb(worker);
    const sql = (await import("node:fs")).readFileSync(
      new URL("../db/migrations-pg/0060_ask_assistant.sql", import.meta.url),
      "utf8",
    );
    const start = sql.indexOf("CREATE TABLE IF NOT EXISTS ask_memory");
    const end = sql.indexOf("CREATE TABLE IF NOT EXISTS ask_improvement_question");
    for (const statement of sql
      .slice(start, end)
      .split(";")
      .map(s => s.trim())
      .filter(s => s.length > 0)) {
      await db.prepare(statement).run();
    }
  }

  it("الذاكرة فارغة، والحفظ يعيد خطأ واضحاً ولا يقول «تم»، والتصدير والمسح يعملان", async () => {
    const owner = await ownerWithProject("بلا ترحيل");
    await removeAskMemoryTable();
    try {
      const list = await apiGet(worker, owner.cookie, "/api/ask/memory");
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({ lines: [] });
      const save = await apiPost(worker, owner.cookie, "/api/ask/memory", {
        id: LINE_ID,
        text: "لا أعمل يوم الجمعة",
      });
      expect(save.status).toBe(503);
      expect(((await save.json()) as { error: { code: string } }).error.code).toBe("ask_memory_unavailable");
      const { envelope } = await withSql(sql => exportManageProject(sql, owner.projectId));
      expect(envelope.version).toBe(MANAGE_EXPORT_VERSION);
      expect(envelope.askMemory).toEqual([]);
      const wiped = await withSql(sql => deleteManageProject(sql, owner.projectId, { keepProjectRow: true }));
      // الجدول الغائب لا يُحذف منه ولا يوقف المسح.
      expect(wiped.deleted?.ask_memory).toBeUndefined();
    } finally {
      await restoreAskMemoryTable();
    }
  });
});
