/**
 * M-09 (أمر حماية البيانات والتوصيل 26/12/2026): خطوات غير مترابطة عند
 * الكتابة — القبول حرفياً:
 *  - createPersonalWorkspace: الإدراجان (المساحة + العضوية) معاً في batch
 *    واحد (معاملة واحدة — لا مساحة بلا صاحب إذا فشل الثاني)، وتكرار القيد
 *    وحده (PostgreSQL 23505) هو 409 one_project_per_account — أي عطل آخر
 *    يظهر كما هو ولا يُدّعى أن للمستخدم مشروعاً (خلق متوازٍ: فائز واحد
 *    وخاسر 409 صادقة).
 *  - cancelSupplierDraft/cancelDriverDraft: معاملة واحدة تقفل صف المورد/
 *    السائق FOR UPDATE وتعيد فحص المسودة ثم تحذف وتكتب التدقيق داخلها —
 *    إفشال أي خطوة عمداً يترك البيانات كما كانت (لا حذف ناقص).
 *  - «نشر إعلان أثناء إلغاء المسودة لا يؤدي إلى حذفه»: سباق حقيقي مقفل —
 *    معاملة تنشر الإعلان وتحتجز قفل المورد، والإلغاء محجوز خلفها؛ عند
 *    فتح القفل يرى الإلغاء المورد حياً فيُرفض 409 والمورد وإعلانه باقيان.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

describe("M-09 — createPersonalWorkspace: إدراجان مترابطان وخطأ تكرار صادق", () => {
  it("فشل الإدراج الثاني يرجع المساحة أيضاً (batch واحدة) — والخطأ يظهر كما هو لا 409 كاذبة", async () => {
    const session = await signInAs(worker, { sub: "m09-ws-fail", email: "m09-ws-fail@example.test" });
    const db = await rawDb(worker);
    /* مشغّل يفشل إدراج العضوية (الخطوة الثانية) — المساحة يجب أن ترجع
     * معها: لا مساحة بلا صاحب أبداً. */
    await db
      .prepare(
        "CREATE FUNCTION m09_ws_fail() RETURNS trigger AS $fn$ BEGIN RAISE EXCEPTION 'designed member failure'; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    await db
      .prepare(
        "CREATE TRIGGER m09_ws_fail_trigger BEFORE INSERT ON workspace_member FOR EACH ROW EXECUTE FUNCTION m09_ws_fail()",
      )
      .run();
    let failed: Response;
    try {
      failed = await apiPost(worker, session.cookieHeader, "/api/workspaces", { displayName: "مساحة الفشل" });
    } finally {
      await db.prepare("DROP TRIGGER IF EXISTS m09_ws_fail_trigger ON workspace_member").run();
      await db.prepare("DROP FUNCTION IF EXISTS m09_ws_fail()").run();
    }
    /* M-09: العطل ليس تكرار قيد — يظهر كما هو (500) ولا يُدّعى مشروع قائم. */
    expect(failed!.status).toBe(500);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m09-ws-fail@example.test")
      .first<{ id: string }>();
    const orphan = await db
      .prepare("SELECT COUNT(*) AS n FROM workspace WHERE created_by_identity_id = ?")
      .bind(identity!.id)
      .first<{ n: number }>();
    expect(Number(orphan!.n)).toBe(0);
    const member = await db
      .prepare("SELECT COUNT(*) AS n FROM workspace_member WHERE identity_id = ?")
      .bind(identity!.id)
      .first<{ n: number }>();
    expect(Number(member!.n)).toBe(0);
    /* بعد زوال السبب: الإنشاء يعمل — الحارس لم يترك أثراً يمنع البدء. */
    const retry = await apiPost(worker, session.cookieHeader, "/api/workspaces", {
      displayName: "مساحة بعد الفشل",
    });
    expect(retry.status).toBe(201);
  });

  it("خلق متوازٍ لإنشاء المشروع الشخصي: فائز واحد والآخر 409 one_project_per_account (سباق الفهرس الجزئي)", async () => {
    const session = await signInAs(worker, { sub: "m09-ws-race", email: "m09-ws-race@example.test" });
    const create = () =>
      apiPost(worker, session.cookieHeader, "/api/workspaces", { displayName: "مشروع متوازٍ" });
    const [a, b] = await Promise.all([create(), create()]);
    const codes = [a.status, b.status].sort();
    expect(codes).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    const body = (await loser.json()) as { error: { code: string } };
    expect(body.error.code).toBe("one_project_per_account");
    /* مساحة واحدة وعضوية واحدة لا اثنتان — الفائز وحده. */
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m09-ws-race@example.test")
      .first<{ id: string }>();
    const workspaces = await db
      .prepare("SELECT COUNT(*) AS n FROM workspace WHERE created_by_identity_id = ?")
      .bind(identity!.id)
      .first<{ n: number }>();
    expect(Number(workspaces!.n)).toBe(1);
    const memberships = await db
      .prepare("SELECT COUNT(*) AS n FROM workspace_member WHERE identity_id = ? AND role = 'owner'")
      .bind(identity!.id)
      .first<{ n: number }>();
    expect(Number(memberships!.n)).toBe(1);
  });
});

