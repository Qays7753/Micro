/**
 * لوحة الإدارة — الخطوة 5 (أ.6 وأ.7 وأ.12 البنود 5 و6):
 *
 *  - نقطة البحث GET /api/admin/search: المدير وحده (401/403)، وتفسير كل
 *    نوع مدخل كما في جدول أ.6 حرفياً (إيميل، وهاتف بثلاث صيغ يوحّدها
 *    البحث ثنائي الصيغة 07…/962…، وأرقام = رقم حجز ورقم إعلان معاً و10
 *    أرقام تبدأ بـ07 هاتف، وB-20931 رقم حجز v3، وlst_ معرّف الإعلان، وإلا
 *    اسم)، والحد 5 لكل قسم، والمطابقة التامة أولاً، وحالات لا نتائج
 *    والمدخل القصير.
 *  - نقطة الشخص GET /api/admin/people/:id: البيانات والصفات وروابطها
 *    وإعلاناته — وحساب الإدارة الاسم و«مدير» فقط.
 *  - عرض الحجز GET /api/admin/booking-view/:ref: الشاشة نفسها بلا شريط
 *    قرار للحجز الذي ليس لدى الإدارة، والحالة الإدارية المفتوحة تعود
 *    مع الصف (أ.11 البند 5).
 *  - «أوقف الإعلان»/«أعد الإعلان» في نقطة مراجعة السوق القائمة: بلا
 *    سبب 400، وبسبب ADMIN_REASON_MIN (3) مقبول — والإعادة CAS على ما
 *    نُشر قبل إيقافه فلا يقفز إعلان غير منشور فوق بوابة النشر.
 *  - فلتر الشخص الواحد في السجل (person): يجمع موضوعات الشخص كلها
 *    (هويته وسائقه ومورده وإعلاناته) ويستثني قرارات غيره.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiGet,
  apiPost,
  createWorkspace,
  rawDb,
  signInAs,
  startWorker,
  type WorkerInstance,
} from "./harness.ts";
import { createApprovedDriver, setupExecutionPair, type WorkerRefs } from "./delivery.v2.helpers.ts";

let worker: WorkerInstance;
let adminCookie: string;
let refs: WorkerRefs;

beforeEach(async () => {
  worker = await startWorker();
  const admin = await signInAs(worker, { sub: "search-admin", email: "search-admin@example.test" });
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = ?",
    )
    .bind("search-admin@example.test")
    .run();
  adminCookie = admin.cookieHeader;
  refs = { worker, adminCookie };
});

afterEach(async () => {
  await worker.close();
});

async function identityIdOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (!row) throw new Error(`identity ${email} missing`);
  return row.id;
}

interface SearchBody {
  parsed: { kind: string };
  people: { identityId: string; displayName: string; email: string; line: string | null; exact: boolean }[];
  bookings: { bookingNo: number; bookingId: string; openCaseId: string | null }[];
  listings: { listingId: string; title: string; status: string }[];
}

async function searchFor(q: string, cookie = adminCookie): Promise<Response> {
  return apiGet(worker, cookie, `/api/admin/search?q=${encodeURIComponent(q)}`);
}

/** مورد كامل بإعلان منشور — الموجة 8 الخطوة 2:
 * بذر مباشر على mk_* (نمط مواجهات الموجة 7). */
