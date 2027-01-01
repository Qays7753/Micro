/**
 * مركز التحكم (أمر 2/1/2027) — البند 3: فتح الأقسام وإغلاقها، حالة بخالصها.
 *  - (أ) السوق: مفتوح (الافتراضي) ثم مغلق — رفض أفعاله برسالة المالك.
 *  - (ب) التوصيل: مغلق / للمختبرين فقط (الافتراضي) / للجميع — من يراه،
 *    والرسالة في القراءة ومع الرفض.
 *  - (ج) اسأل مايكرو: يعمل (الافتراضي) ثم متوقف — كل مساراته ترد بالرسالة
 *    ومسارات إدارته تبقى، والخادم يرفض لا الشاشة فقط.
 *  - (د) الحسابات الجديدة: مفتوحة (الافتراضي) ثم مغلقة — الجديد يرى
 *    الرسالة ولا يُنشأ له حساب، والحالي يدخل، وأول مدير لا يُمنع.
 *  - المفاتيح العامة تصل داخل رد الجلسة للزائر والمسجل (بلا طلب جديد).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";

const ADMIN_EMAIL = "cc-switch-admin@example.test";
const TESTER_EMAIL = "cc-tester@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;
let testerCookie: string;

async function putSettingAdmin(
  key: string,
  value: unknown,
  expected: unknown,
  reason: string,
  confirm = false,
) {
  const response = await worker.fetch(`/api/admin/settings/${key}`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: adminCookie,
    },
    body: JSON.stringify({ value, expected, reason, ...(confirm ? { confirm: true } : {}) }),
  });
  if (response.status !== 200) throw new Error(`put ${key} → ${response.status} ${await response.text()}`);
}

/** رمز الخطأ ورسالة المالك منه (يُقرأ مرة واحدة — الجسم لا يُقرأ مرتين). */
async function errorOf(response: Response): Promise<{ code: string; message: string }> {
  const body = (await response.json()) as { error: { code: string; details?: { message?: unknown } } };
  return { code: String(body.error.code), message: String(body.error.details?.message) };
}

async function errorCodeOf(response: Response): Promise<string> {
  return (await errorOf(response)).code;
}

async function sessionOf(cookie: string | null): Promise<Record<string, unknown>> {
  const response = await apiGet(worker, cookie, "/api/auth/session");
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

/** يكتب رسالة مخصصة مباشرة (كما يفعل المدير من المركز) دون المرور بالـAPI. */
async function seedMessage(key: string, text: string): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, key, text, "test", Date.now());
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (
    await signInAs(worker, { sub: "cc-switch-admin", email: ADMIN_EMAIL, name: "مدير المفاتيح" })
  ).cookieHeader;
  userCookie = (
    await signInAs(worker, { sub: "cc-switch-user", email: "cc-switch-user@example.test", name: "مستخدم" })
  ).cookieHeader;
  testerCookie = (await signInAs(worker, { sub: "cc-switch-tester", email: TESTER_EMAIL, name: "مختبر" }))
    .cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("البند 3أ — السوق مفتوح/مغلق", () => {
  it("الافتراضي مفتوح: رد الجلسة يقول مفتوحاً بلا رسالة مخصصة، وفعل السوق لا يُرفض بسبب الإيقاف", async () => {
    const session = await sessionOf(userCookie);
    const switches = session.switches as { market: { enabled: boolean; message: string } };
    expect(switches.market.enabled).toBe(true);
    const write = await apiPost(worker, userCookie, "/api/market/v2/vendor/profile", {});
    expect(await errorCodeOf(write)).not.toBe("module_globally_disabled");
  });

  it("مغلق: فعل السوق يُرفض 503 برسالة المالك الافتراضية، ثم برسالته المخصصة، والجلسة تقول مغلق", async () => {
    await putSettingAdmin("market.enabled", false, true, "إيقاف السوق للاختبار");
    const write = await apiPost(worker, userCookie, "/api/market/v2/vendor/profile", {});
    expect(write.status).toBe(503);
    const writeError = await errorOf(write);
    expect(writeError.code).toBe("module_globally_disabled");
    expect(writeError.message).toBe(
      "السوق متوقف مؤقتاً بقرار من الإدارة. سيعود إلى العمل قريباً، وبياناتك محفوظة.",
    );
    /* القراءة تبقى متاحة كما كانت (EX-D19). */
    const read = await apiGet(worker, userCookie, "/api/market/v2/listings");
    expect(read.status).toBe(200);
    const session = await sessionOf(userCookie);
    expect((session.switches as { market: { enabled: boolean } }).market.enabled).toBe(false);

    /* رسالة المالك المخصصة تحل محل الافتراضية. */
    await seedMessage("market.closed_message", "السوق مغلق اليوم للتحديث.");
    const custom = await apiPost(worker, userCookie, "/api/market/v2/vendor/profile", {});
    expect((await errorOf(custom)).message).toBe("السوق مغلق اليوم للتحديث.");
    const guest = await sessionOf(null);
    expect((guest.switches as { market: { enabled: boolean; message: string } }).market).toEqual({
      enabled: false,
      message: "السوق مغلق اليوم للتحديث.",
    });

    /* إعادة التشغيل تعيد كل شيء. */
    await putSettingAdmin("market.enabled", true, false, "إعادة السوق");
    const restored = await apiPost(worker, userCookie, "/api/market/v2/vendor/profile", {});
    expect(await errorCodeOf(restored)).not.toBe("module_globally_disabled");
  });
});

