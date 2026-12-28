/**
 * Delivery v2 driver acceptance (delivery plan part 3أ — خطة التنفيذ
 * §المرحلة 3/الجزء 3أ): real workerd over the real PostgreSQL target,
 * exercising the driver submission and admin review cycle end to end.
 *
 * Covered (each with its spec source):
 *  - the flag posture: every 3أ route fails closed while delivery_v2 is off.
 *  - D-02 the 8 steps: each step saves server-side (decision 11), the driver
 *    number is allocated at step 1 (D-02 «يُعطى عند حفظ الخطوة 1»), the
 *    submission requires the two consents, and the materialized profile is
 *    what the admin reviews.
 *  - A-03: accept requires every document accepted WITH an expiry; reject
 *    requires a reason + fix steps; the duplicate detection shows up for the
 *    second driver sharing the national ID (never auto-rejected).
 *  - resubmission: the changed fields are computed and surfaced (A-03 «ما
 *    تغيّر») and the queue shows «معاد تقديمها».
 *  - notifications: admins get the submission, the driver gets the decision,
 *    suspension/reactivation/warn all notify + write the permanent log.
 *  - D-13/D-14/D-15/D-16 self-service and A-05/A-06/A-07/A-14.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { pngBytes } from "./mediaBytes.ts";

const DAY = 24 * 60 * 60 * 1000;

let worker: WorkerInstance;
let driverCookie: string;
let adminCookie: string;
let secondDriverCookie: string;
let adminIdentityId: string;

async function uploadMedia(cookie: string, purpose: "driver_photo" | "driver_evidence"): Promise<string> {
  const response = await worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes([1, 2, 3, 4]),
  });
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

async function enableDeliveryV2(): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
}

async function driverIdentityId(cookie: string): Promise<string> {
  const session = await apiGet(worker, cookie, "/api/auth/session");
  const body = (await session.json()) as { identity?: { id?: string } };
  if (body.identity?.id !== undefined) return String(body.identity.id);
  throw new Error("no identity in session");
}

interface StepRef {
  photo: string;
  evidence: { identity: string; license: string; vehicle_ownership: string };
}

async function saveSteps(
  cookie: string,
  refs: StepRef,
  overrides: Record<string, unknown> = {},
): Promise<{ driverNo: number }> {
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      displayName: "أحمد الخطيب",
      phone: "962790123456",
      nationalIdNo: "9876543210",
      photoMediaId: refs.photo,
      ...overrides,
    },
    2: { vehicleType: "sedan", plateNo: "12-34567" },
    3: { evidence: refs.evidence },
    4: { homeGovernorate: "عمان", homeArea: "ماركا", servingGovernorates: ["عمان", "الزرقاء"] },
    5: {
      prices: [
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3500" },
        { fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
      ],
    },
    6: {
      routes: [
        { fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat", "tue"], pickupTime: "08:30" },
      ],
    },
    7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
  };
  let driverNo = 0;
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    const response = await apiPost(worker, cookie, "/api/delivery-v2/driver/step", {
      step,
      data: steps[step],
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { driverNo: number; reached: number };
    driverNo = body.driverNo;
  }
  return { driverNo };
}

async function submitApplication(cookie: string): Promise<void> {
  const response = await apiPost(worker, cookie, "/api/delivery-v2/driver/submit", {
    consentMicro: true,
    consentPersonal: true,
  });
  expect(response.status).toBe(201);
}

async function notificationsOf(
  cookie: string,
): Promise<{ type: string; payload: Record<string, unknown> | null }[]> {
  const response = await apiGet(worker, cookie, "/api/notifications");
  const body = (await response.json()) as {
    notifications: { type: string; payload: Record<string, unknown> | null }[];
  };
  return body.notifications;
}

beforeAll(async () => {
  worker = await startWorker();
  const driver = await signInAs(worker, { sub: "dv2-driver", email: "dv2-driver@example.test" });
  driverCookie = driver.cookieHeader;
  const admin = await signInAs(worker, { sub: "dv2-admin", email: "dv2-admin@example.test" });
  adminCookie = admin.cookieHeader;
  const second = await signInAs(worker, { sub: "dv2-driver2", email: "dv2-driver2@example.test" });
  secondDriverCookie = second.cookieHeader;
  const db = await rawDb(worker);
  const identity = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("dv2-admin@example.test")
    .first<{ id: string }>();
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) VALUES (?, 'admin', 'active', 'test', 1)",
    )
    .bind(identity!.id)
    .run();
  adminIdentityId = identity!.id;
  await enableDeliveryV2();
});

afterAll(async () => {
  await worker.close();
});

describe("3أ — the flag posture", () => {
  it("fails every 3أ route closed while delivery_v2 is off, and refuses guests", async () => {
    const db = await rawDb(worker);
    await putSetting(db, "delivery_v2", false, "test", 1);
    const gated = await apiGet(worker, driverCookie, "/api/delivery-v2/driver");
    expect(gated.status).toBe(503);
    /* أ.9 (لوحة الإدارة — D-008): الإدارة لا تمر على مفتاح ميزات المستخدمين
     * — مفتاح مغلق والمدير خارج القائمة، ومسار الإدارة يعمل (200 لا 503). */
    const adminGated = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/queue");
    expect(adminGated.status).toBe(200);
    const guest = await worker.fetch("/api/delivery-v2/driver");
    expect(guest.status).toBe(401);
    await enableDeliveryV2();
  });

  it("refuses non-admin identities on the admin routes", async () => {
    const denied = await apiGet(worker, driverCookie, "/api/admin/delivery-v2/queue");
    expect(denied.status).toBe(403);
  });
});

