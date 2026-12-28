/**
 * أمر ما قبل الإطلاق — امتداد SYS-02 من 5.2د: جسر دفع تنبيهات السوق
 * الإدارية (نتائج البلاغ، قرار التوثيق، ترقية الثقة، قرار الإدارة/
 * الإشراف) — الدومين يستدعي onNotified عند كل إدراج فعلي فقط، والحمولة
 * من نصوص الكتالوج الحالي حرفيًا (mk.notif.* — market/strings/wave6Ar.ts)
 * ووجهات marketNotificationTarget نفسها. تُختبر الدوال النقية مباشرة
 * (بلا HTTP — الربط في مسارات V2 ثلاثة أسطر لكل مسار)، مع idempotency:
 * القرار المكرر لا يكرر الإشعار ولا الجسر.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { HttpError } from "../http.ts";
import { decideReport } from "../domain/marketAdminReports.ts";
import { decideListing, suspendListing } from "../domain/marketAdminDecision.ts";
import { decideVendorVerification } from "../domain/marketAdminVerification.ts";
import { recomputeTrust } from "../domain/trustRules.ts";
import { marketPushPayloadOf, type MarketPushNotice } from "../application/market/noticePush.ts";

const NOW = Date.now();
const DAY = 86_400_000;

let worker: WorkerInstance;
let reporterIdentityId: string;
let vendorAIdentityId: string;
let vendorBIdentityId: string;
let vendorCIdentityId: string;
let vendorDIdentityId: string;

beforeAll(async () => {
  worker = await startWorker();
  const identities: Record<string, string> = {};
  for (const key of ["reporter", "va", "vb", "vc", "vd", "vf"] as const) {
    await signInAs(worker, { sub: `np-${key}`, email: `np-${key}@example.test` });
  }
  const db = await rawDb(worker);
  for (const [key, email] of [
    ["reporter", "np-reporter@example.test"],
    ["va", "np-va@example.test"],
    ["vb", "np-vb@example.test"],
    ["vc", "np-vc@example.test"],
    ["vd", "np-vd@example.test"],
    ["vf", "np-vf@example.test"],
  ] as const) {
    const row = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind(email)
      .first<{ id: string }>();
    identities[key] = row!.id;
  }
  reporterIdentityId = identities.reporter!;
  vendorAIdentityId = identities.va!;
  vendorBIdentityId = identities.vb!;
  vendorCIdentityId = identities.vc!;
  vendorDIdentityId = identities.vd!;
  await db
    .prepare("INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1)")
    .run();
  /* سوق-74 (إصلاح CI 29/12): قرارات البلاغ والقبول تجسر الثقة فقارئ الحدّين
   * يطلبهما — والعدّاء يجرد الجداول فتُعاد بذرة المفتاحين (نمط wave7.admin). */
  await db
    .prepare(
      "INSERT INTO mk_settings (key, value) VALUES ('market.trust.accepted_listings', '3'), " +
        "('market.trust.no_proven_report_days', '90') ON CONFLICT DO NOTHING",
    )
    .run();
  const addVendor = async (
    id: string,
    identityId: string,
    trust: "new" | "trusted",
    verifiedStatus: "none" | "pending",
    verifiedMediaId: string | null,
  ): Promise<void> => {
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, verified_status, trust_level, " +
          "verified_media_id, created_at, updated_at) VALUES (?, ?, ?, 'shop', ?, ?, ?, 1, 1)",
      )
      .bind(id, identityId, `مؤسسة ${id}`, verifiedStatus, trust, verifiedMediaId)
      .run();
  };
  const addPublished = async (id: string, vendorId: string, title: string): Promise<void> => {
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
          "published_at, last_confirmed_at, updated_at, created_at) VALUES (?, ?, ?, ?, 1, 'published', 'fixed', '3.000', 'kg', ?, ?, ?, ?)",
      )
      .bind(id, vendorId, title, title, NOW - DAY, NOW - DAY, NOW, NOW - 2 * DAY)
      .run();
  };
  /* المورد أ: ثلاث مقبولات وقبل الترقية — بلاغ مفتوح يحسمه no_violation
   * فترتقي الثقة ويُبلَّغ المبلّغ في القرار نفسه (جسران). */
  await addVendor("vnd_np_a", vendorAIdentityId, "new", "none", null);
  await addPublished("lst_np_a1", "vnd_np_a", "خراطيم");
  await addPublished("lst_np_a2", "vnd_np_a", "صواميل");
  await addPublished("lst_np_a3", "vnd_np_a", "مفكات");
  await db
    .prepare(
      "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
        "VALUES (?, 'lst_np_a1', 'misleading', 'open', ?) RETURNING id",
    )
    .bind(reporterIdentityId, NOW - 3_600_000)
    .first();
  /* المورد و: بلاغ مفتوح يحسمه action_taken — خفض ثقة بلا تنبيه ترقية. */
  await addVendor("vnd_np_f", identities.vf!, "new", "none", null);
  await addPublished("lst_np_f1", "vnd_np_f", "مراوح");
  await addPublished("lst_np_f2", "vnd_np_f", "أغطية");
  await addPublished("lst_np_f3", "vnd_np_f", "مقابض");
  await db
    .prepare(
      "INSERT INTO mk_report (reporter_identity_id, listing_id, reason, status, created_at) " +
        "VALUES (?, 'lst_np_f1', 'spam', 'open', ?) RETURNING id",
    )
    .bind(reporterIdentityId, NOW - 2 * 3_600_000)
    .first();
  /* المورد ب: مقبولتان وقيد مراجعة نظيف — قبوله ثالثة تُرقّي (جسران). */
  await addVendor("vnd_np_b", vendorBIdentityId, "new", "none", null);
  await addPublished("lst_np_b1", "vnd_np_b", "فلاتر");
  await addPublished("lst_np_b2", "vnd_np_b", "أنابيب");
  await db
    .prepare(
      "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, " +
        "updated_at, created_at) VALUES ('lst_np_bp', 'vnd_np_b', 'خيوط قطن', 'خيوط قطن', 1, 'pending', 'fixed', '2.000', 'kg', ?, ?)",
    )
    .bind(NOW - 3_600_000, NOW - 4 * 3_600_000)
    .run();
  /* المورد ج: موثوق منشور — الإيقاف يخفض بلا تنبيه ترقية. */
  await addVendor("vnd_np_c", vendorCIdentityId, "trusted", "none", null);
  await addPublished("lst_np_c1", "vnd_np_c", "منظفات");
  /* المورد د: وثيقة توثيق قيد المراجعة — لقرار التوثيق (الوثيقة قبل
   * المورد: القيد mk_vendor_verified_media_id_fkey يشترط وجودها أولًا). */
  await db
    .prepare(
      "INSERT INTO media_object (id, r2_key, owner_identity_id, purpose, content_type, size_bytes, status, created_at) " +
        "VALUES ('med_np_doc', 'r2/med_np_doc', ?, 'market_vendor_document', 'image/jpeg', 4, 'pending', 1)",
    )
    .bind(vendorDIdentityId)
    .run();
  await addVendor("vnd_np_d", vendorDIdentityId, "new", "pending", "med_np_doc");
});