async function seedPublishedVendor(): Promise<{
  cookie: string;
  identityId: string;
  listingId: string;
  workspaceId: string;
}> {
  const vendor = await signInAs(worker, { sub: "search-vendor", email: "search-vendor@example.test" });
  const cookie = vendor.cookieHeader;
  const workspaceId = await createWorkspace(worker, cookie, "مشروع مورد البحث");
  const db = await rawDb(worker);
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  /* سوق-74 (إصلاح CI 29/12): الإيقاف الإداري يجسر الثقة فقارئ الحدّين
   * يطلبهما — والعدّاء يجرد الجداول فتُعاد بذرة المفتاحين (نمط wave7.admin). */
  await db
    .prepare(
      "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
        "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
    )
    .run();
  const identityId = (await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind("search-vendor@example.test")
    .first<{ id: string }>())!.id;
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
        "VALUES ('vnd_search', ?, 'مورد البحث', 'manufacturer', 't1', 'none', 'new', 1, 1)",
    )
    .bind(identityId)
    .run();
  const listingId = "lst_search_pub";
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) " +
        "VALUES ('lst_search_pub', 'vnd_search', 'إعلان البحث المنشور', 'إعلان البحث المنشور', 1, 'published', 'fixed', '1.500', 'حبة', '0790555099', 'same', ?, ?, ?, ?)",
    )
    .bind(Date.now(), Date.now(), Date.now(), Date.now())
    .run();
  /* أمر ما قبل الإطلاق 1.3 (§14.3): فك الإيقاف يحوّل الإعلان ذا الرقم غير
   * المتحقق إلى مراجعة (pending) لا نشرًا — للإبقاء على نية هذا الاختبار
   * (بوابة CAS على الإعادة) يُسجَّل رقم الإعلان متحققًا (قرار مدير سابق). */
  await db
    .prepare(
      "INSERT INTO mk_vendor_phone (vendor_id, phone, verified_at, verified_by, created_at) " +
        "VALUES ('vnd_search', '0790555099', 1, 'test-admin', 1) ON CONFLICT (vendor_id, phone) DO NOTHING",
    )
    .run();
  return { cookie, identityId, listingId, workspaceId };
}