describe("3أ — D-02 submission cycle (step save, number at step 1, submit)", () => {
  it("saves the 7 steps, allocates the driver number at step 1, and validates fields", async () => {
    const photo = await uploadMedia(driverCookie, "driver_photo");
    const evidence = {
      identity: await uploadMedia(driverCookie, "driver_evidence"),
      license: await uploadMedia(driverCookie, "driver_evidence"),
      vehicle_ownership: await uploadMedia(driverCookie, "driver_evidence"),
    };
    const { driverNo } = await saveSteps(driverCookie, { photo, evidence });
    expect(driverNo).toBeGreaterThanOrEqual(1000);

    const noConsents = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/submit", {
      consentMicro: true,
      consentPersonal: false,
    });
    expect(noConsents.status).toBe(400);

    const badName = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/step", {
      step: 1,
      data: {
        displayName: "name-in-english",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: "x",
      },
    });
    expect(badName.status).toBe(400);
    expect(((await badName.json()) as { error: { details: { rule: string } } }).error.details.rule).toBe(
      "name_arabic_two_words",
    );
  });

  it("submits for review and notifies the administration", async () => {
    await submitApplication(driverCookie);

    const state = await apiGet(worker, driverCookie, "/api/delivery-v2/driver");
    const body = (await state.json()) as {
      state: { application: { status: string; driverNo: number; submittedAt: number | null } };
    };
    expect(body.state.application.status).toBe("submitted");
    expect(body.state.application.submittedAt).not.toBeNull();

    const adminNotifications = await notificationsOf(adminCookie);
    expect(adminNotifications.some(item => item.type === "dv2_a_driver_application")).toBe(true);

    const queue = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/queue");
    const queueBody = (await queue.json()) as { queue: { applicationsNew: number } };
    expect(queueBody.queue.applicationsNew).toBe(1);
  });
});