afterAll(async () => {
  await worker.close();
});

async function openReportIdOf(listingId: string): Promise<number> {
  const db = await rawDb(worker);
  const row = await db
    .prepare("SELECT id FROM mk_report WHERE listing_id = ? AND status = 'open'")
    .bind(listingId)
    .first<{ id: number }>();
  return Number(row!.id);
}

describe("أمر ما قبل الإطلاق — جسر دفع التنبيهات الإدارية (امتداد SYS-02)", () => {
  it("الحمولة من نصوص الكتالوج الحرفية ووجهات marketNotificationTarget نفسها (جدول الأنواع)", () => {
    const moderation = marketPushPayloadOf({
      identityId: "idn_x",
      kind: "moderation_decision",
      params: { decision: "published", title: "خراطيم" },
      listingId: "lst_x",
    });
    expect(moderation).toEqual({
      title: "سوق Micro",
      body: "نُشر إعلانك خراطيم في السوق.",
      url: "/market/listing/lst_x",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "moderation_decision",
        params: { decision: "needs_edit", title: "خراطيم" },
        listingId: "lst_x",
      }).body,
    ).toBe("إعلانك خراطيم يحتاج تعديلاً قبل النشر.");
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "moderation_decision",
        params: { decision: "suspended", title: "خراطيم" },
        listingId: "lst_x",
      }),
    ).toEqual({
      title: "سوق Micro",
      body: "أوقفت الإدارة إعلانك خراطيم. اطّلع على السبب.",
      url: "/market/vendor?tab=paused",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "moderation_decision",
        params: { decision: "rejected", title: "خراطيم" },
        listingId: "lst_x",
      }),
    ).toEqual({
      title: "سوق Micro",
      body: "لم يُقبل إعلانك خراطيم. اطّلع على السبب.",
      url: "/market/vendor?tab=action",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "vendor_file_decision",
        params: { decision: "verified" },
        listingId: null,
      }),
    ).toEqual({
      title: "سوق Micro",
      body: 'وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.',
      url: "/market/vendor",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "vendor_file_decision",
        params: { decision: "rejected" },
        listingId: null,
      }),
    ).toEqual({
      title: "سوق Micro",
      body: "لم يُقبل التوثيق. اطّلع على السبب.",
      url: "/market/vendor?verify=1",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({ identityId: "idn_x", kind: "attention_promotion", params: {}, listingId: null }),
    ).toEqual({
      title: "سوق Micro",
      body: "إعلاناتك الجديدة ستُنشر فوراً.",
      url: "/market/vendor",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "market_report_result",
        params: { listingNo: 41, outcome: "action_taken" },
        listingId: "lst_y",
      }),
    ).toEqual({
      title: "سوق Micro",
      body: "راجعنا بلاغك عن الإعلان 41، واتخذنا إجراءً.",
      url: "/market/listing/lst_y",
      tag: "micro-market",
    });
    expect(
      marketPushPayloadOf({
        identityId: "idn_x",
        kind: "market_report_result",
        params: { listingNo: 7, outcome: "no_violation" },
        listingId: "lst_y",
      }).body,
    ).toBe("راجعنا بلاغك عن الإعلان 7، ولم نجد مخالفة.");
  });

  it("قرار البلاغ no_violation: جسر المبلّغ وترقية الثقة معًا — والإعادة 409 بلا جسر جديد", async () => {
    const db = await rawDb(worker);
    const reportId = await openReportIdOf("lst_np_a1");
    const listingNoRow = await db
      .prepare("SELECT listing_no FROM mk_listing WHERE id = 'lst_np_a1'")
      .first<{ listing_no: number }>();
    const notices: MarketPushNotice[] = [];
    const outcome = await decideReport(db, reportId, "no_violation", null, "idn_np_admin", NOW, notice =>
      notices.push(notice),
    );
    expect(outcome.trust).toBe("trusted");
    /* جسران في قرار واحد: ترقية الثقة (بعد المعاملة) ثم تنبيه المبلّغ. */
    expect(notices).toHaveLength(2);
    expect(notices[0]).toEqual({
      identityId: vendorAIdentityId,
      kind: "attention_promotion",
      params: {},
      listingId: null,
    });
    expect(notices[1]).toEqual({
      identityId: reporterIdentityId,
      kind: "market_report_result",
      params: { listingNo: Number(listingNoRow!.listing_no), outcome: "no_violation" },
      listingId: "lst_np_a1",
    });
    const reportPayload = marketPushPayloadOf(notices[1]!);
    expect(reportPayload.body).toBe(
      `راجعنا بلاغك عن الإعلان ${Number(listingNoRow!.listing_no)}، ولم نجد مخالفة.`,
    );
    expect(reportPayload.url).toBe("/market/listing/lst_np_a1");
    /* idempotent: البلاغ المحسوم ← 409 ولا جسر جديد. */
    const before = notices.length;
    await expect(
      decideReport(db, reportId, "action_taken", null, "idn_np_admin", NOW + 1, notice =>
        notices.push(notice),
      ),
    ).rejects.toBeInstanceOf(HttpError);
    expect(notices.length).toBe(before);
  });

  it("قرار البلاغ action_taken: تنبيه المبلّغ وحده — الخفض بلا جسر ترقية", async () => {
    const db = await rawDb(worker);
    const reportId = await openReportIdOf("lst_np_f1");
    const notices: MarketPushNotice[] = [];
    const outcome = await decideReport(
      db,
      reportId,
      "action_taken",
      "سبب موثق",
      "idn_np_admin",
      NOW,
      notice => notices.push(notice),
    );
    expect(outcome.trust).toBe("new");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toEqual({
      identityId: reporterIdentityId,
      kind: "market_report_result",
      params: {
        listingNo: Number(
          (await db
            .prepare("SELECT listing_no FROM mk_listing WHERE id = 'lst_np_f1'")
            .first<{ listing_no: number }>())!.listing_no,
        ),
        outcome: "action_taken",
      },
      listingId: "lst_np_f1",
    });
    expect(marketPushPayloadOf(notices[0]!).body).toContain("واتخذنا إجراءً.");
  });

  it("قبول الإدارة: جسر قرار النشر ثم جسر ترقية الثقة عند المقبولة الثالثة", async () => {
    const db = await rawDb(worker);
    const notices: MarketPushNotice[] = [];
    const result = await decideListing(
      db,
      "lst_np_bp",
      { decision: "accept", reason: null, phoneVerified: false, updatedAt: null },
      "idn_np_admin",
      NOW,
      () => "lsc_np_1",
      notice => notices.push(notice),
    );
    expect(result.status).toBe("published");
    expect(result.trust).toBe("trusted");
    expect(notices).toHaveLength(2);
    expect(notices[0]).toEqual({
      identityId: vendorBIdentityId,
      kind: "moderation_decision",
      params: { decision: "published", title: "خيوط قطن" },
      listingId: "lst_np_bp",
    });
    expect(marketPushPayloadOf(notices[0]!).body).toBe("نُشر إعلانك خيوط قطن في السوق.");
    expect(notices[1]).toEqual({
      identityId: vendorBIdentityId,
      kind: "attention_promotion",
      params: {},
      listingId: null,
    });
  });

  it("الإيقاف الإداري: جسر التنبيه وحده — الخفض إلى «جديد» بلا جسر ترقية", async () => {
    const db = await rawDb(worker);
    const notices: MarketPushNotice[] = [];
    const result = await suspendListing(db, "lst_np_c1", "مخالفة موثقة", NOW, notice => notices.push(notice));
    expect(result.status).toBe("admin_suspended");
    expect(result.trust).toBe("new");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toEqual({
      identityId: vendorCIdentityId,
      kind: "moderation_decision",
      params: { decision: "suspended", title: "منظفات" },
      listingId: "lst_np_c1",
    });
    const payload = marketPushPayloadOf(notices[0]!);
    expect(payload.body).toBe("أوقفت الإدارة إعلانك منظفات. اطّلع على السبب.");
    expect(payload.url).toBe("/market/vendor?tab=paused");
  });

  it("قرار التوثيق verify: جسر نص 9.1 الموثّق بوجهة المورد", async () => {
    const db = await rawDb(worker);
    const notices: MarketPushNotice[] = [];
    const result = await decideVendorVerification(db, "vnd_np_d", "verify", null, NOW, notice =>
      notices.push(notice),
    );
    expect(result.status).toBe("verified");
    expect(result.notified).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toEqual({
      identityId: vendorDIdentityId,
      kind: "vendor_file_decision",
      params: { decision: "verified" },
      listingId: null,
    });
    expect(marketPushPayloadOf(notices[0]!).body).toBe('وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.');
  });

  it("recomputeTrust بلا تغيير: لا جسر إطلاقًا (موثوق مستقر)", async () => {
    const db = await rawDb(worker);
    const notices: MarketPushNotice[] = [];
    const stable = await recomputeTrust(db, "vnd_np_b", NOW + 1, {}, notice => notices.push(notice));
    expect(stable.promoted).toBe(false);
    expect(stable.trustLevel).toBe("trusted");
    expect(notices).toHaveLength(0);
  });
});