describe("البند 3ب — التوصيل: مغلق / للمختبرين فقط / للجميع", () => {
  it("الافتراضي للمختبرين فقط: المختبر يراه وغيره لا، ورسالة الإغلاق تصل في القراءة ومع الرفض", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2_testers", [TESTER_EMAIL], "test", Date.now());
    const testerState = (await (await apiGet(worker, testerCookie, "/api/delivery-v2/state")).json()) as {
      enabled: boolean;
      accessSource: string;
      message: string;
    };
    expect(testerState).toMatchObject({ enabled: true, accessSource: "allowlist" });
    const userState = (await (await apiGet(worker, userCookie, "/api/delivery-v2/state")).json()) as {
      enabled: boolean;
      accessSource: string;
      message: string;
    };
    expect(userState).toMatchObject({ enabled: false, accessSource: "none" });
    expect(userState.message).toBe("التوصيل غير متاح الآن. سيعود قريباً، وبياناتك محفوظة.");
    const refused = await apiGet(worker, userCookie, "/api/delivery-v2/directory");
    expect(refused.status).toBe(503);
    const refusedError = await errorOf(refused);
    expect(refusedError.code).toBe("delivery_v2_disabled");
    expect(refusedError.message).toBe("التوصيل غير متاح الآن. سيعود قريباً، وبياناتك محفوظة.");
    const testerDirectory = await apiGet(worker, testerCookie, "/api/delivery-v2/directory");
    expect(testerDirectory.status).toBe(200);
    /* الجلسة تحمل وصول هذا الحساب: المختبر نعم وغيره لا، والزائر لا. */
    expect((await sessionOf(testerCookie)).switches).toMatchObject({
      delivery: { mode: "testers", enabled: true },
    });
    expect((await sessionOf(userCookie)).switches).toMatchObject({
      delivery: { mode: "testers", enabled: false },
    });
    expect((await sessionOf(null)).switches).toMatchObject({ delivery: { mode: "testers", enabled: false } });
  });

  it("مغلق: لا يراه حتى المختبر، ورسالة المالك المخصصة تظهر", async () => {
    await seedMessage("delivery.closed_message", "التوصيل متوقف حتى إشعار آخر.");
    await putSettingAdmin("delivery_v2", "closed", "testers", "إغلاق التوصيل");
    const testerState = (await (await apiGet(worker, testerCookie, "/api/delivery-v2/state")).json()) as {
      enabled: boolean;
      message: string;
    };
    expect(testerState.enabled).toBe(false);
    expect(testerState.message).toBe("التوصيل متوقف حتى إشعار آخر.");
    const refused = await apiGet(worker, testerCookie, "/api/delivery-v2/directory");
    expect(refused.status).toBe(503);
    expect((await errorOf(refused)).message).toBe("التوصيل متوقف حتى إشعار آخر.");
    expect((await sessionOf(testerCookie)).switches).toMatchObject({
      delivery: { mode: "closed", enabled: false },
    });
  });

  it("للجميع: يراه كل المسجلين والزائر يرى المفتاح العام مفتوحاً", async () => {
    await putSettingAdmin("delivery_v2", "everyone", "closed", "فتح للجميع بعد التأكيد", true);
    const userState = (await (await apiGet(worker, userCookie, "/api/delivery-v2/state")).json()) as {
      enabled: boolean;
      publicEnabled: boolean;
    };
    expect(userState).toMatchObject({ enabled: true, publicEnabled: true });
    expect((await apiGet(worker, userCookie, "/api/delivery-v2/directory")).status).toBe(200);
    expect((await sessionOf(null)).switches).toMatchObject({
      delivery: { mode: "everyone", enabled: true },
    });
    /* العودة إلى الافتراضي. */
    await putSettingAdmin("delivery_v2", "testers", "everyone", "العودة للمختبرين");
  });
});