describe("3أ — A-03 review: accept with document decisions", () => {
  it("requires every document accepted with an expiry, then approves the driver", async () => {
    const list = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/applications?filter=new");
    const listBody = (await list.json()) as { applications: { driverProfileId: string; driverNo: number }[] };
    expect(listBody.applications).toHaveLength(1);
    const driverProfileId = listBody.applications[0].driverProfileId;

    const detail = await apiGet(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${driverProfileId}`,
    );
    const detailBody = (await detail.json()) as {
      application: { evidence: { id: string }[]; displayName: string; nationalIdNo: string };
    };
    expect(detailBody.application.evidence).toHaveLength(3);

    const incomplete = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${driverProfileId}/accept`,
      {
        evidence: detailBody.application.evidence.map(doc => ({
          evidenceId: doc.id,
          accepted: true,
          expiresAt: null,
        })),
      },
    );
    expect(incomplete.status).toBe(400);

    const accept = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${driverProfileId}/accept`,
      {
        evidence: detailBody.application.evidence.map(doc => ({
          evidenceId: doc.id,
          accepted: true,
          expiresAt: Date.now() + 400 * DAY,
        })),
      },
    );
    expect(accept.status).toBe(200);

    const driverNotifications = await notificationsOf(driverCookie);
    expect(driverNotifications.some(item => item.type === "dv2_d_application_accepted")).toBe(true);

    const state = await apiGet(worker, driverCookie, "/api/delivery-v2/driver");
    const body = (await state.json()) as {
      state: { application: { status: string }; profile: { acceptingNew: boolean; vehicleType: string } };
    };
    expect(body.state.application.status).toBe("approved");
    expect(body.state.profile.acceptingNew).toBe(true);
    expect(body.state.profile.vehicleType).toBe("sedan");
  });
});

describe("3أ — rejection, fix steps, and resubmission with changed fields", () => {
  it("rejects with reason + fix steps, then the resubmission surfaces what changed", async () => {
    const photo = await uploadMedia(secondDriverCookie, "driver_photo");
    const evidence = {
      identity: await uploadMedia(secondDriverCookie, "driver_evidence"),
      license: await uploadMedia(secondDriverCookie, "driver_evidence"),
      vehicle_ownership: await uploadMedia(secondDriverCookie, "driver_evidence"),
    };
    await saveSteps(secondDriverCookie, { photo, evidence }, { displayName: "بكر السالم" });
    await submitApplication(secondDriverCookie);

    const list = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/applications?filter=new");
    const listBody = (await list.json()) as { applications: { driverProfileId: string }[] };
    const target = listBody.applications.find(application => application.driverProfileId !== "unknown");
    expect(target).toBeDefined();
    const reject = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${target!.driverProfileId}/reject`,
      {
        reason: "الصورة غير واضحة، والوثائق قديمة.",
        fixSteps: [1, 3],
      },
    );
    expect(reject.status).toBe(200);

    const driverNotifications = await notificationsOf(secondDriverCookie);
    expect(driverNotifications.some(item => item.type === "dv2_d_application_rejected")).toBe(true);

    const state = await apiGet(worker, secondDriverCookie, "/api/delivery-v2/driver");
    const body = (await state.json()) as {
      state: { application: { status: string; rejectedReason: string | null; fixSteps: number[] } };
    };
    expect(body.state.application.status).toBe("rejected");
    expect(body.state.application.rejectedReason).toContain("الصورة");
    expect(body.state.application.fixSteps).toEqual([1, 3]);

    // Resubmission with a changed name → «ما تغيّر» + «معاد تقديمها».
    const edited = await apiPost(worker, secondDriverCookie, "/api/delivery-v2/driver/step", {
      step: 1,
      data: {
        displayName: "بكر عبد السالم",
        phone: "962790123456",
        nationalIdNo: "9876543210",
        photoMediaId: photo,
      },
    });
    expect(edited.status).toBe(201);
    await submitApplication(secondDriverCookie);

    const resubmittedList = await apiGet(
      worker,
      adminCookie,
      "/api/admin/delivery-v2/applications?filter=resubmitted",
    );
    const resubmittedBody = (await resubmittedList.json()) as { applications: { driverProfileId: string }[] };
    expect(resubmittedBody.applications).toHaveLength(1);

    const detail = await apiGet(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/applications/${target!.driverProfileId}`,
    );
    const detailBody = (await detail.json()) as {
      application: { changedFields: string[]; previousRejectReason: string | null; duplicates: unknown[] };
    };
    expect(detailBody.application.changedFields).toContain("about");
    expect(detailBody.application.previousRejectReason).toContain("الصورة");
    // Same national ID + phone as the approved driver → duplicates surface,
    // never auto-rejected (D-02.1: «كشف التكرار عند التقديم، ويظهر للإدارة»).
    expect(detailBody.application.duplicates.length).toBeGreaterThanOrEqual(1);
  });
});

describe("3أ — D-13/D-14/D-15/D-16 self-service", () => {
  it("toggles accepting, saves the home price requirement, the route with prices, the week pause, area, full day", async () => {
    const stop = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/accepting", {
      accepting: false,
    });
    expect(stop.status).toBe(200);

    const noHomePrice = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/prices", {
      prices: [{ fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" }],
    });
    expect(noHomePrice.status).toBe(400);
    expect(((await noHomePrice.json()) as { error: { details: { rule: string } } }).error.details.rule).toBe(
      "home_price_required",
    );

    const prices = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/prices", {
      prices: [
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "4000" },
        { fromGovernorate: "عمان", toGovernorate: "إربد", priceMinor: "12000" },
      ],
    });
    expect(prices.status).toBe(200);

    const route = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/routes", {
      fromGovernorate: "عمان",
      toGovernorates: ["إربد"],
      days: ["mon"],
      pickupTime: "07:00",
      prices: [{ fromGovernorate: "عمان", toGovernorate: "إربد", priceMinor: "12000" }],
    });
    expect(route.status).toBe(201);
    const routeBody = (await route.json()) as { routeId: string };

    const week = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/routes/week", {
      routeId: routeBody.routeId,
      paused: true,
    });
    expect(week.status).toBe(200);

    const area = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/area", {
      homeGovernorate: "عمان",
      homeArea: "التجمع الشمالي",
      servingGovernorates: ["عمان", "الزرقاء", "إربد"],
    });
    expect(area.status).toBe(200);

    const fullDay = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/full-day", {
      fullDayEnabled: true,
      fullDayPriceMinor: "30000",
    });
    expect(fullDay.status).toBe(200);

    const state = await apiGet(worker, driverCookie, "/api/delivery-v2/driver");
    const body = (await state.json()) as {
      state: {
        profile: { homeArea: string; fullDayPriceMinor: string | null; acceptingNew: boolean };
        routes: { id: string; pausedWeek: boolean }[];
        prices: { fromGovernorate: string; toGovernorate: string; priceMinor: string }[];
      };
    };
    expect(body.state.profile.homeArea).toBe("التجمع الشمالي");
    expect(body.state.profile.fullDayPriceMinor).toBe("30000");
    expect(body.state.profile.acceptingNew).toBe(false);
    expect(body.state.routes.find(route => route.id === routeBody.routeId)?.pausedWeek).toBe(true);
    expect(
      body.state.prices.some(price => price.fromGovernorate === "إربد" && price.toGovernorate === "إربد"),
    ).toBe(false);
  });

  it("submits the D-16 profile edit, and accepting it applies the new values", async () => {
    const edit = await apiPost(worker, driverCookie, "/api/delivery-v2/driver/edit", {
      fields: { displayName: "أحمد عبد الخطيب" },
    });
    expect(edit.status).toBe(201);
    const editBody = (await edit.json()) as { changeId: string };

    const adminNotifications = await notificationsOf(adminCookie);
    expect(adminNotifications.some(item => item.type === "dv2_a_driver_profile_edit")).toBe(true);

    const change = await apiGet(worker, adminCookie, `/api/admin/delivery-v2/changes/${editBody.changeId}`);
    const changeBody = (await change.json()) as {
      change: { fields: Record<string, { before: unknown; after: unknown }> };
    };
    expect(changeBody.change.fields.displayName.after).toBe("أحمد عبد الخطيب");

    const accept = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/changes/${editBody.changeId}/accept`,
      {
        evidence: [],
      },
    );
    expect(accept.status).toBe(200);

    const state = await apiGet(worker, driverCookie, "/api/delivery-v2/driver");
    const body = (await state.json()) as { state: { profile: { displayName: string | null } } };
    expect(body.state.profile.displayName).toBe("أحمد عبد الخطيب");
    const driverNotifications = await notificationsOf(driverCookie);
    expect(driverNotifications.some(item => item.type === "dv2_d_profile_edit_accepted")).toBe(true);
  });
});

