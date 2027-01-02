/**
 * مركز التحكم (أمر 2/1/2027) — البند 2: التاريخ والاسترجاع.
 *  - تغيير، ثم «إعادة القيمة السابقة»، ثم «إعادة القيمة الأصلية»: كل خطوة
 *    حفظ بالطريق نفسه (التحقق، القيمة التي رآها المدير، السبب، السجل)، فلا
 *    يُمسح شيء ويبقى كل سجل بقبله وبعده وشخصه ووقته وسببه.
 *  - التاريخ يُقرأ من سجل التدقيق في القائمة نفسها (GET /api/admin/settings)
 *    أحدثه أولاً، لكل إعداد وحده، ومنه تعرف الصفحة «القيمة السابقة» بدقة.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const ADMIN_EMAIL = "cc-history-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;

const FIELD_PATH = "/api/admin/settings/rate.limits?field=imagesPerDay";

async function putField(value: number, expected: number, reason: string): Promise<Response> {
  return worker.fetch(FIELD_PATH, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: adminCookie,
    },
    body: JSON.stringify({ value, expected, reason }),
  });
}

interface Listed {
  settings: Array<{
    key: string;
    field: string | null;
    value: unknown;
    default: unknown;
    history: Array<{
      value: unknown;
      before: unknown;
      actorName: string | null;
      at: number;
      reason: string | null;
    }>;
  }>;
}

async function listedImages(): Promise<Listed["settings"][number]> {
  const body = (await (await apiGet(worker, adminCookie, "/api/admin/settings")).json()) as Listed;
  const entry = body.settings.find(
    setting => setting.key === "rate.limits" && setting.field === "imagesPerDay",
  );
  if (entry === undefined) throw new Error("imagesPerDay not listed");
  return entry;
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (
    await signInAs(worker, { sub: "cc-history-admin", email: ADMIN_EMAIL, name: "مدير التاريخ" })
  ).cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("مركز التحكم — البند 2: التاريخ والاسترجاع", () => {
  it("تغيير ثم إعادة القيمة السابقة ثم إعادة القيمة الأصلية: أربعة سجلات كاملة ولا يُمسح شيء", async () => {
    /* بذرة عتاد الاختبار: imagesPerDay = 1000، والقيمة الأصلية 60. */
    const start = await listedImages();
    expect(start.value).toBe(1000);
    expect(start.default).toBe(60);
    expect(start.history).toEqual([]);

    /* 1) تغيير. */
    const change = await putField(800, 1000, "تقليل صور اليوم");
    expect(change.status).toBe(200);
    /* 2) إعادة القيمة السابقة (1000) — بالطريق نفسه وسبب جديد. */
    const undo = await putField(1000, 800, "العودة إلى القيمة السابقة");
    expect(undo.status).toBe(200);
    /* 3) تغيير ثانٍ حتى تختلف القيمة الحالية عن الأصلية. */
    const changeAgain = await putField(700, 1000, "تقليل إضافي");
    expect(changeAgain.status).toBe(200);
    /* 4) إعادة القيمة الأصلية (60). */
    const restoreDefault = await putField(60, 700, "العودة إلى القيمة الأصلية");
    expect(restoreDefault.status).toBe(200);

    const after = await listedImages();
    expect(after.value).toBe(60);
    /* أحدثه أولاً: كل سجل بقيمته وقيمته السابقة وشخصه ووقته وسببه. */
    expect(after.history.map(entry => [entry.before, entry.value, entry.actorName, entry.reason])).toEqual([
      [700, 60, "مدير التاريخ", "العودة إلى القيمة الأصلية"],
      [1000, 700, "مدير التاريخ", "تقليل إضافي"],
      [800, 1000, "مدير التاريخ", "العودة إلى القيمة السابقة"],
      [1000, 800, "مدير التاريخ", "تقليل صور اليوم"],
    ]);
    for (const entry of after.history) expect(entry.at).toBeGreaterThan(1_600_000_000_000);

    /* لا يُمسح شيء: سجل التدقيق يحتفظ بالأربعة بترتيبها. */
    const db = await rawDb(worker);
    const rows = await db
      .prepare(
        "SELECT meta_json, actor_identity_id, created_at FROM network_audit_event " +
          "WHERE action = 'admin_setting_update' AND object_id = 'rate.limits' ORDER BY id",
      )
      .all<{ meta_json: string; actor_identity_id: string; created_at: number }>();
    expect(rows.results.length).toBeGreaterThanOrEqual(4);
    const metas = rows.results.map(row => JSON.parse(row.meta_json) as Record<string, unknown>);
    expect(metas.slice(-4).map(meta => [meta.field, meta.before, meta.after, meta.reason])).toEqual([
      ["imagesPerDay", 1000, 800, "تقليل صور اليوم"],
      ["imagesPerDay", 800, 1000, "العودة إلى القيمة السابقة"],
      ["imagesPerDay", 1000, 700, "تقليل إضافي"],
      ["imagesPerDay", 700, 60, "العودة إلى القيمة الأصلية"],
    ]);
    expect(new Set(rows.results.slice(-4).map(row => row.actor_identity_id)).size).toBe(1);
  });

  it("التاريخ لكل إعداد وحده: تغيير حقل لا يظهر في تاريخ حقل آخر في المفتاح نفسه", async () => {
    const listed = await listedImages();
    const other = (
      (await (await apiGet(worker, adminCookie, "/api/admin/settings")).json()) as Listed
    ).settings.find(setting => setting.key === "rate.limits" && setting.field === "guestReadsPerMinute");
    expect(other?.history).toEqual([]);
    expect(listed.history.length).toBeGreaterThanOrEqual(4);
    /* الاسترجاع يمرّ بالفحوص نفسها: قيمة خارج المدى مرفوضة، والقيمة التي رآها المدير شرط. */
    const outside = await putField(1, 60, "خارج المدى");
    expect(outside.status).toBe(400);
    const stale = await putField(90, 70, "قيمة مرئية قديمة");
    expect(stale.status).toBe(409);
    const noReason = await putField(90, 60, "");
    expect(noReason.status).toBe(400);
  });
});