describe("البند 3ج — اسأل مايكرو يعمل/متوقف ككل", () => {
  it("الافتراضي يعمل: الحالة 200 والجلسة تقول يعمل", async () => {
    const status = await apiGet(worker, userCookie, "/api/ask/status");
    expect(status.status).toBe(200);
    expect((await sessionOf(userCookie)).switches).toMatchObject({ ask: { enabled: true } });
  });

  it("متوقف: كل مساراته ترد 503 ask_disabled برسالة الإغلاق، ومسارات إدارته تبقى، والزر يختفي من رد الجلسة", async () => {
    await putSettingAdmin("ask.enabled", false, true, "إيقاف اسأل مايكرو للاختبار");
    await seedMessage("ask.closed_message", "اسأل مايكرو يعود غداً.");
    const status = await apiGet(worker, userCookie, "/api/ask/status");
    expect(status.status).toBe(503);
    const statusError = await errorOf(status);
    expect(statusError.code).toBe("ask_disabled");
    expect(statusError.message).toBe("اسأل مايكرو يعود غداً.");
    const question = await apiPost(worker, userCookie, "/api/ask", { question: "كم بيعي؟" });
    expect(await errorCodeOf(question)).toBe("ask_disabled");
    const consent = await apiPost(worker, userCookie, "/api/ask/consent", {});
    expect(await errorCodeOf(consent)).toBe("ask_disabled");
    const assistant = await apiGet(worker, userCookie, "/api/ask/assistant");
    expect(await errorCodeOf(assistant)).toBe("ask_disabled");
    /* الزائر أيضاً. */
    expect((await errorCodeOf(await apiGet(worker, null, "/api/ask/status"))).toString()).toBe(
      "ask_disabled",
    );
    /* مسارات إدارة المساعد الذكي تبقى تعمل للمدير (وليست من api/ask/*). */
    const adminAsk = await apiGet(worker, adminCookie, "/api/admin/ask");
    expect(adminAsk.status).toBe(200);
    const session = await sessionOf(userCookie);
    expect((session.switches as { ask: { enabled: boolean; message: string } }).ask).toEqual({
      enabled: false,
      message: "اسأل مايكرو يعود غداً.",
    });
    await putSettingAdmin("ask.enabled", true, false, "إعادة تشغيل اسأل مايكرو");
    expect((await apiGet(worker, userCookie, "/api/ask/status")).status).toBe(200);
  });
});

