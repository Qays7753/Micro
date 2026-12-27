/**
 * Delivery v2 foundation acceptance (delivery plan part 2أ — خطة التنفيذ
 * §المرحلة 2): real workerd over the real PostgreSQL target, exercising the
 * foundation slice end to end.
 *
 * Covered (each with its plan item):
 *  - 2أ item 8 — the delivery_v2 flag: CLOSED by default (every gated route
 *    fails closed 503), opens only through the admin allowlist setting.
 *  - 2أ item 1 — the unified project: two per account (ordinal 1..2), the
 *    third refused, names validated, admins hold no business projects.
 *  - 2أ item 2 — identifiers: driver/booking numbers from the sequences are
 *    sequential and never repeat.
 *  - 2أ item 3 — settings: the defaults read from the settings module alone.
 *  - 2أ item 4 — the permanent logs: INSERT works, UPDATE and DELETE abort
 *    at the database level (the ledger-trigger guard), for BOTH the booking
 *    and the driver event logs.
 *  - 2أ item 5 — the scheduled structure: admin manual run, empty transition
 *    registry (zero transitions, zero notifications), idempotent retention
 *    purge of the G-03 box, non-admin refused.
 *  - 2أ item 6 — G-05's trial notification: writes exactly one box row to
 *    the caller with the honest best-effort push status.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { allocateBookingNo, allocateDriverNo } from "../application/delivery/identifiers.ts";
import { deliveryV2SettingsDefaults } from "../application/delivery/settings.ts";
import { DELIVERY_V2_NOTIFICATION_TYPES } from "../audit.ts";
import { runDeliveryScheduledTick } from "../application/delivery/scheduledTask.ts";

const DAY = 24 * 60 * 60 * 1000;

let worker: WorkerInstance;

beforeAll(async () => {
  worker = await startWorker();
});

afterAll(async () => {
  await worker.close();
});

async function enableDeliveryV2(): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
}

describe("2أ item 8 — the feature flag is closed until 4ج", () => {
  it("serves the honest closed state and fails the gated route closed", async () => {
    const user = await signInAs(worker, { sub: "dv2-flag", email: "dv2-flag@example.test" });
    const state = await apiGet(worker, user.cookieHeader, "/api/delivery-v2/state");
    expect(state.status).toBe(200);
    const body = (await state.json()) as { enabled: boolean; settings: Record<string, number> };
    expect(body.enabled).toBe(false);
    expect(body.settings).toEqual(deliveryV2SettingsDefaults());

    const gated = await apiGet(worker, user.cookieHeader, "/api/delivery-v2/projects");
    expect(gated.status).toBe(503);
    expect(((await gated.json()) as { error: { code: string } }).error.code).toBe("delivery_v2_disabled");
  });

  it("refuses guests on every v2 route EXCEPT the state read (SYS-09)", async () => {
    /* أمر ما قبل الإطلاق 3.1 (SYS-09 + امتداده): الاختبار القديم أثبت عمداً
     * 401 على قراءة الحالة للزائر — وهو عين السلوك الذي كسر الدليل العام
     * وصفحة دخول الدليل (البوابة تحوّل الرفض إلى error). الأمر الجديد يجعل
     * قراءة الحالة بلا جلسة: الزائر يأخذ الحالة العامة الصادقة، وكل مسار
     * v2 آخر يبقى خلف الجلسة كما كان. */
    const guestState = await apiGet(worker, null, "/api/delivery-v2/state");
    expect(guestState.status).toBe(200);
    const body = (await guestState.json()) as {
      enabled: boolean;
      publicEnabled: boolean;
      accessSource: string;
      settings: Record<string, unknown>;
    };
    expect(body.enabled).toBe(false);
    expect(body.publicEnabled).toBe(false);
    expect(body.accessSource).toBe("none");
    /* الزائر لا يستلم قائمة المختبِرين (إيميلات حسابات) — لا سطح زائر يستهلكها. */
    expect(body.settings).not.toHaveProperty("testers");

    const projects = await apiGet(worker, null, "/api/delivery-v2/projects");
    expect(projects.status).toBe(401);
  });
});

describe("أمر ما قبل الإطلاق 3.1 — SYS-09: الزائر والحالة العامة", () => {
  it("with the public flag open the guest reads the public state", async () => {
    await enableDeliveryV2();
    const guestState = await apiGet(worker, null, "/api/delivery-v2/state");
    expect(guestState.status).toBe(200);
    const body = (await guestState.json()) as {
      enabled: boolean;
      publicEnabled: boolean;
      accessSource: string;
      settings: Record<string, unknown>;
    };
    expect(body.enabled).toBe(true);
    expect(body.publicEnabled).toBe(true);
    expect(body.accessSource).toBe("flag");
    expect(body.settings).not.toHaveProperty("testers");
    /* مسارات الأعمال تبقى للجلسة وحدها — الزائر يتصفح أسطح الدليل العامة فقط. */
    const projects = await apiGet(worker, null, "/api/delivery-v2/projects");
    expect(projects.status).toBe(401);
  });
});