describe("نقطة البحث الخادمية — المدير وحده وتفسير المدخل وحدوده", () => {
  it("الضيف 401 وغير المدير 403 على النقاط الأربع، والمدير يقرأ", { timeout: 30_000 }, async () => {
    const guestSearch = await apiGet(worker, null, "/api/admin/search?q=anything");
    expect(guestSearch.status).toBe(401);
    const stranger = await signInAs(worker, {
      sub: "search-stranger",
      email: "search-stranger@example.test",
    });
    for (const path of [
      "/api/admin/search?q=anything",
      "/api/admin/people/none",
      "/api/admin/booking-view/1",
      "/api/admin/listing-view/lst_none",
    ]) {
      const refused = await apiGet(worker, stranger.cookieHeader, path);
      expect(refused.status).toBe(403);
      expect(
        ((await refused.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
      ).toBe("admin_only");
    }
    const adminSearch = await searchFor("anything");
    expect(adminSearch.status).toBe(200);
  });

  it(
    "تفسير المدخل: إيميل واسم وهاتف بثلاث صيغ موحدة — والهاتف بالصيغتين معاً",
    { timeout: 60_000 },
    async () => {
      const driver = await createApprovedDriver(refs, "search-driver@example.test", "search-driver");
      const emailSearch = await searchFor("search-driver@example.test");
      const emailBody = (await emailSearch.json()) as SearchBody;
      expect(emailSearch.status).toBe(200);
      expect(emailBody.parsed.kind).toBe("email");
      expect(emailBody.people.map(person => person.email)).toContain("search-driver@example.test");
      expect(emailBody.bookings).toHaveLength(0);
      expect(emailBody.listings).toHaveLength(0);
      /* الاسم: نص يبحث الأشخاص وحدهم — اسم الهوية هو
       * اسم Google الذي يوثق في network_identity. */
      const db = await rawDb(worker);
      await db
        .prepare(
          "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at) " +
            "VALUES ('idt-name-1', 'name-1', 'name-1@example.test', 0, 'شخص البحث بالاسم', 1000, 1000)",
        )
        .run();
      const nameSearch = await searchFor("البحث بالاسم");
      const nameBody = (await nameSearch.json()) as SearchBody;
      expect(nameSearch.status).toBe(200);
      expect(nameBody.parsed.kind).toBe("name");
      expect(nameBody.people.map(person => person.displayName)).toContain("شخص البحث بالاسم");
      expect(nameBody.bookings).toHaveLength(0);
      expect(nameBody.listings).toHaveLength(0);
      /* الهاتف بثلاث صيغ — والبحث بالصيغتين معاً فيطابق النسخة المخزنة
       * (962790000010 في نسخة عمل السائق). */
      for (const q of ["0790000010", "962790000010", "+962790000010"]) {
        const phoneSearch = await searchFor(q);
        const phoneBody = (await phoneSearch.json()) as SearchBody;
        expect(phoneBody.parsed.kind).toBe("phone");
        expect(phoneBody.people.map(person => person.email)).toContain("search-driver@example.test");
      }
      /* 10 أرقام تبدأ بـ07: هاتف لا رقم حجز. */
      const tenDigits = await searchFor("0790000010");
      expect(((await tenDigits.json()) as SearchBody).parsed.kind).toBe("phone");
    },
  );

  it(
    "تفسير المدخل: أرقام = رقم حجز ورقم إعلان معاً، وB-20931 رقم حجز، وlst_ إعلان",
    { timeout: 60_000 },
    async () => {
      const { listingId } = await seedPublishedVendor();
      const driver = await createApprovedDriver(refs, "search-driver2@example.test", "search-driver2");
      const owner = await signInAs(worker, { sub: "search-owner", email: "search-owner@example.test" });
      const ownerWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع مالك البحث");
      const bookingId = await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspace,
      );
      const db = await rawDb(worker);
      const booking = await db
        .prepare("SELECT booking_no FROM delivery_booking WHERE id = ?")
        .bind(bookingId)
        .first<{ booking_no: number }>();
      const bookingNo = Number(booking?.booking_no);
      /* أرقام فقط: رقم الحجز في قسمه — والإعلانات لا تحمل أرقاماً عدية
       * (معرّفها lst_…) فقسمها فارغ بالمدخل العددي. */
      const digitsSearch = await searchFor(String(bookingNo));
      const digitsBody = (await digitsSearch.json()) as SearchBody;
      expect(digitsBody.parsed.kind).toBe("number");
      expect(digitsBody.bookings.map(row => row.bookingNo)).toEqual([bookingNo]);
      expect(digitsBody.bookings[0]!.openCaseId).toBeNull();
      expect(digitsBody.listings).toHaveLength(0);
      /* B-20931: رقم حجز (صيغة v3). */
      const refSearch = await searchFor(`B-${bookingNo}`);
      const refBody = (await refSearch.json()) as SearchBody;
      expect(refBody.parsed.kind).toBe("booking_ref");
      expect(refBody.bookings.map(row => row.bookingNo)).toEqual([bookingNo]);
      /* lst_: معرّف الإعلان — القسم الثالث. */
      const listingSearch = await searchFor(listingId);
      const listingBody = (await listingSearch.json()) as SearchBody;
      expect(listingBody.parsed.kind).toBe("listing_id");
      expect(listingBody.listings.map(row => row.listingId)).toEqual([listingId]);
      expect(listingBody.people).toHaveLength(0);
      expect(listingBody.bookings).toHaveLength(0);
    },
  );

  it("الحد 5 لكل قسم، والمطابقة التامة أولاً", { timeout: 60_000 }, async () => {
    const { listingId, workspaceId } = await seedPublishedVendor();
    const db = await rawDb(worker);
    const vendorId = await identityIdOf("search-vendor@example.test");
    /* ستة أشخاص يحملون المدخل نفسه — واحد منهم مطابقة تامة
     * يتصدر (اسمه يساوي المدخل حرفياً والباقية تحمله جزءاً). */
    for (let index = 0; index < 6; index += 1) {
      const name = index === 0 ? "مطابق تام" : `مطابق تام رقم ${index}`;
      await db
        .prepare(
          "INSERT INTO network_identity (id, google_sub, email, email_verified, display_name, created_at, last_seen_at) " +
            "VALUES (?, ?, ?, 0, ?, ?, ?)",
        )
        .bind(`idt-lim-${index}`, `lim-${index}`, `lim-${index}@example.test`, name, 1000 + index, 1000)
        .run();
    }
    const peopleSearch = await searchFor("مطابق تام");
    const peopleBody = (await peopleSearch.json()) as SearchBody;
    expect(peopleBody.people).toHaveLength(5);
    expect(peopleBody.people[0]!.displayName).toBe("مطابق تام");
    expect(peopleBody.people[0]!.exact).toBe(true);
    /* ستة إعلانات ببادئة معرّف واحدة — خمسة تعود والتامة أولاً —
     * بذر مباشر على mk_listing (الموجة 8 الخطوة 2). */
    const prefix = listingId.slice(0, -4);
    for (let index = 0; index < 6; index += 1) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, created_at, updated_at) " +
            "VALUES (?, 'vnd_search', ?, ?, 1, 'draft', 'fixed', '1.000', 'حبة', 1000, 1000)",
        )
        .bind(`${prefix}${index.toString(16).padStart(4, "0")}`, `إعلان حد ${index}`, `إعلان حد ${index}`)
        .run();
    }
    const listingSearch = await searchFor(prefix);
    const listingBody = (await listingSearch.json()) as SearchBody;
    expect(listingBody.parsed.kind).toBe("listing_id");
    expect(listingBody.listings).toHaveLength(5);
    expect(listingBody.listings[0]!.listingId).toBe(listingId);
  });

  it("لا نتائج صادقة، والمدخل القصير لنص الاسم يُرفض", { timeout: 30_000 }, async () => {
    const empty = await searchFor("اسم لا وجود له إطلاقاً");
    const emptyBody = (await empty.json()) as SearchBody;
    expect(empty.status).toBe(200);
    expect(emptyBody.people).toHaveLength(0);
    expect(emptyBody.bookings).toHaveLength(0);
    expect(emptyBody.listings).toHaveLength(0);
    const short = await searchFor("قس");
    expect(short.status).toBe(400);
    expect(
      ((await short.json()) as { error?: { details?: { reason?: string } } }).error?.details?.reason,
    ).toBe("query_too_short");
  });
});