describe("M-09 — إلغاء مسودة المورد: معاملة واحدة، وإفشال خطوة يرجع الكل", () => {
  it("فشل مصمم في منتصف المسح يترك المسودة كاملة بلا حذف ناقص ولا تدقيق", async () => {
    const session = await signInAs(worker, { sub: "m09-sup-fail", email: "m09-sup-fail@example.test" });
    const cookie = session.cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m09-sup-fail@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_m09_fail', ?, 'مورد مسودة فشل', 'shop', 't1', 'none', 'new', 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1) ON CONFLICT (id) DO NOTHING",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
          "VALUES ('lst_m09_fail', 'vnd_m09_fail', 'مسودة فشل', 'مسودة فشل', 1, 'draft', 'fixed', '0.900', 'حبة', 1, 1)",
      )
      .run();
    /* مشغّل يفشل مسح mk_vendor (آخر الخطوات) — كل ما حُذف قبله يرجع. */
    await db
      .prepare(
        "CREATE FUNCTION m09_v_fail() RETURNS trigger AS $fn$ BEGIN RAISE EXCEPTION 'designed vendor delete failure'; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    await db
      .prepare(
        "CREATE TRIGGER m09_v_fail_trigger BEFORE DELETE ON mk_vendor FOR EACH ROW EXECUTE FUNCTION m09_v_fail()",
      )
      .run();
    let failed: Response;
    try {
      failed = await apiPost(worker, cookie, "/api/account/roles/supplier/cancel-draft", {});
    } finally {
      await db.prepare("DROP TRIGGER IF EXISTS m09_v_fail_trigger ON mk_vendor").run();
      await db.prepare("DROP FUNCTION IF EXISTS m09_v_fail()").run();
    }
    expect(failed!.status).toBe(500);
    const listing = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_listing WHERE id = 'lst_m09_fail'")
      .first<{ n: number }>();
    expect(Number(listing!.n)).toBe(1);
    const vendor = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_vendor WHERE id = 'vnd_m09_fail'")
      .first<{ n: number }>();
    expect(Number(vendor!.n)).toBe(1);
    const auditRow = await db
      .prepare("SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_draft_cancelled'")
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(0);
    /* بعد زوال السبب: الإلغاء يكمل (لا أثر للفشل). */
    const retry = await apiPost(worker, cookie, "/api/account/roles/supplier/cancel-draft", {});
    expect(retry.status).toBe(200);
  });

  it("نشر إعلان أثناء إلغاء المسودة لا يؤدي إلى حذفه — قفل حقيقي ورفض 409 والمورد باق", async () => {
    const session = await signInAs(worker, { sub: "m09-sup-race", email: "m09-sup-race@example.test" });
    const cookie = session.cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m09-sup-race@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at) " +
          "VALUES ('vnd_m09_race', ?, 'مورد سباق النشر', 'shop', 't1', 'none', 'new', 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO mk_city (id, name_ar, name_latin, sort) VALUES (1, 'عمان', 'Amman', 1) ON CONFLICT (id) DO NOTHING",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO mk_listing (id, vendor_id, title, title_norm, city_id, status, price_mode, price, unit, updated_at, created_at) " +
          "VALUES ('lst_m09_race', 'vnd_m09_race', 'إعلان ينشر الآن', 'إعلان ينشر الآن', 1, 'draft', 'fixed', '0.900', 'حبة', 1, 1)",
      )
      .run();
    /* معاملة «النشر» تحتجز قفل صف المورد وتنقل الإعلان إلى pending (أثر
     * النشر). إشارة lockConfirmed تُحل بعد تنفيذ جملة التحديث نفسها — فلا
     * يُرسل الإلغاء قبل أخذ القفل فعلاً (سبب تذبذب CI: اتصال معاملة النشر
     * الجديد قد يتأخر على عدّاء بطيء، فيسبق الإلغاء إلى القفل ويعيد 200). */
    let lockConfirmed!: () => void;
    const confirmed = new Promise<void>(resolve => {
      lockConfirmed = resolve;
    });
    let finishPublishing!: () => void;
    const publishGate = new Promise<void>(resolve => {
      finishPublishing = resolve;
    });
    const publishing = withSql(sql =>
      sql.begin(async tx => {
        await tx`SELECT id FROM mk_vendor WHERE id = 'vnd_m09_race' FOR UPDATE`;
        await tx`UPDATE mk_listing SET status = 'pending' WHERE id = 'lst_m09_race'`;
        lockConfirmed();
        /* إبقاء القفل مفتوحاً حتى يظهر الإلغاء منتظراً خلفه في
         * pg_stat_activity — لا مهلة ثابتة تتذبذب مع بطء العدّاء. */
        await publishGate;
      }),
    );
    await confirmed;
    /* الإلغاء الآن فقط — بعد تأكيد القفل والتحديث. */
    const cancelPromise = apiPost(worker, cookie, "/api/account/roles/supplier/cancel-draft", {});
    /* دليل الانتظار الحقيقي: جلسة نشطة محجوبة على قفل صف المورد (جملة
     * FOR UPDATE في مسار الإلغاء) بمهلة قصوى 5 ثوان — ثم يُحرَّر القفل. */
    const deadline = Date.now() + 5_000;
    for (;;) {
      const waiting = await db
        .prepare(
          "SELECT COUNT(*)::int AS n FROM pg_stat_activity " +
            "WHERE pid <> pg_backend_pid() AND state = 'active' AND wait_event_type = 'Lock' " +
            "AND query LIKE '%mk_vendor%' AND query LIKE '%FOR UPDATE%'",
        )
        .first<{ n: number }>();
      if (Number(waiting!.n) > 0) break;
      if (Date.now() > deadline) {
        throw new Error("الإلغاء لم يصل إلى انتظار قفل المورد خلال 5 ثوان — السباق غير مثبت");
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    finishPublishing();
    await publishing;
    const cancel = await cancelPromise;
    /* النشر فتح القفل أولاً: إعادة الفحص داخل القفل ترى المورد حياً → 409،
     * والمورد وإعلانه المنشور باقيان كما هما. */
    expect(cancel.status).toBe(409);
    const vendor = await db
      .prepare("SELECT COUNT(*) AS n FROM mk_vendor WHERE id = 'vnd_m09_race'")
      .first<{ n: number }>();
    expect(Number(vendor!.n)).toBe(1);
    const listing = await db
      .prepare("SELECT status FROM mk_listing WHERE id = 'lst_m09_race'")
      .first<{ status: string }>();
    expect(listing!.status).toBe("pending");
    const auditRow = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM network_audit_event WHERE action = 'supplier_draft_cancelled' AND object_id = 'vnd_m09_race'",
      )
      .first<{ n: number }>();
    expect(Number(auditRow!.n)).toBe(0);
  });
});

