/**
 * مركز التحكم (أمر 2/1/2027) — البند 1: الصفحة وقاعدتها.
 *  - إعداد مصطنع يُضاف إلى القائمة في الاختبار فيظهر (بالقيمة الافتراضية)،
 *    ويُرفض بقيمة غير صالحة، ويُحفظ بقيمة صالحة، ويدخل سجل التدقيق، ولا
 *    يتغير أي إعداد آخر — بلا أي تعديل آخر في الكود.
 *  - عبر المسارات الحقيقية: القائمة للمدير وحدها؛ الحفظ يرسل القيمة التي
 *    رآها المدير، وإن سبقه أحد إليها رفض الخادم (409) وأعاد القيمة الجديدة
 *    بلا كتابة ولا سجل؛ وبدونها 400؛ والقيمة نفسها 409؛ والتأكيد الثاني
 *    لإعداد يطلبه 400 بدونه.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import {
  CONTROL_SETTINGS,
  exposedControlSettings,
  type ControlSetting,
} from "../application/controlCenter/registry.ts";
import { readControlCenter, saveControlSetting } from "../application/controlCenter/service.ts";

const ADMIN_EMAIL = "cc-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;

async function putSetting(cookie: string, path: string, body: Record<string, unknown>): Promise<Response> {
  return worker.fetch(path, {
    method: "PUT",
    headers: { "content-type": "application/json", origin: worker.origin, "x-micro-api": "1", cookie },
    body: JSON.stringify(body),
  });
}

async function errorCodeOf(response: Response): Promise<string> {
  return String(((await response.json()) as { error: { code: string } }).error.code);
}

async function auditRows(key: string): Promise<Array<{ meta: Record<string, unknown> }>> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare(
      "SELECT meta_json FROM network_audit_event WHERE action = 'admin_setting_update' AND object_id = ? ORDER BY id",
    )
    .bind(key)
    .all<{ meta_json: string }>();
  return rows.results.map(row => ({ meta: JSON.parse(row.meta_json) as Record<string, unknown> }));
}

/** قيم كل الإعدادات المعروضة بلا التاريخ — للمقارنة قبل/بعد. */
function valuesOf(settings: Array<{ key: string; field: string | null; value: unknown }>): string {
  return JSON.stringify(settings.map(setting => [setting.key, setting.field, setting.value]));
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (await signInAs(worker, { sub: "cc-admin", email: ADMIN_EMAIL, name: "مدير المركز" }))
    .cookieHeader;
  userCookie = (
    await signInAs(worker, { sub: "cc-user", email: "cc-user@example.test", name: "مستخدم عادي" })
  ).cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("مركز التحكم — البند 1: الصفحة وقاعدتها", () => {
  it("القائمة الواحدة: كل مدخل معروض له مفتاح ونوع وافتراضي، ولا يظهر ما ليس معروضاً", async () => {
    const shown = exposedControlSettings(CONTROL_SETTINGS);
    expect(shown.length).toBeGreaterThan(10);
    for (const setting of shown) {
      expect(typeof setting.key, setting.key).toBe("string");
      expect(typeof setting.name, setting.key).toBe("string");
      expect(setting.description.length, setting.key).toBeGreaterThan(0);
      expect(setting.validate(setting.default), `${setting.key} default validates`).not.toBeNull();
    }
    /* المفاتيح القديمة مقبولة في المسار ولا تُرسم. */
    const keys = shown.map(setting => setting.key);
    expect(keys).not.toContain("delivery_v2_testers");
    expect(keys).not.toContain("delivery.max_fare_minor");
    /* الكائن القديم كاملاً لا يُرسم؛ حقله وحدها تُرسم. */
    expect(
      shown.filter(setting => setting.key === "rate.limits").every(setting => setting.field !== undefined),
    ).toBe(true);
    /* المفاتيح القديمة ما زالت مقبولة في المسار. */
    const legacy = await putSetting(adminCookie, "/api/admin/settings/delivery.max_fare_minor", {
      value: 5000,
      expected: null,
      reason: "فحص بقاء المسار القديم",
    });
    expect(legacy.status).toBe(200);
  });

  it("GET /api/admin/settings: القائمة للمدير، وغير المدير 403، والزائر 401", async () => {
    const refused = await apiGet(worker, userCookie, "/api/admin/settings");
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe("forbidden");
    const guest = await apiGet(worker, null, "/api/admin/settings");
    expect(guest.status).toBe(401);
    const response = await apiGet(worker, adminCookie, "/api/admin/settings");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      groups: Array<{ id: string; name: string }>;
      settings: Array<{
        key: string;
        field: string | null;
        name: string;
        value: unknown;
        history: unknown[];
      }>;
    };
    expect(body.groups.map(group => group.id)).toEqual(["parts", "maintenance", "announcement", "limits"]);
    expect(body.settings.length).toBe(exposedControlSettings(CONTROL_SETTINGS).length);
    const market = body.settings.find(setting => setting.key === "market.enabled");
    expect(market).toMatchObject({ name: "السوق", value: true, history: [] });
    expect(body.settings.find(setting => setting.key === "delivery_v2")?.value).toBe("testers");
    expect(body.settings.find(setting => setting.key === "ask.enabled")?.value).toBe(true);
    expect(body.settings.find(setting => setting.key === "signup.enabled")?.value).toBe(true);
    expect(body.settings.find(setting => setting.key === "maintenance.enabled")?.value).toBe(false);
  });

  it("إعداد مصطنع في القائمة: يظهر، ويتحقق، ويُحفظ، ويدخل السجل، ولا يتغير شيء آخر", async () => {
    const db = await rawDb(worker);
    const madeUp: ControlSetting = {
      key: "test.made_up",
      group: "parts",
      name: "إعداد تجريبي",
      description: "للاختبار فقط.",
      type: "boolean",
      default: false,
      validate: value => (typeof value === "boolean" ? value : null),
      read: raw => (typeof raw === "boolean" ? raw : false),
      write: value => value,
    };
    const registry = [...CONTROL_SETTINGS, madeUp];
    const actor = { identityId: "idn_test_actor" };
    const before = await readControlCenter(db, registry);
    const entryBefore = before.settings.find(setting => setting.key === "test.made_up");
    expect(entryBefore).toMatchObject({ name: "إعداد تجريبي", value: false, group: "parts", history: [] });

    /* قيمة غير صالحة: مرفوضة 400 بلا كتابة. */
    await expect(
      saveControlSetting(db, madeUp, { value: "yes", expected: false, reason: "قيمة غير صالحة" }, actor, 1),
    ).rejects.toMatchObject({ status: 400 });
    expect((await readControlCenter(db, registry)).settings.find(s => s.key === "test.made_up")?.value).toBe(
      false,
    );

    /* قيمة صالحة: تُحفظ وتدخل السجل. */
    const saved = await saveControlSetting(
      db,
      madeUp,
      { value: true, expected: false, reason: "تجربة الإعداد المصطنع" },
      actor,
      1_700_000_000_000,
    );
    expect(saved).toEqual({ before: false, after: true });
    const after = await readControlCenter(db, registry);
    const entryAfter = after.settings.find(setting => setting.key === "test.made_up");
    expect(entryAfter?.value).toBe(true);
    expect(entryAfter?.history).toEqual([
      /* البند 2: كل سجل في التاريخ يحمل القيمة التي كانت قبل التغيير أيضاً. */
      { value: true, before: false, actorName: null, at: 1_700_000_000_000, reason: "تجربة الإعداد المصطنع" },
    ]);
    expect(await auditRows("test.made_up")).toEqual([
      { meta: { key: "test.made_up", before: false, after: true, reason: "تجربة الإعداد المصطنع" } },
    ]);

    /* لا شيء آخر تغيّر: قيم بقية الإعدادات كما كانت. */
    const strip = (settings: typeof before.settings) =>
      settings.filter(setting => setting.key !== "test.made_up");
    expect(valuesOf(strip(after.settings))).toBe(valuesOf(strip(before.settings)));
  });

  it("الحفظ يرسل القيمة التي رآها المدير: بدونها 400، ومع سبق أحد 409 بلا كتابة ولا سجل", async () => {
    const path = "/api/admin/settings/ask.enabled";
    const noExpected = await putSetting(adminCookie, path, { value: false, reason: "بدون القيمة المرئية" });
    expect(noExpected.status).toBe(400);
    expect(await errorCodeOf(noExpected)).toBe("bad_request");

    const stale = await putSetting(adminCookie, path, {
      value: false,
      expected: false,
      reason: "رأى قيمة ليست الحالية",
    });
    expect(stale.status).toBe(409);
    const staleBody = (await stale.json()) as {
      error: { details: { reason: string; currentValue: unknown } };
    };
    expect(staleBody.error.details).toEqual({ reason: "setting_changed", currentValue: true });
    expect(await auditRows("ask.enabled")).toEqual([]);

    const first = await putSetting(adminCookie, path, {
      value: false,
      expected: true,
      reason: "إيقاف مؤقت للاختبار",
    });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { before: unknown; value: unknown }).before).toBe(true);

    /* المدير الثاني يحمل ما رآه قبل التغيير: يُرفض ويرى القيمة الجديدة. */
    const second = await putSetting(adminCookie, path, {
      value: true,
      expected: true,
      reason: "متأخر عن زميله",
    });
    expect(second.status).toBe(409);
    expect(((await second.json()) as { error: { details: unknown } }).error.details).toEqual({
      reason: "setting_changed",
      currentValue: false,
    });
    expect((await auditRows("ask.enabled")).length).toBe(1);

    /* حفظ القيمة نفسها يُقبل كما كان اليوم ويُسجّل بقبل = بعد. */
    const same = await putSetting(adminCookie, path, {
      value: false,
      expected: false,
      reason: "القيمة نفسها",
    });
    expect(same.status).toBe(200);
    expect((await auditRows("ask.enabled")).length).toBe(2);
  });

  it("حفظان في اللحظة نفسها: واحد يُحفظ، والمرفوض لا يترك سطراً في السجل", async () => {
    const path = "/api/admin/settings/signup.enabled";
    const before = (await auditRows("signup.enabled")).length;
    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        putSetting(adminCookie, path, { value: false, expected: true, reason: `حفظ متزامن ${index}` }),
      ),
    );
    const statuses = responses.map(response => response.status).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409, 409]);
    expect((await auditRows("signup.enabled")).length).toBe(before + 1);
    await putSetting(adminCookie, path, { value: true, expected: false, reason: "إعادة بعد الاختبار" });
  });

  it("التأكيد الثاني: «للجميع» للتوصيل مرفوضة بدونه ومقبولة به", async () => {
    const without = await putSetting(adminCookie, "/api/admin/settings/delivery_v2", {
      value: "everyone",
      expected: "testers",
      reason: "فتح للجميع",
    });
    expect(without.status).toBe(400);
    expect(((await without.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
      "confirmation_required",
    );
    const withConfirm = await putSetting(adminCookie, "/api/admin/settings/delivery_v2", {
      value: "everyone",
      expected: "testers",
      reason: "فتح للجميع بعد التأكيد",
      confirm: true,
    });
    expect(withConfirm.status).toBe(200);
    /* القيمة القديمة true تُقبل كما كانت وتعني «للجميع». */
    const legacy = await putSetting(adminCookie, "/api/admin/settings/delivery_v2", {
      value: "closed",
      expected: "everyone",
      reason: "إغلاق",
    });
    expect(legacy.status).toBe(200);
    const backToLegacy = await putSetting(adminCookie, "/api/admin/settings/delivery_v2", {
      value: false,
      expected: "closed",
      reason: "القيمة القديمة false",
    });
    expect(backToLegacy.status).toBe(200);
    expect(((await backToLegacy.json()) as { value: unknown }).value).toBe("testers");
  });

  it("حدّ داخل كائن rate.limits يُحفظ بالحقل وحده ولا يمس بقية الحدود، وقيمة خارج المدى مرفوضة", async () => {
    const list = (await (await apiGet(worker, adminCookie, "/api/admin/settings")).json()) as {
      settings: Array<{
        key: string;
        field: string | null;
        value: unknown;
        min: number | null;
        max: number | null;
      }>;
    };
    const guestReads = list.settings.find(
      setting => setting.key === "rate.limits" && setting.field === "guestReadsPerMinute",
    );
    expect(guestReads).toMatchObject({ min: 60, max: 6000 });
    const outside = await putSetting(
      adminCookie,
      "/api/admin/settings/rate.limits?field=guestReadsPerMinute",
      {
        value: 10,
        expected: guestReads!.value,
        reason: "قيمة خارج المدى",
      },
    );
    expect(outside.status).toBe(400);
    const inside = await putSetting(
      adminCookie,
      "/api/admin/settings/rate.limits?field=guestReadsPerMinute",
      {
        value: 300,
        expected: guestReads!.value,
        reason: "تضييق تصفح الزائر",
      },
    );
    expect(inside.status).toBe(200);
    const whole = (await (await apiGet(worker, adminCookie, "/api/admin/settings/rate.limits")).json()) as {
      value: Record<string, number>;
    };
    expect(whole.value.guestReadsPerMinute).toBe(300);
    expect(whole.value.marketWritesPerMinute).toBe(100000);
  });

  it("غير المدير لا يحفظ (403) والزائر لا يحفظ (401)", async () => {
    const refused = await putSetting(userCookie, "/api/admin/settings/ask.enabled", {
      value: false,
      expected: true,
      reason: "محاولة من مستخدم",
    });
    expect(refused.status).toBe(403);
    const guest = await putSetting("", "/api/admin/settings/ask.enabled", {
      value: false,
      expected: true,
      reason: "زائر",
    });
    expect(guest.status).toBe(401);
  });
});