describe("عرض الحجز للقراءة ونقطة الشخص", () => {
  it(
    "ثغورة الخطوة 5 (أ.6 — Q129): إلغاء الحجز من عرضه — بلا سبب 400 وبسبب إلغاء وسطر في السجل",
    { timeout: 90_000 },
    async () => {
      const driver = await createApprovedDriver(refs, "search-cdriver@example.test", "search-cdriver");
      const owner = await signInAs(worker, { sub: "search-cowner", email: "search-cowner@example.test" });
      const ownerWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع إلغاء الحجز");
      const bookingId = await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspace,
      );
      const db = await rawDb(worker);
      const booking = await db
        .prepare("SELECT booking_no FROM delivery_booking WHERE id = ?")
        .bind(bookingId)
        .first<{ booking_no: number }>();
      const bookingNo = Number(booking?.booking_no);
      /* الحجز الجاري يُرى في العرض قبل الإلغاء
       * (إناء الزوج يمضي به إلى حالة جارية أخرى من الثلاث). */
      const before = (await (
        await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingNo}`)
      ).json()) as {
        booking: { status: string };
      };
      expect(["awaiting_driver", "awaiting_price_approval", "confirmed"]).toContain(before.booking.status);
      /* بلا سبب: رفض صادق (الحارس الخادمي من الخطوة 2 كما هو). */
      const refused = await apiPost(
        worker,
        adminCookie,
        `/api/admin/panel/delivery/requests/${bookingId}/admin-cancel`,
        {},
      );
      expect(refused.status).toBe(400);
      /* بسبب ADMIN_REASON_MIN (ثلاثة أحرف): إلغاء وسطر في السجل. */
      const cancelled = await apiPost(
        worker,
        adminCookie,
        `/api/admin/panel/delivery/requests/${bookingId}/admin-cancel`,
        { reason: "سبب" },
      );
      expect(cancelled.status).toBe(200);
      const after = (await (
        await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingNo}`)
      ).json()) as {
        booking: { status: string };
      };
      expect(after.booking.status).toBe("cancelled");
      const auditRow = await db
        .prepare(
          /* أمر ما قبل الإطلاق 3.5 (SYS-70/D-012): قراءة العرض بعد الإلغاء
           * تكتب سطر تدقيق قراءة (delivery_admin_recipient_read) أحدث من سطر
           * الإلغاء — فسطر الإلغاء نفسه يُفحص بفعله لا بكونه الأحدث. */
          "SELECT action, meta_json FROM network_audit_event WHERE object_type = 'delivery_booking' AND object_id = ? " +
            "AND action = 'admin_booking_cancelled' ORDER BY id DESC LIMIT 1",
        )
        .bind(bookingId)
        .first<{ action: string; meta_json: string | null }>();
      expect(auditRow?.action).toBe("admin_booking_cancelled");
      expect(auditRow?.meta_json?.includes("سبب")).toBe(true);
      /* وإلغاء حجز ملغى مسبقاً يُرفض صادقاً — لا إلغاء مزدوج. */
      const again = await apiPost(
        worker,
        adminCookie,
        `/api/admin/panel/delivery/requests/${bookingId}/admin-cancel`,
        { reason: "سبب ثانٍ" },
      );
      expect(again.status).toBe(404);
    },
  );

  it(
    "الحجز الذي ليس لدى الإدارة: الشاشة نفسها بلا شريط قرار — بلا حالة إدارية؛ ومع بلاغ تعود الحالة المفتوحة",
    { timeout: 90_000 },
    async () => {
      const driver = await createApprovedDriver(refs, "search-bdriver@example.test", "search-bdriver");
      const owner = await signInAs(worker, { sub: "search-bowner", email: "search-bowner@example.test" });
      const ownerWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع حجز العرض");
      const bookingId = await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspace,
      );
      const db = await rawDb(worker);
      const booking = await db
        .prepare("SELECT booking_no FROM delivery_booking WHERE id = ?")
        .bind(bookingId)
        .first<{ booking_no: number }>();
      const bookingNo = Number(booking?.booking_no);
      /* بلا شريط قرار: الحقود نفسها التي تجمعها A-09 بلا أي حالة إدارية. */
      const view = await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingNo}`);
      expect(view.status).toBe(200);
      const viewBody = (await view.json()) as {
        booking: { bookingNo: number; status: string; projectName: string; payloadJson: string | null };
        owner: { identityId: string };
        driver: { profileId: string; driverNo: number | null; name: string | null };
        openCase: { caseId: string; kind: string } | null;
      };
      expect(viewBody.booking.bookingNo).toBe(bookingNo);
      expect(viewBody.driver.profileId).toBe(driver.driverProfileId);
      expect(viewBody.driver.name).toBe("سائق التوصيل");
      expect(viewBody.openCase).toBeNull();
      /* وبالمعرّف نفسه يعمل (bkg_…) — روابط السجل تحمله. */
      const byId = await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingId}`);
      expect(byId.status).toBe(200);
      /* بلاغ الحجز يفتح حالة إدارية — فتعود مع صف البحث وعرض الحجز. */
      const projects = await apiGet(worker, owner.cookieHeader, "/api/delivery-v2/projects");
      const projectId = ((await projects.json()) as { projects: { id: string }[] }).projects[0]!.id;
      const filed = await apiPost(
        worker,
        owner.cookieHeader,
        `/api/delivery-v2/bookings/${bookingId}/report`,
        {
          projectId,
          reasonKey: "rude_behavior",
          note: "بلاغ لحجز عرض البحث",
        },
      );
      expect(filed.status).toBe(200);
      const casedSearch = (await (await searchFor(String(bookingNo))).json()) as SearchBody;
      expect(casedSearch.bookings[0]!.openCaseId).not.toBeNull();
      const casedView = (await (
        await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingNo}`)
      ).json()) as {
        openCase: { caseId: string; kind: string } | null;
      };
      expect(casedView.openCase?.kind).toBe("report");
    },
  );

  it(
    "أمر ما قبل التجربة ح1: المرجع غير الصحيح في عرض الحجز يعطي 404 قبل الاستعلام — لا 500 ولا NaN في القاعدة",
    { timeout: 90_000 },
    async () => {
      /* زوج حجز صحيح لإثبات المسار السليم بعد الحراسة. */
      const driver = await createApprovedDriver(refs, "search-h1driver@example.test", "search-h1driver");
      const owner = await signInAs(worker, { sub: "search-h1owner", email: "search-h1owner@example.test" });
      const ownerWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع مرجع الحجز");
      const bookingId = await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspace,
      );
      const db = await rawDb(worker);
      const booking = await db
        .prepare("SELECT booking_no FROM delivery_booking WHERE id = ?")
        .bind(bookingId)
        .first<{ booking_no: number }>();
      const bookingNo = Number(booking?.booking_no);
      /* المدخلات الخمسة غير الرقمية أو الخارجة عن مجال عمود booking_no:
       * 404 not_found قبل أي استعلام — لا 500 من NaN أو من كسر أو من فيض. */
      for (const bad of ["x-ref", "12abc", "-1", "1.5", "99999999999999999999"]) {
        const badView = await apiGet(worker, adminCookie, `/api/admin/booking-view/${bad}`);
        expect(badView.status, `المرجع «${bad}»`).toBe(404);
      }
      /* الرقم الصافي داخل المجال لكنه ليس حجزاً: 404 من القاعدة نفسها. */
      const unknownNo = await apiGet(worker, adminCookie, "/api/admin/booking-view/999999");
      expect(unknownNo.status).toBe(404);
      /* والحجز الصحيح برقمه وبمعرّفه يعطي 200. */
      const byNo = await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingNo}`);
      expect(byNo.status).toBe(200);
      const byId = await apiGet(worker, adminCookie, `/api/admin/booking-view/${bookingId}`);
      expect(byId.status).toBe(200);
    },
  );

  it(
    "نقطة الشخص: البيانات والصفات وروابطها وإعلاناته — وحساب الإدارة موجز",
    { timeout: 90_000 },
    async () => {
      /* السائق: «السائق 1042 · {الحالة}» وهاتفه من نسخة عمله. */
      const driver = await createApprovedDriver(refs, "search-pdriver@example.test", "search-pdriver");
      const driverId = await identityIdOf("search-pdriver@example.test");
      const driverPerson = (await (
        await apiGet(worker, adminCookie, `/api/admin/people/${driverId}`)
      ).json()) as {
        identity: { phone: string | null; suspended: boolean };
        driver: { profileId: string; driverNo: number | null; status: string } | null;
        supplier: { profileId: string; status: string } | null;
        projects: { id: string }[];
        listings: unknown[];
      };
      expect(driverPerson.driver?.profileId).toBe(driver.driverProfileId);
      expect(driverPerson.driver?.driverNo).not.toBeNull();
      expect(driverPerson.driver?.status).toBe("approved");
      expect(driverPerson.identity.phone).toBe("962790000010");
      expect(driverPerson.supplier).toBeNull();
      /* صاحب المشروع: مشروعه معه. */
      const owner = await signInAs(worker, { sub: "search-powner", email: "search-powner@example.test" });
      const ownerWorkspace = await createWorkspace(worker, owner.cookieHeader, "مشروع شخص البحث");
      await setupExecutionPair(
        worker,
        owner.cookieHeader,
        driver.cookie,
        driver.driverProfileId,
        ownerWorkspace,
      );
      const ownerId = await identityIdOf("search-powner@example.test");
      const ownerPerson = (await (
        await apiGet(worker, adminCookie, `/api/admin/people/${ownerId}`)
      ).json()) as {
        driver: null;
        projects: { id: string; name: string; deliverySuspended: boolean }[];
      };
      expect(ownerPerson.projects).toHaveLength(1);
      expect(ownerPerson.projects[0]!.name).toBe("مشروع الاختبار");
      expect(ownerPerson.projects[0]!.deliverySuspended).toBe(false);
      /* المورد: حالته في السوق وقائمة إعلاناته. */
      const { listingId } = await seedPublishedVendor();
      const vendorId = await identityIdOf("search-vendor@example.test");
      const vendorPerson = (await (
        await apiGet(worker, adminCookie, `/api/admin/people/${vendorId}`)
      ).json()) as {
        supplier: { status: string } | null;
        listings: { id: string; title: string; status: string }[];
      };
      expect(vendorPerson.supplier?.status).toBe("active");
      expect(vendorPerson.listings.map(listing => listing.id)).toContain(listingId);
      /* حساب الإدارة: الاسم و«مدير» فقط. */
      const adminId = await identityIdOf("search-admin@example.test");
      const adminPerson = await apiGet(worker, adminCookie, `/api/admin/people/${adminId}`);
      const adminBody = (await adminPerson.json()) as { isAdmin: boolean; displayName: string };
      expect(adminBody.isAdmin).toBe(true);
      expect(adminBody.displayName).not.toBe("");
      expect("identity" in adminBody).toBe(false);
    },
  );
});

