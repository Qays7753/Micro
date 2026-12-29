/**
 * Shared Delivery v2 test helpers (part 4ب — إزالة القديم): build a fully
 * approved driver through the REAL v2 application + admin review flow, and a
 * confirmed booking through the v2 send + driver-approve flow.
 *
 * This file replaces the removed v1 `delivery.helpers.ts` (v1 request/quote
 * flow — dropped tables and routes in 4ب) with the same exported names so the
 * cross-feature suites (roles, panel, ask, lifecycle, reminders, security,
 * workspace) keep one shared seam. Tests-only, `*.test.ts` consumers only.
 */
import { expect } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, type WorkerInstance } from "./harness.ts";
import { putSetting } from "../db/db.ts";
import { pngBytes } from "./mediaBytes.ts";

export interface WorkerRefs {
  worker: WorkerInstance;
  adminCookie: string;
}

const DAY = 24 * 60 * 60 * 1000;

/** The v2 flag is fail-closed — every shared flow needs it on (idempotent). */
export async function enableDeliveryV2(worker: WorkerInstance): Promise<void> {
  const db = await rawDb(worker);
  await putSetting(db, "delivery_v2", true, "test", 1);
}

async function uploadMedia(worker: WorkerInstance, cookie: string, purpose: string): Promise<string> {
  const response = await worker.fetch(`/api/media?purpose=${purpose}`, {
    method: "POST",
    headers: { "content-type": "image/png", origin: worker.origin, "x-micro-api": "1", cookie },
    body: pngBytes([1, 2, 3, 4]),
  });
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

/** Build an approved driver through the real v2 flow (steps → submit → A-03 accept
 * with every document accepted and a future expiry — OD22's person+vehicle+evidence
 * equivalence, v2 edition). */
export async function createApprovedDriver(
  refs: WorkerRefs,
  email: string,
  sub: string,
): Promise<{ cookie: string; driverProfileId: string }> {
  await enableDeliveryV2(refs.worker);
  const worker = refs.worker;
  const session = await signInAs(worker, { sub, email });
  const cookie = session.cookieHeader;
  const photo = await uploadMedia(worker, cookie, "driver_photo");
  const identityMedia = await uploadMedia(worker, cookie, "driver_evidence");
  const licenseMedia = await uploadMedia(worker, cookie, "driver_evidence");
  const ownershipMedia = await uploadMedia(worker, cookie, "driver_evidence");
  const steps: Record<number, Record<string, unknown>> = {
    1: {
      /* D-02.1: الاسم كلمة عربية على الأقل في كلمتين («سائق ${email}» كان يفشل
       * قاعدة name_arabic_two_words لأن البريد لاتيني) — اسم عربي ثابت الكلمتين. */
      displayName: "سائق التوصيل",
      phone: "962790000010",
      nationalIdNo: Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, "0"),
      photoMediaId: photo,
    },
    2: {
      vehicleType: "sedan",
      /* D-02.2 (قرار 17): صيغة اللوحة الأردنية «12-34567» — الرقم العشوائي
       * يُولّد بالصيغة نفسها (كان بلا شرطة في دفعة الإنقاذ فرفضت الخطوة 2). */
      plateNo: `${Math.floor(Math.random() * 900) + 100}-${Math.floor(Math.random() * 900000) + 100000}`,
    },
    3: {
      evidence: { identity: identityMedia, license: licenseMedia, vehicle_ownership: ownershipMedia },
    },
    4: { homeGovernorate: "عمان", homeArea: "ماركا", servingGovernorates: ["عمان", "الزرقاء"] },
    5: {
      prices: [
        { fromGovernorate: "عمان", toGovernorate: "عمان", priceMinor: "3000" },
        { fromGovernorate: "عمان", toGovernorate: "الزرقاء", priceMinor: "8000" },
      ],
    },
    6: {
      routes: [{ fromGovernorate: "عمان", toGovernorates: ["الزرقاء"], days: ["sat"], pickupTime: "09:00" }],
    },
    7: { fullDayEnabled: true, fullDayPriceMinor: "25000" },
  };
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    const response = await apiPost(worker, cookie, "/api/delivery-v2/driver/step", {
      step,
      data: steps[step],
    });
    if (response.status !== 201) {
      const body = await response.clone().text();
      throw new Error(`driver step ${step} failed: ${response.status} ${body.slice(0, 300)}`);
    }
  }
  const submit = await apiPost(worker, cookie, "/api/delivery-v2/driver/submit", {
    consentMicro: true,
    consentPersonal: true,
  });
  expect(submit.status).toBe(201);
  /* A-03: the administration accepts with every document accepted and a future expiry. */
  const db = await rawDb(worker);
  const sessionRow = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  const profileRow = await db
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ?")
    .bind(sessionRow!.id)
    .first<{ id: string }>();
  const driverProfileId = String(profileRow!.id);
  const detail = await apiGet(
    worker,
    refs.adminCookie,
    `/api/admin/delivery-v2/applications/${driverProfileId}`,
  );
  const detailBody = (await detail.json()) as { application: { evidence: { id: string }[] } };
  const accept = await apiPost(
    worker,
    refs.adminCookie,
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
  return { cookie, driverProfileId };
}