describe("2أ item 1 — the unified project (option ج)", () => {
  /* M-06 (أمر 27/12/2026 — القرار 1 المعتمد: مشروع واحد لكل حساب): كان
   * الاختبار يثبّت مشروعين ورفض الثالث بـ409 — سلوك قديم تغيّر بالقرار:
   * طلب إنشاء ثانٍ من التوصيل يعيد المشروع الموجود نفسه (200) بلا 409
   * ولا مشروع ثانٍ. عُدّل الاختبار لهذا السبب الموثق. */
  it("creates the single project and a second request returns the existing one (M-06 القرار 1)", async () => {
    await enableDeliveryV2();
    const owner = await signInAs(worker, { sub: "dv2-owner", email: "dv2-owner@example.test" });

    const empty = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as { projects: unknown[] }).projects).toHaveLength(0);

    const first = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروعي الأول",
    });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as {
      project: { id: string; ordinal: number; manageEnabled: boolean; name: string };
    };
    expect(firstBody.project.ordinal).toBe(1);
    expect(firstBody.project.manageEnabled).toBe(true);
    expect(firstBody.project.name).toBe("مشروعي الأول");

    /* طلب إنشاء ثانٍ يعيد المشروع الموجود نفسه — لا 409 ولا مشروعاً ثانياً. */
    const second = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروعي الثاني",
    });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { project: { id: string; ordinal: number } };
    expect(secondBody.project.id).toBe(firstBody.project.id);
    expect(secondBody.project.ordinal).toBe(1);

    const list = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
    const projects = ((await list.json()) as { projects: { id: string; ordinal: number }[] }).projects;
    expect(projects).toHaveLength(1);
    expect(projects.map(p => p.ordinal)).toEqual([1]);
  });

  it("validates the project name", async () => {
    const owner = await signInAs(worker, { sub: "dv2-name", email: "dv2-name@example.test" });
    const bad = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: "  ق  ",
    });
    expect(bad.status).toBe(400);
    const wrongField = await apiPost(worker, owner.cookieHeader, "/api/delivery-v2/projects", {
      name: 5,
    });
    expect(wrongField.status).toBe(400);
  });

  it("refuses the admin account business projects (no business roles)", async () => {
    const admin = await signInAs(worker, { sub: "dv2-admin", email: "dv2-admin@example.test" });
    const db = await rawDb(worker);
    const adminIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-admin@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
      )
      .bind(adminIdentity!.id)
      .run();
    const refused = await apiPost(worker, admin.cookieHeader, "/api/delivery-v2/projects", {
      name: "مشروع الإدارة",
    });
    expect(refused.status).toBe(403);
  });
});

describe("2أ item 2 — identifiers: sequential, never reused", () => {
  it("allocates strictly increasing driver and booking numbers", async () => {
    const db = await rawDb(worker);
    const d1 = await allocateDriverNo(db);
    const d2 = await allocateDriverNo(db);
    expect(d2).toBeGreaterThan(d1);
    const b1 = await allocateBookingNo(db);
    const b2 = await allocateBookingNo(db);
    expect(b2).toBeGreaterThan(b1);
    // The spec's examples live at 4 and 5 digits; the starts are documented
    // in migration 0021 and no code assumes exact values.
    expect(d1).toBeGreaterThan(0);
    expect(b1).toBeGreaterThan(0);
  });
});

