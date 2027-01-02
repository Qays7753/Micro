/**
 * مركز التحكم (أمر 2/1/2027) — البند 5: وضع الصيانة على الخادم.
 *  - اختبار يمرّ على جدول المسارات كله (router.list()): كل قراءة تعمل، وكل
 *    حفظ ليس في قائمة الإعفاء الصريحة يرفضه الخادم 503 maintenance_mode
 *    برسالة المالك، وكل معفى يعمل — فيغطي أي مسار حفظ يُضاف لاحقاً بلا أن
 *    يتذكره أحد.
 *  - الدخول والخروج وتصدير بيانات الشخص وكل عمل الإدارة يعمل، وقيام
 *    المالك بإطفاء الصيانة من المركز نفسه يعمل (لا يُقفل خارجاً أبداً).
 *  - بعد انتهاء الصيانة يعمل الحفظ مجدداً.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { buildRouter } from "../routes.ts";
import { isMaintenanceExempt, needsMaintenanceCheck, isMaintenanceExemptWrite } from "../application/controlCenter/gates.ts";

const ADMIN_EMAIL = "cc-maint-admin@example.test";
let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

async function maintenance(on: boolean, message?: string): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "maintenance.enabled", on, "test", Date.now());
  if (message !== undefined) await putSetting(db, "maintenance.message", message, "test", Date.now());
}

async function codeOf(response: Response): Promise<string> {
  try {
    return String(((await response.json()) as { error?: { code?: string } }).error?.code ?? "");
  } catch {
    return "";
  }
}

function requestFor(route: { method: string; path: string }, cookie: string): Promise<Response> {
  const isRead = READ_METHODS.has(route.method);
  return worker.fetch(`/${route.path}`, {
    method: route.method,
    headers: {
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
      ...(isRead ? {} : { "content-type": "application/json" }),
    },
    ...(isRead ? {} : { body: "{}" }),
  });
}

beforeAll(async () => {
  worker = await startWorker({ bindings: { BOOTSTRAP_OWNER_EMAIL: ADMIN_EMAIL } });
  adminCookie = (await signInAs(worker, { sub: "cc-maint-admin", email: ADMIN_EMAIL, name: "مدير الصيانة" }))
    .cookieHeader;
  const user = await signInAs(worker, {
    sub: "cc-maint-user",
    email: "cc-maint-user@example.test",
    name: "مستخدم",
  });
  userCookie = user.cookieHeader;
});

afterAll(async () => {
  await worker.close();
});

describe("مركز التحكم — البند 5: وضع الصيانة", () => {
  it("الافتراضي متوقف: الحفظ يعمل والجلسة تقول لا صيانة", async () => {
    const session = (await (await apiGet(worker, userCookie, "/api/auth/session")).json()) as {
      switches: { maintenance: { enabled: boolean } };
    };
    expect(session.switches.maintenance.enabled).toBe(false);
    const save = await worker.fetch("/api/account-setup", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: userCookie,
      },
      body: JSON.stringify({}),
    });
    expect(await codeOf(save)).not.toBe("maintenance_mode");
  });

  it("جدول المسارات كله تحت الصيانة: القراءة تعمل، وكل حفظ غير معفى يرفض برسالة المالك، وكل معفى يعمل", async () => {
    await maintenance(true, "نحن في صيانة حتى الساعة 11.");
    /* جلسة مستخدم خصيصاً للتمرير: المسارات المعفاة فيها الخروج، فلا يُستعمل
     * لها حساب الاختبارات الأخرى. */
    const sweeper = await signInAs(worker, {
      sub: "cc-maint-sweeper",
      email: "cc-maint-sweeper@example.test",
      name: "ماسح",
    });
    const routes = buildRouter().list();
    expect(routes.length).toBeGreaterThan(100);
    let refused = 0;
    let exemptOrRead = 0;
    for (const route of routes) {
      const response = await requestFor(route, sweeper.cookieHeader);
      const code = await codeOf(response);
      const mustRefuse = needsMaintenanceCheck(route.method, route.path);
      if (mustRefuse) {
        refused += 1;
        expect(response.status, `${route.method} /${route.path}`).toBe(503);
        expect(code, `${route.method} /${route.path}`).toBe("maintenance_mode");
        const details = (await (await requestFor(route, sweeper.cookieHeader)).json()) as {
          error: { details: { message: string } };
        };
        expect(details.error.details.message, `${route.method} /${route.path}`).toBe(
          "نحن في صيانة حتى الساعة 11.",
        );
      } else {
        exemptOrRead += 1;
        /* المعفى قد يرد 503 لسبب آخر (رابط داخلي بلا رمز مثلًا) — المهم ألا يكون بسبب الصيانة. */
        expect(code, `${route.method} /${route.path}`).not.toBe("maintenance_mode");
      }
    }
    /* الجدول مقسّم بلا ثغرة: كل مسار إما قراءة أو معفى صراحة أو محكوم بالرفض. */
    expect(refused).toBeGreaterThan(50);
    expect(exemptOrRead).toBeGreaterThan(50);
    /* قائمة الإعفاء هي وحدها ما يبقى من الحفظ: الإدارة والداخلي والخروج. */
    const exemptWrites = routes.filter(
      route => !READ_METHODS.has(route.method) && isMaintenanceExempt(route.path),
    );
    for (const route of exemptWrites) {
      expect(
        route.path.startsWith("api/admin/") ||
          route.path.startsWith("api/internal/") ||
          route.path === "api/auth/signout" ||
          route.path === "api/auth/signout-all" ||
          route.path === "api/auth/signout-others" ||
          /^api\/auth\/sessions\/[^/]+$/.test(route.path) ||
          /* أمر «أقسام خارج نماذج المال» 2/1/2027 (البند 5): مسارا البلاغين
           * POST فقط — هما وسيلة المستخدم ليبلغ أثناء الصيانة. */
          isMaintenanceExemptWrite(route.method, route.path),
        route.path,
      ).toBe(true);
    }
    /* المساران موجودان في الجدول بـPOST ومعفيان، وبغير POST غير معفيين. */
    const reportRoute = routes.find(route => route.path === "api/problem-reports" && route.method === "POST");
    const crashRoute = routes.find(route => route.path === "api/client/crash-report" && route.method === "POST");
    expect(reportRoute).toBeDefined();
    expect(crashRoute).toBeDefined();
    expect(isMaintenanceExemptWrite("POST", "api/problem-reports")).toBe(true);
    expect(isMaintenanceExemptWrite("POST", "api/client/crash-report")).toBe(true);
    expect(isMaintenanceExemptWrite("DELETE", "api/problem-reports")).toBe(false);
    expect(isMaintenanceExemptWrite("POST", "api/problem-reports/other")).toBe(false);
    expect(needsMaintenanceCheck("POST", "api/problem-reports")).toBe(false);
    expect(needsMaintenanceCheck("POST", "api/client/crash-report")).toBe(false);
  });

  it("تحت الصيانة: القراءات وتصدير بيانات الشخص والخروج وكل عمل الإدارة تعمل، والحفظ من المستخدم يرفض", async () => {
    /* قراءات. */
    expect((await apiGet(worker, userCookie, "/api/auth/session")).status).toBe(200);
    expect((await apiGet(worker, userCookie, "/api/notifications/center/counts")).status).toBe(200);
    /* تصدير بيانات الشخص (قراءة). */
    const exportResponse = await apiGet(worker, userCookie, "/api/account/mange/export");
    expect(await codeOf(exportResponse)).not.toBe("maintenance_mode");
    /* الدخول نفسه يعمل أثناء الصيانة (مسارا Google قراءتان): مستخدم حالي
     * يدخل من جديد وتُفتح له جلسة — فلا ينغلق أحد خارج التطبيق، ومنه المالك
     * إن انتهت جلسته أثناء الصيانة. */
    const freshSignIn = await signInAs(worker, {
      sub: "cc-maint-returning",
      email: "cc-maint-returning@example.test",
      name: "عائد في الصيانة",
    });
    expect(freshSignIn.cookieHeader).toContain("micro_session=");
    const freshSession = (await (
      await apiGet(worker, freshSignIn.cookieHeader, "/api/auth/session")
    ).json()) as {
      authenticated: boolean;
    };
    expect(freshSession.authenticated).toBe(true);
    /* حفظ من المستخدم: مرفوض برسالة المالك، ولا يُحفظ شيء. */
    const save = await worker.fetch("/api/notification-preferences", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: userCookie,
      },
      body: JSON.stringify({ type: "delivery", enabled: false }),
    });
    expect(save.status).toBe(503);
    const saveBody = (await save.json()) as {
      error: { code: string; message: string; details: { message: string } };
    };
    expect(saveBody.error.code).toBe("maintenance_mode");
    expect(saveBody.error.details.message).toBe("نحن في صيانة حتى الساعة 11.");
    const before = (await apiGet(worker, userCookie, "/api/notification-preferences")).status;
    expect(before).toBe(200);
    /* عمل الإدارة يعمل: قراءة المركز وتغيير إعداد وإيقاف هوية. */
    expect((await apiGet(worker, adminCookie, "/api/admin/settings")).status).toBe(200);
    const adminPut = await worker.fetch("/api/admin/settings/ask.enabled", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({ value: false, expected: true, reason: "إعداد أثناء الصيانة" }),
    });
    expect(adminPut.status).toBe(200);
    /* الإيقاف يسحب جلسات الهوية الموقوفة، فيُوقف حساب مخصص لذلك لا حساب الفحص. */
    const db = await rawDb(worker);
    const target = await signInAs(worker, {
      sub: "cc-maint-target",
      email: "cc-maint-target@example.test",
      name: "هدف",
    });
    const targetRow = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(target.identityEmail)
      .first<{ id: string }>();
    const suspend = await worker.fetch(`/api/admin/panel/identities/${targetRow!.id}/suspend`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({ reason: "إيقاف أثناء الصيانة" }),
    });
    expect(await codeOf(suspend)).not.toBe("maintenance_mode");
    const lift = await worker.fetch(`/api/admin/panel/identities/${targetRow!.id}/lift-suspension`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({ reason: "رفع الإيقاف" }),
    });
    expect(await codeOf(lift)).not.toBe("maintenance_mode");
    /* الخروج بأنواعه يعمل: سحب جلسة، وإخراج الأجهزة الأخرى. */
    const devices = (await (await apiGet(worker, userCookie, "/api/auth/sessions")).json()) as {
      sessions: Array<{ id: string }>;
    };
    const revoke = await worker.fetch(`/api/auth/sessions/${devices.sessions[0]!.id}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: userCookie },
    });
    expect(await codeOf(revoke)).not.toBe("maintenance_mode");
    const others = await worker.fetch("/api/auth/signout-others", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: userCookie,
      },
      body: "{}",
    });
    expect(await codeOf(others)).not.toBe("maintenance_mode");
    /* الخروج الكامل يعمل (حساب مستخدم آخر). */
    const other = await signInAs(worker, {
      sub: "cc-maint-other",
      email: "cc-maint-other@example.test",
      name: "آخر",
    });
    const signout = await worker.fetch("/api/auth/signout", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: other.cookieHeader,
      },
      body: "{}",
    });
    expect(signout.status).toBe(200);
    /* الدخول يعمل: مستخدم حالي يدخل أثناء الصيانة. */
    const again = await signInAs(worker, {
      sub: "cc-maint-other",
      email: "cc-maint-other@example.test",
      name: "آخر",
    });
    expect(again.identityEmail).toBe("cc-maint-other@example.test");
  });

  it("المالك يطفئ الصيانة من المركز نفسه (لا يُقفل خارجاً)، فيعود الحفظ يعمل", async () => {
    const off = await worker.fetch("/api/admin/settings/maintenance.enabled", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: adminCookie,
      },
      body: JSON.stringify({ value: false, expected: true, reason: "انتهت الصيانة" }),
    });
    expect(off.status).toBe(200);
    const save = await worker.fetch("/api/notification-preferences", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: worker.origin,
        "x-micro-api": "1",
        cookie: userCookie,
      },
      body: JSON.stringify({ type: "delivery", enabled: false }),
    });
    expect(await codeOf(save)).not.toBe("maintenance_mode");
  });
});