/** The owner's booking prerequisites (project + profile + consent) — created
 * once per worker+owner pair and cached; v2 caps two projects per owner, so
 * callers sharing an owner also share the project. */
const ownerPrerequisites = new Map<string, string>();

async function ensureOwnerProject(
  worker: WorkerInstance,
  ownerCookie: string,
  ownerEmail: string,
): Promise<string> {
  const cacheKey = `${ownerEmail}`;
  const cached = ownerPrerequisites.get(cacheKey);
  if (cached !== undefined) return cached;
  await enableDeliveryV2(worker);
  const projects = await apiGet(worker, ownerCookie, "/api/delivery-v2/projects");
  const projectsBody = (await projects.json()) as { projects: { id: string }[] };
  let projectId: string;
  if (projectsBody.projects.length > 0) {
    projectId = projectsBody.projects[0].id;
  } else {
    const create = await apiPost(worker, ownerCookie, "/api/delivery-v2/projects", {
      name: "مشروع الاختبار",
    });
    expect(create.status).toBe(201);
    projectId = ((await create.json()) as { project: { id: string } }).project.id;
  }
  const save = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/profile", {
    projectId,
    ownerDisplayName: "صاحب الاختبار",
    ownerPhone: "962790000001",
    location: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
  });
  expect(save.status).toBe(200);
  const consent = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/consent", {
    projectId,
    consentText: "نص الموافقة 13.1 للاختبار المشترك",
  });
  expect(consent.status).toBe(200);
  ownerPrerequisites.set(cacheKey, projectId);
  return projectId;
}

/** Create + send + driver-approve a booking (the v2 confirmed booking — the
 * old v1 prepriced accept equivalent). The old `ownerWorkspaceId` fifth
 * parameter is accepted and ignored (v2 books by project, not workspace).
 * 4ب (08/12/2026): the old `collectionMinor` option now seeds the v2 COD
 * declaration on the draft (the v1 collection column equivalent). */
export async function setupExecutionPair(
  worker: WorkerInstance,
  ownerCookie: string,
  driverCookie: string,
  driverProfileId: string,
  _ownerWorkspaceId?: string,
  _options: { collectionMinor?: string } = {},
): Promise<string> {
  await enableDeliveryV2(worker);
  const session = await apiGet(worker, ownerCookie, "/api/auth/session");
  const sessionBody = (await session.json()) as { identity?: { email?: string } };
  const ownerEmail = sessionBody.identity?.email ?? "shared-owner";
  const projectId = await ensureOwnerProject(worker, ownerCookie, ownerEmail);
  const now = Date.now();
  const draftId = `dft-hlp-${driverProfileId}-${now}-${Math.random().toString(16).slice(2, 8)}`;
  const send = await apiPost(worker, ownerCookie, "/api/delivery-v2/booking/send", {
    projectId,
    driverProfileId,
    draftId,
    draft: {
      needType: "deliver_to_customer",
      from: { governorate: "عمان", area: "ماركا", description: "قرب الجسر" },
      to: { governorate: "الزرقاء", area: "وسط البلد", description: "عمارة 5" },
      contactPerson: { name: "سامر", phone: "962790123456" },
      readyFrom: now + 2 * DAY,
      arrivalStart: now + 2 * DAY,
      arrivalEnd: now + 2 * DAY + 5 * 60 * 60 * 1000,
      load: { loadClass: "small", weightBand: "under_10kg", pieceCount: 2, description: null },
      cod:
        _options.collectionMinor === undefined
          ? null
          : { amountMinor: _options.collectionMinor, fareMode: "owner_pays" },
      notes: null,
    },
  });
  expect(send.status).toBe(201);
  const bookingId = ((await send.json()) as { bookingId: string }).bookingId;
  /* Approving at the route price (8000 — the fixed line price) confirms the
   * booking immediately; the arrival window is already future. */
  const approve = await apiPost(
    worker,
    driverCookie,
    `/api/delivery-v2/driver/requests/${bookingId}/approve`,
    {
      priceMinor: "8000",
      pickupAt: now + 2 * DAY,
    },
  );
  expect(approve.status).toBe(200);
  return bookingId;
}
