/**
 * المهمة 5 (10/12/2026) — قائمة سماح لإيميل حساب Google:
 *  - المفتاح العام `delivery_v2` يبقى false.
 *  - حساب في `delivery_v2_testers` يرى ميزة ديليفري v2 (مسار محمي يفتح 200).
 *  - حساب خارج القائمة لا يراها (503 delivery_v2_disabled).
 *  - الزائر (بلا جلسة) لا يراها أبدًا.
 *  - /api/delivery-v2/state يعكس حالة هذا الحساب: enabled وpublicEnabled
 *    وaccessSource.
 *  - الإعداد يُديره المشرف فقط عبر PUT/GET /api/admin/settings/:key،
 *    والمقارنة غير حساسة لحالة الأحرف (TESTER@ يُخزَّن صغيرًا ويقبل).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let adminCookie: string;
let testerCookie: string;
let outsiderCookie: string;

const TESTER_EMAIL = "delivery-tester@example.test";
const OUTSIDER_EMAIL = "delivery-outsider@example.test";

async function grantAdmin(email: string): Promise<void> {
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (identity === null) throw new Error(`admin identity missing: ${email}`);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1) ON CONFLICT (identity_id, role) DO UPDATE SET status='active'",
    )
    .bind(identity.id)
    .run();
}

/* الخطوة 3 (أ.14.4): السبب إلزامي في PUT الإعدادات — الغلاف يرسله دائماً. */
async function putSetting(cookie: string, key: string, value: unknown): Promise<Response> {
  /* مركز التحكم (أمر 2/1/2027 — البند 1): الحفظ يرسل القيمة التي رآها المدير. */
  const current = (await (
    await worker.fetch(`/api/admin/settings/${key}`, { headers: { cookie } })
  ).json()) as {
    value?: unknown;
  };
  return worker.fetch(`/api/admin/settings/${key}`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
    },
    body: JSON.stringify({ value, expected: current.value ?? null, reason: "سبب فحص إعدادات الخطوة 3" }),
  });
}

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "testers-admin", email: "testers-admin@example.test" }))
    .cookieHeader;
  await grantAdmin("testers-admin@example.test");
  testerCookie = (await signInAs(worker, { sub: "delivery-tester", email: TESTER_EMAIL })).cookieHeader;
  outsiderCookie = (await signInAs(worker, { sub: "delivery-outsider", email: OUTSIDER_EMAIL })).cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("المهمة 5 — قائمة سماح مختبِري ديليفري v2", () => {
  it("المفتاح العام false، والإعداد يُحفظ صغيرًا، وغير المشرف لا يقرأه", async () => {
    const saved = await putSetting(adminCookie, "delivery_v2_testers", [TESTER_EMAIL.toUpperCase()]);
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as { value: unknown };
    expect(savedBody.value).toEqual([TESTER_EMAIL]);

    const db = await rawDb(worker);
    const flag = await db
      .prepare("SELECT value_json FROM network_settings WHERE key = 'delivery_v2'")
      .first<{ value_json: string }>();
    expect(flag === null || flag.value_json === "false").toBe(true);

    const read = await worker.fetch("/api/admin/settings/delivery_v2_testers", {
      headers: { cookie: adminCookie },
    });
    expect(read.status).toBe(200);
    expect(((await read.json()) as { value: unknown }).value).toEqual([TESTER_EMAIL]);

    const refused = await worker.fetch("/api/admin/settings/delivery_v2_testers", {
      headers: { cookie: outsiderCookie },
    });
    expect(refused.status).toBe(403);
  });

  it("حساب في القائمة يرى الميزة: state مفتوح له ومسار v2 يرجع 200", async () => {
    const state = await worker.fetch("/api/delivery-v2/state", { headers: { cookie: testerCookie } });
    expect(state.status).toBe(200);
    const body = (await state.json()) as {
      enabled: boolean;
      publicEnabled: boolean;
      accessSource: string;
    };
    expect(body.enabled).toBe(true);
    expect(body.publicEnabled).toBe(false);
    expect(body.accessSource).toBe("allowlist");

    const projects = await worker.fetch("/api/delivery-v2/projects", { headers: { cookie: testerCookie } });
    expect(projects.status).toBe(200);
  });

  it("حساب خارج القائمة لا يرى الميزة: state مغلق والمسار 503", async () => {
    const state = await worker.fetch("/api/delivery-v2/state", { headers: { cookie: outsiderCookie } });
    const body = (await state.json()) as {
      enabled: boolean;
      publicEnabled: boolean;
      accessSource: string;
    };
    expect(body.enabled).toBe(false);
    expect(body.publicEnabled).toBe(false);
    expect(body.accessSource).toBe("none");

    const projects = await worker.fetch("/api/delivery-v2/projects", { headers: { cookie: outsiderCookie } });
    expect(projects.status).toBe(503);
    const error = (await projects.json()) as { error: { code: string } };
    expect(error.error.code).toBe("delivery_v2_disabled");
  });

  it("الزائر لا يرى الميزة أبدًا: المسار العام 503 والمفتاح العام false", async () => {
    const directory = await worker.fetch("/api/delivery-v2/directory");
    expect(directory.status).toBe(503);
    const error = (await directory.json()) as { error: { code: string } };
    expect(error.error.code).toBe("delivery_v2_disabled");
  });
});
