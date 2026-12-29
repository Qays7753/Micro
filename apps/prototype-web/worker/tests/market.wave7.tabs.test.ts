/**
 * سوق Micro v2 — الموجة 7 (أمر docs/market/orders/wave-7.md الخطوة 4):
 * اختبارات نقاط الإدارة على العامل الحقيقي — البلاغات والتوثيق والأقسام:
 * البلاغ (القائمة والتفاصيل وقراراه بكتابة أعمدة mk_report الأربعة وتنبيه
 * المبلّغ 9.2 الحرفي عبر notifyReportResult وidempotent 409 والبلاغ لا
 * يغيّر الإعلان)، والتوثيق (القائمة قيد المراجعة أولاً، والتفاصيل مع
 * نوع الوثيقة والرابط الموقّع القصير 5 دقائق الذي يُنشأ عند الطلب ولا
 * يُخزَّن ولا يُسجل — القراءة للمدير وحده 403 لغيره والتلاعب بالتوقيع
 * 404 — وقراراه بنصّي 9.1 الحرفيين والسبب الإلزامي في الرفض)، والأقسام
 * (الشجرة وحدود §6.1: 20 رئيسياً و8 فرعية لكل رئيسي و3 خصائص والمختصر
 * حتى 12 حرفاً — لا حذف في هذه الموجة: الإيقاف بـ is_active=false — وكل
 * تغيير مسجل في التدقيق)، والحماية على كل نقطة: غير المدير 403
 * admin_only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { jpegBytes } from "./mediaBytes.ts";

const NOW = Date.now();
const DAY = 86_400_000;

/** PATCH موثق بنفس ترويسات apiPost (مسارات التحرير). */
async function apiPatch(
  worker: WorkerInstance,
  cookie: string,
  path: string,
  body: unknown,
): Promise<Response> {
  return worker.fetch(path, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie,
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
}

/** رفع وثيقة عبر مسار الوسائط القائم (نفس نمط رفع صور المحرر). */
async function uploadDocument(cookie: string, bytes: Uint8Array): Promise<string> {
  const response = await worker.fetch("/api/media?purpose=market_vendor_document", {
    method: "POST",
    headers: { "content-type": "image/jpeg", origin: worker.origin, "x-micro-api": "1", cookie },
    body: jpegBytes(Array.from(bytes)),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
}

async function vendorNotifications(identityId: string) {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT kind, params FROM mk_notification WHERE identity_id = ? ORDER BY id")
    .bind(identityId)
    .all<{ kind: string; params: unknown }>();
  return rows.results.map(row => ({
    kind: row.kind,
    params: typeof row.params === "string" ? (JSON.parse(row.params) as Record<string, unknown>) : row.params,
  }));
}

let worker: WorkerInstance;
let adminCookie: string;
let userCookie: string;
let otherCookie: string;
let vendorCookie: string;
let reporterIdentityId: string;
let otherIdentityId: string;
let vendorIdentityId: string;
let adminIdentityId: string;
let reportId: number;
let secondReportId: number;
let verificationVendorId: string;
let rejectVendorId: string;
let documentMediaId: string;
let vendor2IdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "w7t-admin", email: "w7t-admin@example.test" })).cookieHeader;
  userCookie = (await signInAs(worker, { sub: "w7t-user", email: "w7t-user@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "w7t-other", email: "w7t-other@example.test" })).cookieHeader;
  vendorCookie = (await signInAs(worker, { sub: "w7t-vendor", email: "w7t-vendor@example.test" }))
    .cookieHeader;
  const vendor2Cookie = (await signInAs(worker, { sub: "w7t-vendor2", email: "w7t-vendor2@example.test" }))
    .cookieHeader;
  const db = await rawDb(worker);
  const identityOf = async (email: string): Promise<string> => {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    return row!.id;
  };
  reporterIdentityId = await identityOf("w7t-user@example.test");
  otherIdentityId = await identityOf("w7t-other@example.test");
  vendorIdentityId = await identityOf("w7t-vendor@example.test");
  vendor2IdentityId = await identityOf("w7t-vendor2@example.test");
  adminIdentityId = await identityOf("w7t-admin@example.test");
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'w7t-admin@example.test'",
    )
    .run();
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  /* إعدادات منشئ التفاصيل (نمط الموجة 3). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    /* سوق-74: حدّا الثقة — قرار القبول يقرؤهما. */
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
  ] as const) {
    await db
      .prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(key, value)
      .run();
  }
  /* مورد التوثيق — يرفع وثيقة حقيقية ثم يرسلها (مسار S-04 نفسه). */
  verificationVendorId = "vnd_w7t";
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, " +
        "created_at, updated_at) VALUES (?, ?, 'مؤسسة توثيق الموجة', 'shop', 'none', 'new', 1, 1)",
    )
    .bind(verificationVendorId, vendorIdentityId)
    .run();
  documentMediaId = await uploadDocument(vendorCookie, new Uint8Array([201, 202, 203, 204]));
  const submit = await apiPost(worker, vendorCookie, "/api/market/v2/vendor/verification", {
    docType: "commercial_registry",
    mediaId: documentMediaId,
  });
  if (submit.status !== 200) throw new Error(`verification submit failed: ${await submit.text()}`);
  /* مورد توثيق ثانٍ قيد المراجعة — قرار «لم يُقبل» وحده (القرار من pending حصراً). */
  rejectVendorId = "vnd_w7t_reject";
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, " +
        "created_at, updated_at) VALUES (?, ?, 'مؤسسة توثيق ثانية', 'shop', 'none', 'new', 1, 1)",
    )
    .bind(rejectVendorId, vendor2IdentityId)
    .run();
  const rejectMediaId = await uploadDocument(vendor2Cookie, new Uint8Array([205, 206]));
  const rejectSubmit = await apiPost(worker, vendor2Cookie, "/api/market/v2/vendor/verification", {
    docType: "trade_license",
    mediaId: rejectMediaId,
  });
  if (rejectSubmit.status !== 200) throw new Error(`reject submit failed: ${await rejectSubmit.text()}`);
  /* إعلان منشور وبلاغان مفتوحان عليه من مبلّغين مختلفين. */
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
        "('lst_w7t_pub', ?, 'أدوات قياس', 'أدوات قياس', 1, 'published', 'fixed', '8.000', 'kg', '790000777', 'same', ?, ?, ?, ?)",
    )
    .bind(verificationVendorId, NOW - DAY, NOW - DAY, NOW - DAY, NOW - 2 * DAY)
    .run();
  const firstReport = await db
    .prepare(
      "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, details, status, created_at) " +
        "VALUES (?, 'lst_w7t_pub', 'spam', 'محتوى مكرر', 'open', ?) RETURNING id",
    )
    .bind(reporterIdentityId, NOW - 3_600_000)
    .first<{ id: number }>();
  reportId = Number(firstReport!.id);
  const secondReport = await db
    .prepare(
      "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, details, status, created_at) " +
        "VALUES (?, 'lst_w7t_pub', 'misleading', 'معلومات غير دقيقة', 'open', ?) RETURNING id",
    )
    .bind(otherIdentityId, NOW - 2 * 3_600_000)
    .first<{ id: number }>();
  secondReportId = Number(secondReport!.id);
});