describe("2أ item 4 — the permanent event logs are append-only", () => {
  it("rejects UPDATE and DELETE on delivery_driver_event at the DB level", async () => {
    const db = await rawDb(worker);
    const driver = await signInAs(worker, { sub: "dv2-driverlog", email: "dv2-driverlog@example.test" });
    void driver;
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-driverlog@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, work_copy_json, created_at, updated_at) VALUES (?, ?, '{}', 1, 1)",
      )
      .bind(`dp_driverlog`, identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO delivery_driver_event (driver_profile_id, actor_kind, event_type, created_at) VALUES (?, 'driver', 'log_probe', 1)",
      )
      .bind(`dp_driverlog`)
      .run();
    await expect(
      db.prepare("UPDATE delivery_driver_event SET event_type = 'x' WHERE event_type = 'log_probe'").run(),
    ).rejects.toThrow();
    await expect(
      db.prepare("DELETE FROM delivery_driver_event WHERE event_type = 'log_probe'").run(),
    ).rejects.toThrow();
    // INSERT still works (the guard only blocks mutation of existing rows).
    await db
      .prepare(
        "INSERT INTO delivery_driver_event (driver_profile_id, actor_kind, event_type, created_at) VALUES (?, 'system', 'log_probe', 2)",
      )
      .bind(`dp_driverlog`)
      .run();
  });

  it("rejects UPDATE and DELETE on delivery_booking_event at the DB level", async () => {
    const db = await rawDb(worker);
    const owner = await signInAs(worker, { sub: "dv2-bookinglog", email: "dv2-bookinglog@example.test" });
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-bookinglog@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_project (id, owner_identity_id, name, manage_enabled, ordinal, created_at, updated_at) VALUES (?, ?, 'مشروع سجل', TRUE, 1, 1, 1)",
      )
      .bind("prj_bookinglog", identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, work_copy_json, created_at, updated_at) VALUES (?, ?, '{}', 1, 1)",
      )
      .bind("dp_bookinglog", identity!.id)
      .run();
    /* ديليفري v2 — الجزء 3ب (نفس-الـPR): مواعيد الطلب المزروع للسجل
     * مستقبلية كي لا تُنهيه قاعدة 3ب «انتهاء بلا رد عند بداية_الوصول»
     * ويبقى اختبار التكتلة أدناه صفر-انتقالات (المكوث الآمن لا الخمول
     * الكاذب) — القاعدة نفسها مثبتة باختباراتها في 3ب. */
    await db
      .prepare(
        "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, need_type, payload_json, ready_from, arrival_start, arrival_end, status, created_at, updated_at) " +
          "VALUES ('bk_logprobe', 20001, ?, ?, ?, 'deliver_to_customer', '{}', 999999999000, 1000086400000, 1000172800000, 'awaiting_driver', 1, 1)",
      )
      .bind("prj_bookinglog", "dp_bookinglog", identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO delivery_booking_event (booking_id, actor_kind, axis, event_type, created_at) VALUES ('bk_logprobe', 'system', 'status', 'log_probe', 1)",
      )
      .run();
    await expect(
      db.prepare("UPDATE delivery_booking_event SET event_type = 'x' WHERE event_type = 'log_probe'").run(),
    ).rejects.toThrow();
    await expect(
      db.prepare("DELETE FROM delivery_booking_event WHERE event_type = 'log_probe'").run(),
    ).rejects.toThrow();
  });

  it("enforces the booking status CHECK (the 12 states only)", async () => {
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-bookinglog@example.test")
      .first<{ id: string }>();
    await expect(
      db
        .prepare(
          "INSERT INTO delivery_booking (id, booking_no, project_id, driver_profile_id, requester_identity_id, need_type, payload_json, ready_from, arrival_start, arrival_end, status, created_at, updated_at) " +
            "VALUES ('bk_badstate', 20002, ?, ?, ?, 'deliver_to_customer', '{}', 1, 2, 3, 'in_progress', 1, 1)",
        )
        .bind("prj_bookinglog", "dp_bookinglog", identity!.id)
        .run(),
    ).rejects.toThrow();
  });
});

describe("2أ item 6 — G-05's trial notification", () => {
  it("writes exactly the caller's trial row with the honest push status", async () => {
    const user = await signInAs(worker, { sub: "dv2-testnotif", email: "dv2-testnotif@example.test" });
    const send = await apiPost(worker, user.cookieHeader, "/api/delivery-v2/notifications/test", {});
    expect(send.status).toBe(200);
    const body = (await send.json()) as {
      ok: boolean;
      notification: { type: string };
      push: { status: string };
    };
    expect(body.ok).toBe(true);
    expect(body.notification.type).toBe("dv2_test");
    // The provider is not configured in any environment: the honest state.
    expect(["skipped_not_configured", "no_subscription"]).toContain(body.push.status);

    const db = await rawDb(worker);
    const row = await db
      .prepare(
        "SELECT type, target_path, payload_json FROM network_notification WHERE type = 'dv2_test' ORDER BY id DESC",
      )
      .bind()
      .first<{ type: string; target_path: string; payload_json: string }>();
    expect(row!.type).toBe("dv2_test");
    expect(row!.target_path).toBe("/v2/notifications/setup");
  });
});