describe("إيقاف الإعلان وإعادته من الشاشة الجديدة — السبب إلزامي والإعادة CAS على ما نُشر", () => {
  /* الموجة 8 الخطوة 2: قرارا الإيقاف/الإعادة صارا
   * من شاشة الإدارة الجديدة
   * (/api/admin/market-v2/listings/:id/suspend
   * و/unsuspend على
   * mk_listing) — نفس
   * العقد: السبب
   * إلزامي
   * (400)؛ والإيقاف
   * يعمل على
   * المنشور
   * حصراً
   * (409
   * على
   * غيره)؛
   * والإعادة
   * CAS
   * على
   * الموقوف. */
  it(
    "بلا سبب 400، وبسبب ADMIN_REASON_MIN مقبول، والإعادة CAS ولا تقفز فوق بوابة النشر",
    { timeout: 60_000 },
    async () => {
      await seedPublishedVendor();
      const listingId = "lst_search_pub";
      const decide = (path: string, body?: Record<string, unknown>) =>
        apiPost(worker, adminCookie, `/api/admin/market-v2/listings/${listingId}/${path}`, body ?? {});
      /* بلا سبب: رفض صادق للإيقاف. */
      expect((await decide("suspend")).status).toBe(400);
      /* الإيقاف بسبب قصير مقبول (سبب = 3 أحرف). */
      const suspended = await decide("suspend", { reason: "سبب" });
      expect(suspended.status).toBe(200);
      const db = await rawDb(worker);
      const row = await db
        .prepare("SELECT status, admin_reason FROM mk_listing WHERE id = ?")
        .bind(listingId)
        .first<{ status: string; admin_reason: string | null }>();
      expect(row?.status).toBe("admin_suspended");
      expect(row?.admin_reason).toBe("سبب");
      /* الإعادة مرة تعمل، ومرة ثانية 409 (حارس CAS). */
      expect((await decide("unsuspend")).status).toBe(200);
      expect((await decide("unsuspend")).status).toBe(409);
      const restored = await db
        .prepare("SELECT status FROM mk_listing WHERE id = ?")
        .bind(listingId)
        .first<{ status: string }>();
      expect(restored?.status).toBe("published");
      /* السطران في السجل: الإيقاف ثم الإعادة على mk_listing. */
      const auditRows = await db
        .prepare(
          "SELECT action FROM network_audit_event WHERE object_type = 'mk_listing' AND object_id = ? " +
            "ORDER BY id DESC LIMIT 2",
        )
        .bind(listingId)
        .all<{ action: string }>();
      expect(auditRows.results.map(row => row.action)).toEqual([
        "market_admin_listing_unsuspend",
        "market_admin_listing_suspend",
      ]);
      /* إعلان مسودة لم تنشر: الإيقاف/الإعادة 409 حارسان
       * للبوابة — بذر مسودة مباشراً. */
      const db2 = await rawDb(worker);
      await db2
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, created_at, updated_at) " +
            "VALUES ('lst_search_draft', 'vnd_search', 'إعلان مسودة', 'إعلان مسودة', 1, 'draft', 'fixed', '1.000', 'حبة', 1000, 1000)",
        )
        .run();
      const draftSuspend = await apiPost(
        worker,
        adminCookie,
        "/api/admin/market-v2/listings/lst_search_draft/suspend",
        { reason: "سبب الإيقاف" },
      );
      expect(draftSuspend.status).toBe(409);
      expect(
        ((await draftSuspend.json()) as { error: { details?: { reason?: string } } }).error.details?.reason,
      ).toBe("listing_state_draft");
    },
  );
});