describe("البند 3د — الحسابات الجديدة مفتوحة/مغلقة", () => {
  it("الافتراضي مفتوح: حساب جديد يدخل (302) وينشأ صف له", async () => {
    const fresh = await signInAs(worker, {
      sub: "cc-new-open",
      email: "cc-new-open@example.test",
      name: "جديد",
    });
    expect(fresh.identityEmail).toBe("cc-new-open@example.test");
  });

  it("مغلق: الحساب الجديد يرى صفحة 403 برسالة الإغلاق ولا يُنشأ له حساب، والحالي يدخل كالمعتاد", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "signup.enabled", false, "test", Date.now());
    await putSetting(db, "signup.closed_message", "التسجيل متوقف هذا الأسبوع.", "test", Date.now());
    /* مستخدم حالي يدخل كالمعتاد. */
    const existing = await signInAs(worker, {
      sub: "cc-switch-user",
      email: "cc-switch-user@example.test",
      name: "مستخدم",
    });
    expect(existing.identityEmail).toBe("cc-switch-user@example.test");
    /* شخص جديد: 403 برسالة المالك وبلا صف حساب ولا جلسة. */
    const startResponse = await worker.fetch("/api/auth/google/start");
    const flowCookie = /micro_flow=([^;]+)/.exec(startResponse.headers.get("set-cookie") ?? "")?.[1] ?? "";
    const location = new URL(startResponse.headers.get("location") ?? "");
    const state = location.searchParams.get("state") ?? "";
    const nonce = location.searchParams.get("nonce") ?? "";
    worker.googleMock.nextPayload = {
      iss: "https://accounts.google.com",
      aud: "test-client-id",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce,
      sub: "cc-closed-new",
      email: "cc-closed-new@example.test",
      email_verified: true,
      name: "جديد",
      picture: null,
    };
    const refused = await worker.fetch(
      `/api/auth/google/callback?code=c&state=${encodeURIComponent(state)}`,
      {
        headers: { cookie: `micro_flow=${flowCookie}` },
      },
    );
    expect(refused.status).toBe(403);
    const html = await refused.text();
    expect(html).toContain("التسجيل متوقف هذا الأسبوع.");
    expect(html).toContain("التسجيل مغلق حالياً");
    expect(refused.headers.get("set-cookie")).toBeNull();
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE google_sub = ?")
      .bind("cc-closed-new")
      .first();
    expect(row).toBeNull();
    const auditRow = await db
      .prepare("SELECT id FROM network_audit_event WHERE action = 'signin_signup_closed_refused'")
      .first();
    expect(auditRow).not.toBeNull();
    /* الجلسة (للزائر) تحمل الحالة والرسالة. */
    expect((await sessionOf(null)).switches).toMatchObject({
      signup: { enabled: false, message: "التسجيل متوقف هذا الأسبوع." },
    });
  });

  it("أول مدير لا يُمنع: عامل بلا أي مدير والتسجيل مغلق — صاحب بريد الإقلاع يدخل ويصير مديراً", async () => {
    /* عامل مستقل (يبدأ قاعدة نظيفة) — آخر اختبار في الملف لأنه يفرغ الجداول. */
    const ownerWorker = await startWorker({
      bindings: { BOOTSTRAP_OWNER_EMAIL: "cc-closed-owner@example.test" },
    });
    try {
      const db = await rawDb(ownerWorker);
      await putSetting(db, "signup.enabled", false, "test", Date.now());
      const owner = await signInAs(ownerWorker, {
        sub: "cc-closed-owner",
        email: "cc-closed-owner@example.test",
        name: "المالك",
      });
      const session = await apiGet(ownerWorker, owner.cookieHeader, "/api/auth/session");
      expect(((await session.json()) as { isAdmin: boolean }).isAdmin).toBe(true);
    } finally {
      await ownerWorker.close();
    }
  });
});