describe("M-09 — إلغاء مسودة السائق: معاملة واحدة فوق قفل الصف", () => {
  it("فشل مسح ملف السائق يرجع الأدلة والمركبة كاملة (لا حذف ناقص)", async () => {
    const session = await signInAs(worker, { sub: "m09-drv-fail", email: "m09-drv-fail@example.test" });
    const cookie = session.cookieHeader;
    const db = await rawDb(worker);
    const identity = await db
      .prepare("SELECT id FROM network_identity WHERE email = ?")
      .bind("m09-drv-fail@example.test")
      .first<{ id: string }>();
    await db
      .prepare(
        "INSERT INTO driver_profile (id, identity_id, status, accepting_new, work_copy_json, created_at, updated_at) " +
          "VALUES ('drv_m09_fail', ?, 'draft', 1, '{}', 1, 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO media_object (id, owner_identity_id, r2_key, purpose, content_type, size_bytes, status, created_at) " +
          "VALUES ('media_m09_fail', ?, 'k/m09', 'driver_evidence', 'image/png', 4, 'approved', 1)",
      )
      .bind(identity!.id)
      .run();
    await db
      .prepare(
        "INSERT INTO driver_evidence (id, driver_profile_id, category, media_id, status, created_at, updated_at) " +
          "VALUES ('evd_m09_fail', 'drv_m09_fail', 'identity', 'media_m09_fail', 'pending', 1, 1)",
      )
      .run();
    await db
      .prepare(
        "CREATE FUNCTION m09_d_fail() RETURNS trigger AS $fn$ BEGIN RAISE EXCEPTION 'designed driver delete failure'; END $fn$ LANGUAGE plpgsql",
      )
      .run();
    await db
      .prepare(
        "CREATE TRIGGER m09_d_fail_trigger BEFORE DELETE ON driver_profile FOR EACH ROW EXECUTE FUNCTION m09_d_fail()",
      )
      .run();
    let failed: Response;
    try {
      failed = await apiPost(worker, cookie, "/api/account/roles/driver/cancel-draft", {});
    } finally {
      await db.prepare("DROP TRIGGER IF EXISTS m09_d_fail_trigger ON driver_profile").run();
      await db.prepare("DROP FUNCTION IF EXISTS m09_d_fail()").run();
    }
    expect(failed!.status).toBe(500);
    const evidence = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_evidence WHERE id = 'evd_m09_fail'")
      .first<{ n: number }>();
    expect(Number(evidence!.n)).toBe(1);
    const profile = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_profile WHERE id = 'drv_m09_fail'")
      .first<{ n: number }>();
    expect(Number(profile!.n)).toBe(1);
    const retry = await apiPost(worker, cookie, "/api/account/roles/driver/cancel-draft", {});
    expect(retry.status).toBe(200);
    const gone = await db
      .prepare("SELECT COUNT(*) AS n FROM driver_profile WHERE id = 'drv_m09_fail'")
      .first<{ n: number }>();
    expect(Number(gone!.n)).toBe(0);
  });
});