describe("فلتر الشخص في السجل", () => {
  it("يجمع موضوعات الشخص كلها ويستثني قرارات غيره", { timeout: 60_000 }, async () => {
    const { identityId: vendorId } = await seedPublishedVendor();
    const other = await signInAs(worker, { sub: "search-other", email: "search-other@example.test" });
    const otherId = await identityIdOf("search-other@example.test");
    /* ثلاثة قرارات عن الشخص نفسه: هويته (للشخص الآخر) وإعلانه —
     * الموجة 8 الخطوة 2: قرار السوق من شاشة الإدارة الجديدة
     * (market_admin_listing_suspend على mk_listing). */
    await apiPost(worker, adminCookie, `/api/admin/panel/identities/${otherId}/suspend`, {
      reason: "سبب اختبار الفلتر",
    });
    await apiPost(worker, adminCookie, `/api/admin/panel/identities/${otherId}/lift-suspension`, {
      reason: "سبب اختبار الفلتر",
    });
    await apiPost(worker, adminCookie, `/api/admin/market-v2/listings/lst_search_pub/suspend`, {
      reason: "سبب إيقاف إعلان الفلتر",
    });
    /* فلتر الشخص: قرارات المورد الثلاثة كلها (هويته عبر الإيقاف لاحقاً
     * ليست هنا — هوية الشخص الآخر)، ولا شيء من قرارات غيره. */
    const vendorLog = (await (
      await apiGet(worker, adminCookie, `/api/admin/audit?person=${vendorId}`)
    ).json()) as { events: { action: string; objectId: string }[] };
    const vendorActions = vendorLog.events.map(event => event.action);
    expect(vendorActions).toContain("market_admin_listing_suspend");
    expect(vendorLog.events.every(event => event.objectId !== null)).toBe(true);
    /* الشخص الآخر: قراراته وحده (إيقاف هويته ورفعه) ولا قرار للمورد. */
    const otherLog = (await (
      await apiGet(worker, adminCookie, `/api/admin/audit?person=${otherId}`)
    ).json()) as { events: { action: string }[] };
    const otherActions = otherLog.events.map(event => event.action);
    expect(otherActions).toContain("identity_suspended");
    expect(otherActions).toContain("identity_suspension_lifted");
    expect(otherActions).not.toContain("market_admin_listing_suspend");
  });
});