describe("3أ — A-05/A-06/A-07/A-16 admin surfaces", () => {
  it("lists drivers by status, shows the permanent log, suspends and reactivates with reasons, and warns", async () => {
    await apiPost(worker, driverCookie, "/api/delivery-v2/driver/accepting", { accepting: true });
    const approved = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/drivers?filter=approved");
    const approvedBody = (await approved.json()) as {
      drivers: { displayName: string | null; driverNo: number }[];
    };
    expect(approvedBody.drivers.length).toBeGreaterThanOrEqual(1);

    const first = approvedBody.drivers[0];
    const log = await apiGet(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${await findDriverProfileId("dv2-driver@example.test")}`,
    );
    const logBody = (await log.json()) as {
      driver: {
        driverNo: number;
        displayName: string;
        phone: string;
        events: { eventType: string }[];
        metrics: { completed: number };
      };
    };
    expect(logBody.driver.driverNo).toBe(first.driverNo);
    expect(logBody.driver.events.map(event => event.eventType)).toContain("application_accepted");

    const suspend = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${await findDriverProfileId("dv2-driver@example.test")}/suspend`,
      { reason: "بلاغات متكررة عن التأخير." },
    );
    expect(suspend.status).toBe(200);
    const driverNotifications = await notificationsOf(driverCookie);
    expect(driverNotifications.some(item => item.type === "dv2_d_suspended")).toBe(true);

    const suspended = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/drivers?filter=suspended");
    const suspendedBody = (await suspended.json()) as { drivers: { driverNo: number | null }[] };
    expect(suspendedBody.drivers.length).toBeGreaterThanOrEqual(1);

    const reactivate = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${await findDriverProfileId("dv2-driver@example.test")}/reactivate`,
      { reason: "حُلّت البلاغات هاتفيًا." },
    );
    expect(reactivate.status).toBe(200);

    const warn = await apiPost(
      worker,
      adminCookie,
      `/api/admin/delivery-v2/drivers/${await findDriverProfileId("dv2-driver@example.test")}/warn`,
      { text: "يرجى تحديث الوثائق قرب انتهائها." },
    );
    expect(warn.status).toBe(200);
    const afterWarn = await notificationsOf(driverCookie);
    expect(afterWarn.some(item => item.type === "dv2_d_admin_alert")).toBe(true);
  });

  it("finds drivers and projects by the A-14 search structure", async () => {
    const results = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/search?q=الخطيب");
    const body = (await results.json()) as {
      results: { drivers: { displayName: string | null }[]; bookings: unknown[]; projects: unknown[] };
    };
    expect(body.results.drivers.length).toBeGreaterThanOrEqual(1);
    const byNumber = await apiGet(worker, adminCookie, "/api/admin/delivery-v2/search?q=1000");
    const byNumberBody = (await byNumber.json()) as {
      results: { drivers: { driverNo: number | null }[]; bookings: { bookingNo: number }[] };
    };
    expect(byNumberBody.results.drivers.length + byNumberBody.results.bookings.length).toBeGreaterThanOrEqual(
      1,
    );
  });
});

async function findDriverProfileId(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(
      "SELECT p.id FROM driver_profile p JOIN network_identity i ON i.id = p.identity_id WHERE i.email = ? ORDER BY p.created_at DESC LIMIT 1",
    )
    .bind(email)
    .first<{ id: string }>();
  if (row === null) throw new Error(`driver for ${email} missing`);
  return row.id;
}
