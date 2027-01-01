/**
 * أمر «خادم المساعد الذكي وقاعدة بياناته» (31/12/2026) — ذ1: الترحيل
 * والإعدادات.
 *
 * القبول (نص الأمر): الترحيل مرتين بلا خطأ، وعلى قاعدة فيها موافقات قديمة.
 * وكل المسارات القديمة والجديدة تعمل بلا الترحيل: المساعد مطفأ، والذاكرة
 * فارغة، والحفظ يعيد خطأ واضحاً.
 *
 * الجسم يُطبَّق بطريقة حامل الاختبارات نفسها (تقسيم على «;» بعد حذف
 * سطور التعليق) حتى يكون «مرتين» هو ما يحدث على القاعدة فعلاً. اختبار
 * «بلا الترحيل» يحذف ما أضافه 0060 ثم يعيده في النهاية حتى لا يتأثر
 * اختبار آخر في الملف.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  grantAskConsent,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";
import { setupManageProject } from "./askAssistant.helpers.ts";
import { readAskSettings } from "../application/ask/assistant/settings.ts";
import { sweepStaleAskReservations } from "../application/ask/assistant/limits.ts";

const MIGRATION_FILE = path.join(import.meta.dirname, "..", "db", "migrations-pg", "0060_ask_assistant.sql");

let worker: WorkerInstance;

beforeEach(async () => {
  worker = await startWorker();
});

afterEach(async () => {
  await worker.close();
});

/** تطبيق ملف الترحيل مرة أخرى بطريقة الحامل نفسه. */
async function apply0060Again(db: Awaited<ReturnType<typeof rawDb>>): Promise<void> {
  const sql = readFileSync(MIGRATION_FILE, "utf8");
  const statements = sql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(";")
    .map(statement => statement.trim())
    .filter(statement => statement.length > 0);
  for (const statement of statements) {
    await db.prepare(statement).run();
  }
}

/** حذف كل ما أضافه 0060: الحالة قبل الترحيل على الإنتاج. */
async function remove0060(db: Awaited<ReturnType<typeof rawDb>>): Promise<void> {
  await db
    .prepare(
      "DROP TABLE IF EXISTS ask_settings, ask_call_log, ask_usage_total, ask_improvement_question, ask_memory",
    )
    .run();
  await db
    .prepare(
      "ALTER TABLE ask_daily_usage DROP COLUMN IF EXISTS understand_count, DROP COLUMN IF EXISTS voice_count",
    )
    .run();
  await db.prepare("ALTER TABLE ask_consent DROP COLUMN IF EXISTS consent_version").run();
}

describe("ذ1: الترحيل 0060 والإعدادات", () => {
  it("الترحيل يُطبَّق مرتين بلا خطأ، وموافقة قديمة تأخذ النسخة 0، والإعدادات سطر واحد مطفأ", async () => {
    const db = await rawDb(worker);
    // موافقة قديمة عبر المسار الحقيقي: عمود النسخة ما زال 0 (القيمة الافتراضية).
    const owner = await signInAs(worker, { sub: "ask-m-old", email: "ask-m-old@example.test" });
    await grantAskConsent(worker, owner.cookieHeader);
    const before = await db
      .prepare(
        "SELECT consent_version, revoked_at FROM ask_consent WHERE identity_id = (SELECT id FROM network_identity WHERE email = ?)",
      )
      .bind("ask-m-old@example.test")
      .first<{ consent_version: number; revoked_at: number | null }>();
    expect(before?.consent_version).toBe(0);
    // المرة الثانية: كل العبارات بلا خطأ.
    await apply0060Again(db);
    await apply0060Again(db);
    const consent = await db
      .prepare(
        "SELECT consent_version FROM ask_consent WHERE identity_id = (SELECT id FROM network_identity WHERE email = ?)",
      )
      .bind("ask-m-old@example.test")
      .first<{ consent_version: number }>();
    expect(consent?.consent_version).toBe(0);
    const settings = await db.prepare("SELECT * FROM ask_settings").all<Record<string, unknown>>();
    expect(settings.results).toHaveLength(1);
    expect(settings.results[0]?.assistant_enabled).toBe(false);
    expect(settings.results[0]?.voice_enabled).toBe(false);
    expect(Number(settings.results[0]?.daily_neurons_cap)).toBe(9000);
    expect(Number(settings.results[0]?.user_daily_advice)).toBe(20);
    const columns = await db
      .prepare("SELECT column_name FROM information_schema.columns WHERE table_name = 'ask_daily_usage'")
      .all<{ column_name: string }>();
    expect(columns.results.map(row => row.column_name).sort()).toEqual(
      [
        "identity_id",
        "neurons_used",
        "question_count",
        "understand_count",
        "voice_count",
        "window_start",
      ].sort(),
    );
  });

  it("بلا الترحيل: قراءة الإعدادات تعيد «مطفأ» ولا تنكسر، والمسارات القديمة تعمل كما كانت", async () => {
    const db = await rawDb(worker);
    const owner = await signInAs(worker, { sub: "ask-m-nomig", email: "ask-m-nomig@example.test" });
    await createWorkspace(worker, owner.cookieHeader, "مشروع بلا ترحيل");
    await grantAskConsent(worker, owner.cookieHeader);
    await setupManageProject(worker, owner.cookieHeader, "بلا-ترحيل");
    await remove0060(db);
    try {
      const settings = await readAskSettings(db);
      expect(settings.present).toBe(false);
      expect(settings.assistantEnabled).toBe(false);
      expect(settings.voiceEnabled).toBe(false);
      // المسار القديم: الحالة والسؤال يعملان كما كانا (السؤال 501 بلا مزوّد).
      const status = await apiGet(worker, owner.cookieHeader, "/api/ask/status");
      expect(status.status).toBe(200);
      const statusBody = (await status.json()) as { governance: { consent: string } };
      expect(statusBody.governance.consent).toBe("granted");
      const question = await apiPost(worker, owner.cookieHeader, "/api/ask", { question: "كم رصيدي؟" });
      expect(question.status).toBe(501);
      const revoke = await apiPost(worker, owner.cookieHeader, "/api/ask/consent/revoke", {});
      expect(revoke.status).toBe(200);
      // مراجعة الإغلاق 01/01/2027: نبضة تنظيف الحجوزات بلا الجدول لا تفشل،
      // وحذف سطر ذاكرة بلا الجدول 503 واضح لا خطأ خادم.
      expect(await sweepStaleAskReservations(db, Date.now())).toBe(0);
      const del = await worker.fetch("/api/ask/memory?id=abcdef12-0000-4000-8000-000000000000", {
        method: "DELETE",
        headers: { cookie: owner.cookieHeader, origin: worker.origin, "x-micro-api": "1" },
      });
      expect(del.status).toBe(503);
      expect(((await del.json()) as { error: { code: string } }).error.code).toBe("ask_memory_unavailable");
    } finally {
      await apply0060Again(db);
    }
    const restored = await readAskSettings(db);
    expect(restored.present).toBe(true);
    expect(restored.assistantEnabled).toBe(false);
  });
});
