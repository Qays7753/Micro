/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 — إ5: قرارات السوق كانت تُكتب في
 * سجل الإدارة بلا سببها (meta = { decision, route }) مع أن adminAudit يقرأ
 * meta.reason وmeta.before وmeta.after أصلاً. صار لكل قرار سببه الذي
 * حُفظ فعلاً بعد التشذيب (قرار الإعلان بالرفض/التعديل، وإيقافه، ورفض
 * التوثيق)، والبلاغ ملاحظته إن وُجدت، وفك الإيقاف الحالة قبل وبعد، وتعديل
 * القسم أو الخاصية before/after للحقول التي تغيّرت وحدها؛ قرار بلا سبب
 * يبقى بلا الحقل؛ وقرار فاشل لا يكتب سطراً.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const NOW = Date.now();
let worker: WorkerInstance;
let adminCookie: string;
let vendorIdentityId: string;
let reporterIdentityId: string;

async function identityOf(email: string): Promise<string> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM network_identity WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  return row!.id;
}

async function apiPatch(path: string, body: unknown): Promise<Response> {
  return worker.fetch(path, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      origin: worker.origin,
      "x-micro-api": "1",
      cookie: adminCookie,
      "idempotency-key": `test-${Math.random().toString(36).slice(2)}`,
    },
    body: JSON.stringify(body),
  });
}

async function auditMeta(action: string, objectId: string): Promise<Record<string, unknown> | null> {
  const db = await rawDb(worker);
  const rows = await db
    .prepare("SELECT meta_json FROM network_audit_event WHERE action = ? AND object_id = ? ORDER BY id DESC")
    .bind(action, objectId)
    .all<{ meta_json: string | null }>();
  if (rows.results.length === 0) return null;
  const raw = rows.results[0].meta_json;
  return raw === null ? {} : (JSON.parse(raw) as Record<string, unknown>);
}