afterAll(async () => {
  await worker.close();
});

describe("الموجة 7 — الخطوة 4: البلاغات", () => {
  it("القائمة: المفتوحة أولاً بالسبب والإعلان والتاريخ؛ والتفاصيل بالمبلّغ معرّفاً بحسابه", async () => {
    /* سوق-23: الاسم لا البريد — ثبّت الاسم قبل الطلب. */
    await rawDb(worker).then(connection =>
      connection
        .prepare(
          "UPDATE network_identity SET display_name = 'مبلّغ تجربة سوق-23' WHERE email = 'w7t-user@example.test'",
        )
        .run(),
    );
    const list = await apiGet(worker, adminCookie, "/api/admin/market-v2/reports");
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      items: {
        id: number;
        reason: string;
        listingTitle: string;
        listingNo: number;
        reporterName: string;
        status: string;
      }[];
    };
    expect(body.items.map(item => item.id)).toEqual([reportId, secondReportId]);
    expect(body.items[0]!.reason).toBe("spam");
    expect(body.items[0]!.listingTitle).toBe("أدوات قياس");
    /* سوق-23 (أمر market-part1): اسم المبلّغ لا بريده — البريد لا يعود
     * في الرد أصلًا. */
    expect(body.items[0]!.reporterName).toBe("مبلّغ تجربة سوق-23");
    /* حقل البريد غير موجود في الرد إطلاقاً (الاسم قد يكون البريد نفسه
     * لحساب لم يضبط اسماً — الشاشة والرد لا يرسلان حقل بريد مستقلاً). */
    expect(Object.keys(body.items[0]!)).not.toContain("reporterEmail");

    const detail = await apiGet(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}`);
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as {
      details: string | null;
      reporterIdentityId: string;
      reporterName: string;
      reporterEmail?: unknown;
    };
    expect(detailBody.details).toBe("محتوى مكرر");
    expect(detailBody.reporterIdentityId).toBe(reporterIdentityId);
    expect(detailBody.reporterName).toBe("مبلّغ تجربة سوق-23");
    expect(detailBody.reporterEmail).toBeUndefined();
  });

  it("القرار action_taken: أعمدة mk_report الأربعة وتنبيه المبلّغ بنص 9.2 (نوعه ومعاملاه)؛ والإعلان لا يتغير", async () => {
    const decided = await apiPost(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}/decision`, {
      result: "action_taken",
      note: "أوقفنا الإعلان",
    });
    expect(decided.status).toBe(200);
    const db = await rawDb(worker);
    const row = await db
      .prepare(
        "SELECT status, decision_note, decided_by, decided_at, notified_at FROM mk_report WHERE id = ?",
      )
      .bind(reportId)
      .first<{
        status: string;
        decision_note: string | null;
        decided_by: string | null;
        decided_at: number | null;
        notified_at: number | null;
      }>();
    expect(row!.status).toBe("action_taken");
    expect(row!.decision_note).toBe("أوقفنا الإعلان");
    expect(row!.decided_by).toBe(adminIdentityId);
    expect(row!.decided_at).not.toBeNull();
    expect(row!.notified_at).not.toBeNull();
    /* تنبيه المبلّغ 9.2: النوع والنتيجة ورقم الإعلان الذي تعوّضه الواجهة
     * بالنص الحرفي (rاجعنا بلاغك عن الإعلان {الرقم}، واتخذنا إجراءً.). */
    const notifications = await vendorNotifications(reporterIdentityId);
    expect(notifications).toEqual([
      { kind: "market_report_result", params: { outcome: "action_taken", listingNo: expect.any(Number) } },
    ]);
    /* البلاغ لا يغيّر الإعلان (MK-28) — ما زال منشوراً كما هو. */
    const listing = await db
      .prepare("SELECT status FROM mk_listing WHERE id = 'lst_w7t_pub'")
      .first<{ status: string }>();
    expect(listing!.status).toBe("published");
    /* idempotent: البلاغ المحسوم لا يُحسم مرتين ← 409 بلا تغيير. */
    const again = await apiPost(worker, adminCookie, `/api/admin/market-v2/reports/${reportId}/decision`, {
      result: "no_violation",
    });
    expect(again.status).toBe(409);
    const unchanged = await db
      .prepare("SELECT status, decision_note FROM mk_report WHERE id = ?")
      .bind(reportId)
      .first<{ status: string; decision_note: string | null }>();
    expect(unchanged!.status).toBe("action_taken");
    expect(unchanged!.decision_note).toBe("أوقفنا الإعلان");
  });

  it("القرار no_violation: بلا ملاحظة تنبيه المبلّغ بنصه (ولم نجد مخالفة)", async () => {
    const decided = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/reports/${secondReportId}/decision`,
      {
        result: "no_violation",
      },
    );
    expect(decided.status).toBe(200);
    const notifications = await vendorNotifications(otherIdentityId);
    expect(notifications).toEqual([
      { kind: "market_report_result", params: { outcome: "no_violation", listingNo: expect.any(Number) } },
    ]);
  });
});

describe("الموجة 7 — الخطوة 4: التوثيق", () => {
  it("القائمة قيد المراجعة أولاً؛ والتفاصيل بنوع الوثيقة والرابط الموقّع القصير (5 دقائق)", async () => {
    const list = await apiGet(worker, adminCookie, "/api/admin/market-v2/verification");
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      items: { vendorId: string; docType: string | null; status: string }[];
    };
    expect(body.items.map(item => item.vendorId)).toContain(verificationVendorId);
    const mine = body.items.find(item => item.vendorId === verificationVendorId)!;
    expect(mine.docType).toBe("commercial_registry");
    expect(mine.status).toBe("pending");

    const detail = await apiGet(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${verificationVendorId}`,
    );
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as { documentUrl: string | null; identityId: string };
    expect(detailBody.identityId).toBe(vendorIdentityId);
    expect(detailBody.documentUrl).not.toBeNull();
    const url = new URL(detailBody.documentUrl!, worker.origin);
    const exp = Number(url.searchParams.get("exp"));
    expect(exp).toBeGreaterThan(NOW + 4 * 60_000);
    expect(exp).toBeLessThanOrEqual(
      NOW + 5 * 60_000 + 30_000,
    ); /* ق2/فحوص المرحلة 3 المالية (27/12/2026 — رفع CI على PR #481): سماحية جدولة التوقيع من 5 إلى 30 ثانية — عقد الخمس دقائق نفسه بلا أي تغيير (البسط الأدنى NOW+4 دقائق كما هو)؛ تشغيل CI الأول تجاوز السماحية بـ15 مللي فقط (5.015 ث بين التقاط NOW والتوقيع تحت حمل المجموعة الكاملة) ففشل توقيت لا سلوك — السماحية للجدولة لا لمدة الصلاحية. */
    expect(url.searchParams.get("sig")!.length).toBe(64);
    expect(url.pathname).toContain(`/verification/document/${documentMediaId}`);
  });

  it("الوثيقة تصل للمدير وحده: 200 ببايتها له؛ و403 لغير المدير؛ و404 للتوقيع المعبث؛ وقراءتها لا تُسجل في التدقيق", async () => {
    const detail = await apiGet(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${verificationVendorId}`,
    );
    const { documentUrl } = (await detail.json()) as { documentUrl: string };
    const db = await rawDb(worker);
    const auditBefore = (await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM network_audit_event WHERE meta_json LIKE '%verification/document%'",
      )
      .first<{ n: number }>())!.n;
    const read = await worker.fetch(documentUrl, {
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: adminCookie },
    });
    expect(read.status).toBe(200);
    /* ح2 (أمر pre-trial-hardening 28/12/2026): الوثيقة المرفوعة بصورة بداية JPEG الصحيحة من المساعد المشترك — القراءة تعاد كما رُفعت حرفياً. */
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(jpegBytes([201, 202, 203, 204]));
    const refused = await worker.fetch(documentUrl, {
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: userCookie },
    });
    expect(refused.status).toBe(403);
    const tampered = documentUrl.replace(/sig=[0-9a-f]{8}/, "sig=deadbeef");
    const invalid = await worker.fetch(tampered, {
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: adminCookie },
    });
    expect(invalid.status).toBe(404);
    /* §23.14: قراءة الوثيقة لا تُسجل (سطر التدقيق للقراءة محظور). */
    const auditAfter = (await db
      .prepare(
        "SELECT COUNT(*)::int AS n FROM network_audit_event WHERE meta_json LIKE '%verification/document%'",
      )
      .first<{ n: number }>())!.n;
    expect(auditAfter).toBe(auditBefore);
  });

  it("القراران من pending حصراً: «وثّق» يكتب الحالة وتنبيه 9.1؛ و«لم يُقبل» بلا سبب 400 وبسبب يكتب الحالة والسبب وتنبيهه؛ وidempotent 409 بعدهما", async () => {
    const verified = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${verificationVendorId}/decision`,
      {
        decision: "verify",
      },
    );
    expect(verified.status).toBe(200);
    const db = await rawDb(worker);
    const afterVerify = await db
      .prepare("SELECT verified_status FROM mk_vendor WHERE id = ?")
      .bind(verificationVendorId)
      .first<{ verified_status: string }>();
    expect(afterVerify!.verified_status).toBe("verified");
    /* idempotent: القرار على توثيق محسوم ← 409 ولا تغيير. */
    const verifyAgain = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${verificationVendorId}/decision`,
      {
        decision: "verify",
      },
    );
    expect(verifyAgain.status).toBe(409);

    const missing = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${rejectVendorId}/decision`,
      {
        decision: "reject",
      },
    );
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { details: { field: string } } }).error.details.field).toBe(
      "reason",
    );

    const rejected = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${rejectVendorId}/decision`,
      {
        decision: "reject",
        reason: "الصورة غير واضحة",
      },
    );
    expect(rejected.status).toBe(200);
    const vendor = await db
      .prepare("SELECT verified_status, verified_reason FROM mk_vendor WHERE id = ?")
      .bind(rejectVendorId)
      .first<{ verified_status: string; verified_reason: string | null }>();
    expect(vendor!.verified_status).toBe("rejected");
    expect(vendor!.verified_reason).toBe("الصورة غير واضحة");
    const rejectAgain = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/verification/${rejectVendorId}/decision`,
      {
        decision: "reject",
        reason: "مرة أخرى",
      },
    );
    expect(rejectAgain.status).toBe(409);
    /* تنبيها 9.1 لكل مورد بقراره (معاملا العرض للواجهة). */
    expect(await vendorNotifications(vendorIdentityId)).toEqual([
      { kind: "vendor_file_decision", params: { decision: "verified" } },
    ]);
    expect(await vendorNotifications(vendor2IdentityId)).toEqual([
      { kind: "vendor_file_decision", params: { decision: "rejected" } },
    ]);
  });
});