describe("2أ item 5 — the scheduled structure (isolated, idempotent)", () => {
  it("runs the tick twice: zero transitions, no duplicated purge", async () => {
    const db = await rawDb(worker);
    const before = await runDeliveryScheduledTick(db, 1_000_000_000_000);
    /* ديليفري v2 — الجزء 3ب ثم 3ج (نفس-الـPR 06/12/2026): قاعدتا 3ب
     * (§3.2 سطرا 1-2: الانتهاء بلا رد والتذكير بقرار 4) + ثماني قواعد 3ج
     * (تثبيت «لم يحضر» بقرار 18 والإغلاق التلقائي وتذكيره و«مؤكد بلا
     * حركة» والعالقة والتذكيرات الثلاثة) = 10 — كلها idempotent بعلاماتها. */
    expect(before.registeredRules).toBe(
      11,
    ); /* الجزء 3د (نفس-الـPR 06/12/2026): +1 — قاعدة تذكير التقييم بعد 24 ساعة داخل نافذة 48 (remind_rating)؛ 10→11 */
    expect(before.transitionsApplied).toBe(0);
    expect(before.notificationsSent).toBe(0);

    // Seed the box: one stale row (beyond the 30-day retention) and one
    // fresh row. The permanent logs are untouched by the tick — only the
    // G-03 box.
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-bookinglog@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) VALUES (?, 'dv2_test', '/v2/notifications', NULL, ?, 'stale-probe')",
      )
      .bind(identity!.id, 1_000_000_000_000 - 40 * DAY)
      .run();
    await db
      .prepare(
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) VALUES (?, 'dv2_test', '/v2/notifications', NULL, ?, 'fresh-probe')",
      )
      .bind(identity!.id, 1_000_000_000_000 - DAY)
      .run();
    /* أمر ما قبل الإطلاق 3.7 (SYS-16): صف قديم من وحدة أخرى (سوق) في الصندوق
     * نفسه — سياسة احتفاظ التوصيل لا ترثه: يبقى بعد الكنس. */
    await db
      .prepare(
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) VALUES (?, 'market_report_result', '/market/notifications', NULL, ?, 'stale-other-unit')",
      )
      .bind(identity!.id, 1_000_000_000_000 - 40 * DAY)
      .run();

    const first = await runDeliveryScheduledTick(db, 1_000_000_000_000);
    expect(first.notificationsPurged).toBe(1);
    const remaining = await db
      .prepare(
        "SELECT COUNT(*) AS c FROM network_notification WHERE idempotency_key IN ('stale-probe', 'fresh-probe', 'stale-other-unit')",
      )
      .bind()
      .first<{ c: number }>();
    expect(remaining!.c).toBe(2);
    /* صف الوحدة الأخرى القديم باقٍ — الحذف لأنواع dv2_* حصرًا. */
    const otherUnitRow = await db
      .prepare("SELECT COUNT(*) AS c FROM network_notification WHERE idempotency_key = 'stale-other-unit'")
      .bind()
      .first<{ c: number }>();
    expect(Number(otherUnitRow!.c)).toBe(1);

    // Idempotent: the second run purges nothing new.
    const second = await runDeliveryScheduledTick(db, 1_000_000_000_000);
    expect(second.notificationsPurged).toBe(0);
    expect(second.retentionDays).toBe(30);
  });

  it("exposes the admin manual run and refuses non-admins", async () => {
    const admin = await signInAs(worker, { sub: "dv2-sched-admin", email: "dv2-sched-admin@example.test" });
    const db = await rawDb(worker);
    const adminIdentity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("dv2-sched-admin@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
      )
      .bind(adminIdentity!.id)
      .run();
    const run = await apiPost(worker, admin.cookieHeader, "/api/admin/delivery-v2/scheduled/run", {});
    expect(run.status).toBe(200);
    const summary = (await run.json()) as { ok: boolean; summary: { registeredRules: number } };
    /* ديليفري v2 — الجزء 3ب + 3ج: قاعدتا §3.2 سطرا 1-2 + ثماني قواعد 3ج. */
    expect(summary.summary.registeredRules).toBe(
      11,
    ); /* الجزء 3د (نفس-الـPR 06/12/2026): +1 — قاعدة تذكير التقييم بعد 24 ساعة داخل نافذة 48 (remind_rating)؛ 10→11 */

    const plain = await signInAs(worker, { sub: "dv2-sched-user", email: "dv2-sched-user@example.test" });
    const refused = await apiPost(worker, plain.cookieHeader, "/api/admin/delivery-v2/scheduled/run", {});
    expect(refused.status).toBe(403);
  });
});

describe("2أ — the closed notification type set", () => {
  it("carries the full §12 catalog set with no duplicates", () => {
    const list = [...DELIVERY_V2_NOTIFICATION_TYPES];
    expect(new Set(list).size).toBe(list.length);
    expect(list).toContain("dv2_test");
    expect(list.filter(t => t.startsWith("dv2_o_")).length).toBeGreaterThanOrEqual(23);
    expect(list.filter(t => t.startsWith("dv2_d_")).length).toBeGreaterThanOrEqual(29);
    expect(list.filter(t => t.startsWith("dv2_a_")).length).toBeGreaterThanOrEqual(9);
  });
});