async function auditCount(action: string, objectId: string): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT COUNT(*)::int AS n FROM network_audit_event WHERE action = ? AND object_id = ?")
    .bind(action, objectId)
    .first<{ n: number }>();
  return Number(row!.n);
}

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "adm-r-admin", email: "adm-r-admin@example.test" }))
    .cookieHeader;
  const vendorCookie = (await signInAs(worker, { sub: "adm-r-vendor", email: "adm-r-vendor@example.test" }))
    .cookieHeader;
  void vendorCookie;
  await signInAs(worker, { sub: "adm-r-vendor2", email: "adm-r-vendor2@example.test" });
  await signInAs(worker, { sub: "adm-r-user", email: "adm-r-user@example.test" });
  const db = await rawDb(worker);
  reporterIdentityId = String(
    (await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("adm-r-user@example.test")
      .first<{ id: string }>())!.id,
  );
  vendorIdentityId = await identityOf("adm-r-vendor@example.test");
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'adm-r-admin@example.test'",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, terms_version, created_at, updated_at) VALUES " +
        "('vnd_adm_r', ?, 'مورد الأسباب', 'manufacturer', 'pending', 'new', '2026-12-16', 1, 1), " +
        "('vnd_adm_r2', ?, 'مورد ثانٍ', 'manufacturer', 'pending', 'new', '2026-12-16', 1, 1)",
    )
    .bind(vendorIdentityId, await identityOf("adm-r-vendor2@example.test"))
    .run();
  /* إعدادات السوق التي تقرؤها القرارات (نمط market.prelaunch.part1). */
  for (const [key, value] of [
    ["market.contact_daily_distinct_vendors", "50"],
    ["market.trust.accepted_listings", "3"],
    ["market.trust.no_proven_report_days", "90"],
    ["market.reachability_after_ms", "30000"],
    ["market.view_count_window_days", "30"],
    ["market.similar_limit", "10"],
    ["market.active_listings_limit", "3"],
  ] as const) {
    await db.prepare("INSERT INTO mk_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  await db.prepare("INSERT INTO mk_area (id, city_id, name_ar, sort) VALUES (101, 1, 'خلدا', 1)").run();
  await db
    .prepare(
      "INSERT INTO mk_category (id, parent_id, name_full, name_short, icon, kind, is_active, sort) VALUES " +
        "(10, NULL, 'التغليف والتعبئة', 'التغليف', 'Package', 'product', true, 1), " +
        "(11, 10, 'أشرطة وأكياس', NULL, NULL, 'product', true, 1)",
    )
    .run();
  /* محتوى إعلان صالح (نمط market.prelaunch.part1) — عمودان: قيد المراجعة ومنشور. */
  const content = {
    title: "أشرطة لاصقة للتغليف 5سم",
    title_norm: "أشرطة لاصقة للتغليف 5سم",
    description: "أشرطة لاصقة قوية بعرض 5 سم.",
    description_norm: "أشرطة لاصقة قوية",
    category_id: 10,
    subcategory_id: 11,
    kind: "product",
    condition: "new",
    price_mode: "fixed",
    price: "3.500",
    unit: "roll",
    min_qty: "2",
    multiplier: "1",
    availability: "available",
    city_id: 1,
    area_id: 101,
    delivery_mode: "deliver",
    deliver_city_ids: "{1}",
    serves_city_ids: null,
    payment_methods: "{cash}",
    contact_phone: "0770000000",
    whatsapp_mode: "none",
    whatsapp_phone: null,
    preferred_channel: "call",
    contact_hours: '{"always":true,"days":null,"from":null,"to":null}',
  };
  for (const [id, status] of [
    ["lst_adm_r_sub", "pending"],
    ["lst_adm_r_pub", "published"],
  ] as const) {
    const row: Record<string, unknown> = {
      id,
      vendor_id: "vnd_adm_r",
      ...content,
      status,
      published_at: status === "published" ? NOW - 86_400_000 : null,
      last_confirmed_at: null,
      updated_at: NOW - 60_000,
      created_at: NOW - 2 * 86_400_000,
      rejection_reason: null,
      admin_reason: null,
    };
    const names = Object.keys(row);
    await db
      .prepare(`INSERT INTO mk_listing (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .bind(...names.map(name => row[name]))
      .run();
  }
}, 60_000);

afterAll(async () => {
  await worker.close();
});

describe("إ5 — سبب كل قرار سوق في سجل الإدارة", () => {
  it("رفض الإعلان: السبب بعد التشذيب؛ وسبب قصير يفشل (400) بلا سطر", async () => {
    const refused = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_adm_r_sub/decision",
      {
        decision: "reject",
        reason: " س ",
      },
    );
    expect(refused.status).toBe(400);
    expect(await auditCount("market_admin_listing_decision", "lst_adm_r_sub")).toBe(0);
    const rejected = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_adm_r_sub/decision",
      {
        decision: "reject",
        reason: "  الصور غير واضحة  ",
      },
    );
    expect(rejected.status).toBe(200);
    const meta = await auditMeta("market_admin_listing_decision", "lst_adm_r_sub");
    expect(meta).toEqual({
      decision: "reject",
      route: "/api/admin/market-v2/listings/:id/decision",
      reason: "الصور غير واضحة",
    });
  });

  it("إيقاف الإعلان: السبب بعد التشذيب؛ وفك الإيقاف: الحالة قبل وبعد", async () => {
    const suspended = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_adm_r_pub/suspend",
      {
        reason: "  مخالف للشروط  ",
      },
    );
    expect(suspended.status).toBe(200);
    expect(await auditMeta("market_admin_listing_suspend", "lst_adm_r_pub")).toEqual({
      route: "/api/admin/market-v2/listings/:id/suspend",
      reason: "مخالف للشروط",
    });
    const unsuspended = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/listings/lst_adm_r_pub/unsuspend",
      {},
    );
    expect(unsuspended.status).toBe(200);
    const restoredStatus = ((await unsuspended.json()) as { status: string }).status;
    expect(await auditMeta("market_admin_listing_unsuspend", "lst_adm_r_pub")).toEqual({
      route: "/api/admin/market-v2/listings/:id/unsuspend",
      before: { status: "admin_suspended" },
      after: { status: restoredStatus },
    });
  });

  it("رفض التوثيق: السبب؛ وقبوله: قرار بلا سبب يبقى بلا الحقل", async () => {
    const rejected = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/verification/vnd_adm_r/decision",
      {
        decision: "reject",
        reason: "  الصورة غير مقروءة  ",
      },
    );
    expect(rejected.status).toBe(200);
    expect(await auditMeta("market_admin_vendor_verification", "vnd_adm_r")).toEqual({
      decision: "reject",
      route: "/api/admin/market-v2/verification/:vendorId/decision",
      reason: "الصورة غير مقروءة",
    });
    const verified = await apiPost(
      worker,
      adminCookie,
      "/api/admin/market-v2/verification/vnd_adm_r2/decision",
      {
        decision: "verify",
        reason: "سبب لا يُحفظ",
      },
    );
    expect(verified.status).toBe(200);
    const meta = await auditMeta("market_admin_vendor_verification", "vnd_adm_r2");
    expect(meta).toEqual({
      decision: "verify",
      route: "/api/admin/market-v2/verification/:vendorId/decision",
    });
    expect("reason" in (meta ?? {})).toBe(false);
  });

  it("البلاغ: الملاحظة إن وُجدت، وبلا ملاحظة لا حقل", async () => {
    const db = await rawDb(worker);
    const ids: number[] = [];
    const reporters = [reporterIdentityId, await identityOf("adm-r-vendor2@example.test")];
    for (const [index, note] of ["  محتوى مخالف  ", null].entries()) {
      const report = await db
        .prepare(
          "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
            "VALUES (?, 'lst_adm_r_pub', 'spam', 'open', ?) RETURNING id",
        )
        .bind(reporters[index], NOW - 3_600_000)
        .first<{ id: number }>();
      ids.push(Number(report!.id));
      const body: Record<string, unknown> = { result: "no_violation" };
      if (note !== null) body.note = note;
      const decided = await apiPost(
        worker,
        adminCookie,
        `/api/admin/market-v2/reports/${report!.id}/decision`,
        body,
      );
      expect(decided.status).toBe(200);
    }
    expect(await auditMeta("market_admin_report_decision", String(ids[0]))).toEqual({
      decision: "no_violation",
      route: "/api/admin/market-v2/reports/:id/decision",
      reason: "محتوى مخالف",
    });
    expect(await auditMeta("market_admin_report_decision", String(ids[1]))).toEqual({
      decision: "no_violation",
      route: "/api/admin/market-v2/reports/:id/decision",
    });
  });

  it("تعديل القسم والخاصية: before وafter للحقول التي تغيّرت وحدها، وبلا تغيير لا شيء", async () => {
    const created = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم الأسباب",
      nameShort: "أسباب",
      kind: "service",
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as { id: number; sort: number };
    const categoryId = createdBody.id;
    const changed = await apiPatch(`/api/admin/market-v2/categories/${categoryId}`, {
      nameFull: "قسم معدّل",
      sort: 7,
    });
    expect(changed.status).toBe(200);
    expect(await auditMeta("market_admin_category_update", String(categoryId))).toEqual({
      route: "/api/admin/market-v2/categories/:id",
      before: { nameFull: "قسم الأسباب", sort: createdBody.sort },
      after: { nameFull: "قسم معدّل", sort: 7 },
    });
    const unchanged = await apiPatch(`/api/admin/market-v2/categories/${categoryId}`, {
      nameFull: "قسم معدّل",
    });
    expect(unchanged.status).toBe(200);
    const metas = await (
      await rawDb(worker)
    )
      .prepare(
        "SELECT meta_json FROM network_audit_event WHERE action = 'market_admin_category_update' AND object_id = ? ORDER BY id ASC",
      )
      .bind(String(categoryId))
      .all<{ meta_json: string }>();
    expect(metas.results).toHaveLength(2);
    expect(JSON.parse(metas.results[1].meta_json)).toEqual({ route: "/api/admin/market-v2/categories/:id" });

    const property = await apiPost(
      worker,
      adminCookie,
      `/api/admin/market-v2/categories/${categoryId}/properties`,
      {
        name: "المادة",
        values: ["بلاستيك", "ورق"],
      },
    );
    expect([200, 201]).toContain(property.status);
    const propertyId = ((await property.json()) as { propertyId: number }).propertyId;
    const propertyChanged = await apiPatch(`/api/admin/market-v2/properties/${propertyId}`, {
      name: "الخامة",
      values: ["بلاستيك", "ورق", "قصدير"],
    });
    expect(propertyChanged.status).toBe(200);
    expect(await auditMeta("market_admin_property_update", String(propertyId))).toEqual({
      route: "/api/admin/market-v2/properties/:id",
      before: { name: "المادة", values: ["بلاستيك", "ورق"] },
      after: { name: "الخامة", values: ["بلاستيك", "ورق", "قصدير"] },
    });
  });

  it("سطر /admin/audit يعرض السبب وقبل/بعد من السجل", async () => {
    const page = await apiGet(worker, adminCookie, "/api/admin/audit");
    expect(page.status).toBe(200);
    const body = (await page.json()) as {
      events: { action: string; objectId: string; reason: string | null; before: unknown; after: unknown }[];
    };
    const rejected = body.events.find(
      event => event.action === "market_admin_listing_decision" && event.objectId === "lst_adm_r_sub",
    );
    expect(rejected?.reason).toBe("الصور غير واضحة");
    const restored = body.events.find(
      event => event.action === "market_admin_listing_unsuspend" && event.objectId === "lst_adm_r_pub",
    );
    expect(restored?.before).toEqual({ status: "admin_suspended" });
    expect(restored?.after).toEqual({ status: "pending" });
  });
});