describe("الموجة 7 — الخطوة 4: الأقسام (§6.1)", () => {
  /* الجرد يجرد الجداول — الشجرة تبدأ فارغة في كل تشغيل: الحدود تُبنى
   * بالاختبار نفسه (رئيسي واحد وفرعية تحته حتى الحدود حرفياً). */
  let mainCategoryId = 0;
  let subCategoryId = 0;

  it("الشجرة تبدأ فارغة؛ وإنشاء رئيسي وفرعيه يعملان؛ والحد 20 رئيسياً يُرفض عنده", async () => {
    const emptyTree = await apiGet(worker, adminCookie, "/api/admin/market-v2/categories");
    expect(emptyTree.status).toBe(200);
    expect(((await emptyTree.json()) as { items: unknown[] }).items).toEqual([]);

    const main = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم فحص الموجة الرئيسي",
      nameShort: "فحص موجة",
      kind: "product",
      sort: 1,
    });
    expect(main.status).toBe(200);
    mainCategoryId = ((await main.json()) as { id: number }).id;

    const sub = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      parentId: mainCategoryId,
      nameFull: "قسم فحص الموجة الفرعي",
    });
    expect(sub.status).toBe(200);
    const subBody = (await sub.json()) as { id: number; parentId: number | null; nameShort: string | null };
    subCategoryId = subBody.id;
    expect(subBody.parentId).toBe(mainCategoryId);

    /* تكملة العشرين رئيسياً ثم الحد. */
    for (let index = 0; index < 19; index += 1) {
      const created = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
        nameFull: `قسم رئيسي فحص ${index + 2}`,
      });
      expect(created.status).toBe(200);
    }
    const twentyFirst = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم رئيسي زائد",
    });
    expect(twentyFirst.status).toBe(409);
    expect(await twentyFirst.json()).toMatchObject({ error: { details: { code: "limit_mains" } } });
    const tree = (await (await apiGet(worker, adminCookie, "/api/admin/market-v2/categories")).json()) as {
      items: { id: number; subcategories: unknown[] }[];
    };
    expect(tree.items.length).toBe(20);
  });

  it("الاسم المختصر حتى 12 حرفاً؛ والفرعية الثامنة تكمل والتاسعة ممنوعة", async () => {
    const longShort = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      parentId: mainCategoryId,
      nameFull: "اسم طويل للفحص",
      nameShort: "ثلاثة عشر حرفا",
    });
    expect(longShort.status).toBe(400);
    expect(await longShort.json()).toMatchObject({
      error: { details: { field: "nameShort", code: "too_long" } },
    });

    /* الفرعية الأولى أُنشئت في الاختبار السابق — تُكمل إلى ثمانٍ. */
    for (let index = 0; index < 7; index += 1) {
      const sub = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
        parentId: mainCategoryId,
        nameFull: `فرعي فحص ${index + 2}`,
      });
      expect(sub.status).toBe(200);
    }
    const ninth = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      parentId: mainCategoryId,
      nameFull: "الفرعي التاسع",
    });
    expect(ninth.status).toBe(409);
    expect(await ninth.json()).toMatchObject({ error: { details: { code: "limit_subs" } } });
  });

  it("الخصائص: ثلاث تكفي والرابعة ممنوعة؛ وتحريرها يعمل", async () => {
    for (let index = 0; index < 3; index += 1) {
      const added = await apiPost(
        worker,
        adminCookie,
        `/api/admin/market-v2/categories/${mainCategoryId}/properties`,
        { name: `خاصية فحص ${index + 1}`, values: ["قيمة أ", "قيمة ب"] },
      );
      expect(added.status).toBe(200);
      const propertyId = ((await added.json()) as { propertyId: number }).propertyId;
      const updated = await apiPatch(worker, adminCookie, `/api/admin/market-v2/properties/${propertyId}`, {
        name: `خاصية فحص ${index + 1} معدلة`,
        values: ["قيمة أ", "قيمة ب", "قيمة ج"],
      });
      expect(updated.status).toBe(200);
    }
    const fourth = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/categories/${mainCategoryId}/properties`,
      { name: "خاصية رابعة", values: ["قيمة"] },
    );
    expect(fourth.status).toBe(409);
    expect(await fourth.json()).toMatchObject({ error: { details: { code: "limit_properties" } } });
  });

  it("التحرير: PATCH يعدّل الاسم ويعطّل (is_active=false) — لا حذف في هذه الموجة (DELETE 405)", async () => {
    const updated = await apiPatch(worker, adminCookie, `/api/admin/market-v2/categories/${subCategoryId}`, {
      nameFull: "قسم فحص معدّل",
      isActive: false,
    });
    expect(updated.status).toBe(200);
    const tree = (await (await apiGet(worker, adminCookie, "/api/admin/market-v2/categories")).json()) as {
      items: { id: number; subcategories: { id: number; nameFull: string; isActive: boolean }[] }[];
    };
    const parent = tree.items.find(item => item.id === mainCategoryId)!;
    const edited = parent.subcategories.find(sub => sub.id === subCategoryId)!;
    expect(edited.nameFull).toBe("قسم فحص معدّل");
    expect(edited.isActive).toBe(false);
    /* لا مسار حذف: DELETE على القسم ← 405 (الإيقاف هو البديل §6.1). */
    const removed = await worker.fetch(`/api/admin/market-v2/categories/${subCategoryId}`, {
      method: "DELETE",
      headers: { origin: worker.origin, "x-micro-api": "1", cookie: adminCookie },
    });
    expect(removed.status).toBe(405);
  });

  it("كل تغيير قسم مسجل في سجل التدقيق", async () => {
    const db = await rawDb(worker);
    const rows = await db
      .prepare(
        "SELECT action FROM network_audit_event WHERE actor_identity_id = ? " +
          "AND action IN ('market_admin_category_create', 'market_admin_category_update', 'market_admin_category_property', 'market_admin_property_update')",
      )
      .bind(adminIdentityId)
      .all<{ action: string }>();
    const actions = rows.results.map(row => row.action);
    /* إنشاء: رئيسي + فرعي + 19 رئيسياً + 7 فرعية = 28. */
    expect(actions.filter(action => action === "market_admin_category_create").length).toBe(28);
    expect(actions.filter(action => action === "market_admin_category_update").length).toBe(1);
    expect(actions.filter(action => action === "market_admin_category_property").length).toBe(3);
    expect(actions.filter(action => action === "market_admin_property_update").length).toBe(3);
  });
});

describe("الموجة 7 — الخطوة 4: حماية نقاط التبويبات الثلاثة", () => {
  it("غير المدير 403 admin_only على البلاغات والتوثيق والأقسام كلها", async () => {
    const reports = await apiGet(worker, userCookie, "/api/admin/market-v2/reports");
    expect(reports.status).toBe(403);
    const reportDecision = await apiPost(
      worker,
      userCookie,
      `/api/admin/market-v2/reports/${reportId}/decision`,
      {
        result: "action_taken",
      },
    );
    expect(reportDecision.status).toBe(403);
    const verification = await apiGet(worker, userCookie, "/api/admin/market-v2/verification");
    expect(verification.status).toBe(403);
    const verificationDecision = await apiPost(
      worker,
      userCookie,
      `/api/admin/market-v2/verification/${verificationVendorId}/decision`,
      { decision: "verify" },
    );
    expect(verificationDecision.status).toBe(403);
    const categories = await apiGet(worker, userCookie, "/api/admin/market-v2/categories");
    expect(categories.status).toBe(403);
    const categoryCreate = await apiPost(worker, userCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم مستخدم",
    });
    expect(categoryCreate.status).toBe(403);
  });
});

describe("سوق-20 — البلاغ الآلي للرقم غير الصحيح", () => {
  it("ثلاثة حسابات مختلفة تفتح بلاغاً آلياً واحداً، والرابع لا يفتح ثانياً ما دام مفتوحاً", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w20_auto', 'vnd_w7t', 'بلاغ آلي تجربة', 'بلاغ آلي تجربة', 1, 'published', 'fixed', '7.000', 'kg', " +
          "'790000222', 'same', ?, ?, ?, ?)",
      )
      .bind(NOW - 2 * 86_400_000, NOW - 2 * 86_400_000, NOW - 3 * 3_600_000, NOW - 5 * 86_400_000)
      .run();
    const cookies: string[] = [];
    for (let index = 1; index <= 4; index += 1) {
      cookies.push(
        (await signInAs(worker, { sub: `w20-u${index}`, email: `w20-u${index}@example.test` })).cookieHeader,
      );
    }
    /* ثلاثة حسابات مختلفة تجيب «رقم خاطئ» — البلاغ الآلي يفتح عند الثالثة. */
    for (const cookie of cookies.slice(0, 2)) {
      const answer = await apiPost(worker, cookie, "/api/market/v2/listing/lst_w20_auto/reachability", {
        answer: "no",
        reason: "wrong_number",
      });
      expect(answer.status).toBe(201); /* 201: إدراج جديد. */
      /* لم تكتمل الثلاثة بعد — لا بلاغ. */
      const soFar = await db
        .prepare("SELECT COUNT(*)::int AS n FROM mk_report WHERE listing_id = 'lst_w20_auto'")
        .first<{ n: number }>();
      expect(Number(soFar!.n)).toBe(0);
    }
    const third = await apiPost(worker, cookies[2], "/api/market/v2/listing/lst_w20_auto/reachability", {
      answer: "no",
      reason: "wrong_number",
    });
    expect(third.status).toBe(201);
    const reports = await db
      .prepare(
        "SELECT id, reason, source, reporter_identity_id, details, status FROM mk_report WHERE listing_id = 'lst_w20_auto'",
      )
      .all<{
        id: number;
        reason: string;
        source: string;
        reporter_identity_id: string | null;
        details: string | null;
        status: string;
      }>();
    expect(reports.results).toHaveLength(1);
    expect(reports.results[0]).toMatchObject({
      reason: "phone_dead",
      source: "auto",
      reporter_identity_id: null,
      status: "open",
    });
    expect(reports.results[0]!.details).toContain("مستخدمين قالوا إن الرقم غير صحيح");

    /* الحساب الرابع: لا بلاغ ثانياً ما دام الأول مفتوحاً (الفهرس الفريد الجزئي). */
    const fourth = await apiPost(worker, cookies[3], "/api/market/v2/listing/lst_w20_auto/reachability", {
      answer: "no",
      reason: "wrong_number",
    });
    expect(fourth.status).toBe(201);
    const afterFourth = await db
      .prepare("SELECT COUNT(*)::int AS n FROM mk_report WHERE listing_id = 'lst_w20_auto'")
      .first<{ n: number }>();
    expect(Number(afterFourth!.n)).toBe(1);

    /* قائمة بلاغات الإدارة تعيده بلا مبلّغ (null). */
    const list = (await (await apiGet(worker, adminCookie, "/api/admin/market-v2/reports")).json()) as {
      items: { listingId: string; reporterIdentityId: string | null }[];
    };
    const mine = list.items.filter(item => item.listingId === "lst_w20_auto");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.reporterIdentityId).toBeNull();

    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_reachability WHERE listing_id = 'lst_w20_auto'").run();
    await db.prepare("DELETE FROM mk_report WHERE listing_id = 'lst_w20_auto'").run();
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w20_auto'").run();
  });
});

describe("سوق-19 — تعديل خصائص قسم", () => {
  it("حفظ بلا تغيير ينجح والروابط باقية بالمعرّفات نفسها، وحذف قيمة عليها إعلانات 409 بعددها، والجديدة تضاف", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
          "(990, NULL, 'قسم تجربة سوق-19', NULL, NULL, 'product', true, 99)",
      )
      .run();
    await db
      .prepare("INSERT INTO mk_property (id, category_id, name, sort) VALUES (901, 990, 'المادة', 1)")
      .run();
    await db
      .prepare(
        "INSERT INTO mk_property_value (id, property_id, value, sort) VALUES (911, 901, 'كرتون', 1), (912, 901, 'بلاستيك', 2)",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w19_prop', 'vnd_w7t', 'إعلان بخاصية', 'إعلان بخاصية', 1, 'published', 'fixed', '5.000', 'kg', " +
          "'790000222', 'same', ?, ?, ?, ?)",
      )
      .bind(Date.now() - 86_400_000, Date.now() - 86_400_000, Date.now() - 3_600_000, Date.now() - 86_400_000)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing_property_value (listing_id, property_value_id) VALUES ('lst_w19_prop', 911)",
      )
      .run();

    /* حفظ بلا تغيير ينجح — والمعرّفات نفسها (كان يحذفها ويعيد بمعرّفات جديدة فيفشل القيد 500). */
    const unchanged = await apiPatch(worker, adminCookie, "/api/admin/market-v2/properties/901", {
      name: "المادة",
      values: ["كرتون", "بلاستيك"],
    });
    expect(unchanged.status).toBe(200);
    const afterSave = await db
      .prepare("SELECT id, sort FROM mk_property_value WHERE property_id = 901 ORDER BY sort ASC")
      .all<{ id: number; sort: number }>();
    expect(afterSave.results.map(entry => Number(entry.id)).sort((a, b) => a - b)).toEqual([911, 912]);
    /* الرابط باقٍ بالمعرّف نفسه. */
    const link = await db
      .prepare("SELECT property_value_id FROM mk_listing_property_value WHERE listing_id = 'lst_w19_prop'")
      .all<{ property_value_id: number }>();
    expect(link.results.map(entry => Number(entry.property_value_id))).toEqual([911]);

    /* حذف قيمة عليها إعلانات ← 409 property_value_in_use بعددها. */
    const refused = await apiPatch(worker, adminCookie, "/api/admin/market-v2/properties/901", {
      name: "المادة",
      values: ["بلاستيك"],
    });
    expect(refused.status).toBe(409);
    expect(
      ((await refused.json()) as { error: { details: { code: string; count: number } } }).error.details,
    ).toMatchObject({ code: "property_value_in_use", count: 1 });

    /* إضافة قيمة جديدة تضاف، والقديمتان تحتفظان بمعرّفيهما وsort يُحدَّث. */
    const extended = await apiPatch(worker, adminCookie, "/api/admin/market-v2/properties/901", {
      name: "المادة",
      values: ["كرتون", "بلاستيك", "معدن"],
    });
    expect(extended.status).toBe(200);
    const rows = await db
      .prepare("SELECT id, value, sort FROM mk_property_value WHERE property_id = 901 ORDER BY sort ASC")
      .all<{ id: number; value: string; sort: number }>();
    expect(rows.results.map(entry => entry.value)).toEqual(["كرتون", "بلاستيك", "معدن"]);
    expect(rows.results[0]).toMatchObject({ id: 911, sort: 1 });
    expect(rows.results[1]).toMatchObject({ id: 912, sort: 2 });
    expect(rows.results[2]!.id).toBeGreaterThan(912);

    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing_property_value WHERE listing_id = 'lst_w19_prop'").run();
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w19_prop'").run();
    await db.prepare("DELETE FROM mk_property_value WHERE property_id = 901").run();
    await db.prepare("DELETE FROM mk_property WHERE id = 901").run();
    await db.prepare("DELETE FROM mk_category WHERE id = 990").run();
  });
});

describe("سوق-23 — إيقاف القسم وترقيم القائمة", () => {
  it("إيقاف قسم عليه إعلانات ظاهرة 409 بعددها، والفارغ يتوقف، وفعّل يعود", async () => {
    const db = await rawDb(worker);
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, subcategory_id, status, price_mode, " +
          "price, unit, contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
          "('lst_w23_inuse', 'vnd_w7t', 'إعلان قسم مشغول', 'إعلان قسم مشغول', 1, 11, 'published', 'fixed', '4.000', " +
          "'kg', '790000222', 'same', ?, ?, ?, ?)",
      )
      .bind(Date.now() - 86_400_000, Date.now() - 86_400_000, Date.now() - 3_600_000, Date.now() - 86_400_000)
      .run();
    /* القسم 11 عليه إعلان ظاهر — الإيقاف 409 بعدد الإعلانات. */
    const refused = await apiPatch(worker, adminCookie, "/api/admin/market-v2/categories/11", {
      isActive: false,
    });
    expect(refused.status).toBe(409);
    expect(
      ((await refused.json()) as { error: { details: { reason: string; count: number } } }).error.details,
    ).toMatchObject({ reason: "category_in_use", count: 1 });
    /* قسم فارغ يتوقف بلا اعتراض. */
    await db
      .prepare(
        "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES (991, NULL, 'قسم فارغ سوق-23', NULL, NULL, 'product', true, 98)",
      )
      .run();
    const stopped = await apiPatch(worker, adminCookie, "/api/admin/market-v2/categories/991", {
      isActive: false,
    });
    expect(stopped.status).toBe(200);
    const activeRow = await db
      .prepare("SELECT is_active FROM mk_category WHERE id = 991")
      .first<{ is_active: boolean }>();
    expect(activeRow!.is_active).toBe(false);
    const restored = await apiPatch(worker, adminCookie, "/api/admin/market-v2/categories/991", {
      isActive: true,
    });
    expect(restored.status).toBe(200);
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing WHERE id = 'lst_w23_inuse'").run();
    await db.prepare("DELETE FROM mk_category WHERE id = 991").run();
  });

  it("101 إعلان: الصفحة الأولى 100 و«عرض المزيد» يجلب الأخير بلا تكرار", async () => {
    const db = await rawDb(worker);
    for (let index = 0; index < 101; index += 1) {
      await db
        .prepare(
          "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
            "contact_phone, whatsapp_mode, published_at, last_confirmed_at, updated_at, created_at) VALUES " +
            "(?, 'vnd_w7t', ?, ?, 1, 'paused', 'fixed', '2.000', 'kg', '790000222', 'same', ?, ?, ?, ?)",
        )
        .bind(
          `lst_w23_pg_${index}`,
          `ترقيم إدارة ${index}`,
          `ترقيم اداره ${index}`,
          Date.now() - index * 60_000,
          Date.now() - index * 60_000,
          Date.now() - index * 60_000,
          Date.now() - 86_400_000,
        )
        .run();
    }
    const first = await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=published&page=0");
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { items: { id: string }[] };
    expect(firstBody.items).toHaveLength(100);
    const second = await apiGet(worker, adminCookie, "/api/admin/market-v2/listings?tab=published&page=1");
    const secondBody = (await second.json()) as { items: { id: string }[] };
    const firstIds = new Set(firstBody.items.map(item => item.id));
    /* بلا تكرار: صفحة الثانية لا تعيد أي معرّف من الأولى. */
    expect(secondBody.items.filter(item => firstIds.has(item.id))).toEqual([]);
    const union = new Set([...firstIds, ...secondBody.items.map(item => item.id)]);
    for (let index = 0; index < 101; index += 1) {
      expect(union.has(`lst_w23_pg_${index}`)).toBe(true);
    }
    /* تنظيف أثر البند. */
    await db.prepare("DELETE FROM mk_listing WHERE id LIKE 'lst_w23_pg_%'").run();
  });
});
