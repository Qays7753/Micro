/**
 * أمر ما قبل الإطلاق — الجزء 4.5 (الإقلاع والمدير — SYS-77، SYS-79). ما
 * يُختبر:
 *  - **إقلاع ذري بالقفل (SYS-79):** نداءا bootstrapFirstAdmin متوازيان
 *    (هويتان بالبريد المهيأ نفسه — سيناريو الحكم حرفيًا) على اتصالين
 *    حقيقيين: مدير واحد فقط يُمنح؛ الخاسر admin_exists. فحص العدد والإدراج
 *    صارا داخل معاملة واحدة بقفل استشاري فلا نافذة سباق أصلًا.
 *  - **مؤشر الإقلاع في health (SYS-77):** عامل بلا BOOTSTRAP_OWNER_EMAIL
 *    يُظهر bootstrap: "missing" (النظام بلا سبيل منح إدارة) — الحالة فقط،
 *    لا البريد أبدًا.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, startWorker, type WorkerInstance } from "./harness.ts";
import { bootstrapFirstAdmin } from "../auth/session.ts";
import type { Db } from "../db/db.ts";

let worker: WorkerInstance;
let db: Db;
let identityA: string;
let identityB: string;

beforeAll(async () => {
  worker = await startWorker();
  db = await rawDb(worker);
  /* هويتان نظيفتان بلا أدوار تجارية (بذر مباشر — سباق الإقلاع يُختبر
   * بالمنح وحده لا بمسار الدخول الكامل). */
  const subs: Array<[string, string]> = [
    ["pl45-race-a", "pl45-race-a@example.test"],
    ["pl45-race-b", "pl45-race-b@example.test"],
  ];
  const ids: string[] = [];
  for (const [sub, email] of subs) {
    const id = `idn_pl45_${sub.slice(-1)}`;
    await db
      .prepare(
        "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at) VALUES (?, ?, ?, 1, ?, 1, 1)",
      )
      .bind(id, sub, email, email)
      .run();
    ids.push(id);
  }
  identityA = ids[0]!;
  identityB = ids[1]!;
});

afterAll(async () => {
  await worker.close();
});

describe("أمر ما قبل الإطلاق 4.5 — الإقلاع والمدير", () => {
  it("نداءا إقلاع متوازيان بالبريد المهيأ نفسه: مدير واحد فقط (قفل استشاري)", async () => {
    const configured = "pl45-owner@example.test";
    /* نداءان متوازيان على اتصالين — القفل الاستشاري يلتزم الأول بالمنح
     * وينتظر الثاني حتى تلتزم معاملته فيرى المدير موجودًا. */
    const [first, second] = await Promise.all([
      bootstrapFirstAdmin(db, identityA, configured, configured, 1),
      bootstrapFirstAdmin(db, identityB, configured, configured, 1),
    ]);
    const granted = [first, second].filter(result => result.granted);
    expect(granted).toHaveLength(1);
    const refused = [first, second].find(result => !result.granted);
    expect(refused?.reason).toBe("admin_exists");
    const adminRows = await db
      .prepare("SELECT COUNT(*) AS n FROM network_membership WHERE role = 'admin' AND status = 'active'")
      .first<{ n: number }>();
    expect(Number(adminRows!.n)).toBe(1);
  });

  it("health بلا BOOTSTRAP_OWNER_EMAIL: مؤشر الإقلاع «missing» بلا بريد", async () => {
    /* هذا العامل بلا ربط البريد أصلًا (startWorker بلا bindings) — الحالة
     * الصادقة أن النظام بلا سبيل منح إدارة إطلاقًا. */
    const response = await apiGet(worker, null, "/api/health");
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(raw).not.toContain("BOOTSTRAP");
    const body = JSON.parse(raw) as { bootstrap: string };
    expect(body.bootstrap).toBe("missing");
  });
});
