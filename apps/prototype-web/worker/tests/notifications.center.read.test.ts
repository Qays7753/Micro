/**
 * ش2 — «مقروء» في مصدره (أمر مركز إشعارات واحد 29/12/2026، بند ش2):
 * POST api/notifications/center/read على العامل الحقيقي — شكلان:
 * items (1..100 زوج {source, id}) وupTo (createdAt لأحدث صف ظهر — يعلّم
 * كل ما هو بعمره أو أقدم في الجدولين ولو لم تُحمَّل صفحاته، وما وصل
 * بعده يبقى غير مقروء). الكتابة في الجدولين داخل معاملة واحدة لصفوف
 * الطالب وحدها، وتكرارها لا يغيّر read_at الأول، والجواب يعيد العددين
 * الجديدين. تعليم صف سوق لا يلمس صف توصيل بالرقم نفسه، ومعرّف حساب
 * آخر لا يتغير، وحساب الإدارة: items على السوق يبقى رفض
 * refuseAdminBusinessAction نفسه، وupTo منه يعلّم network وحدها.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

const T0 = 1_800_000_000_000;
const MIN = 60_000;

interface CenterCounts {
  unreadCount: number;
  needsActionCount: number;
}

let worker: WorkerInstance;
let userCookie: string;
let otherCookie: string;
let adminCookie: string;

beforeAll(async () => {
  worker = await startWorker();
  userCookie = (await signInAs(worker, { sub: "ncr-user", email: "ncr-user@example.test" })).cookieHeader;
  otherCookie = (await signInAs(worker, { sub: "ncr-other", email: "ncr-other@example.test" })).cookieHeader;
  adminCookie = (await signInAs(worker, { sub: "ncr-admin", email: "ncr-admin@example.test" })).cookieHeader;
  const db = await rawDb(worker);
  /* الإدارة: عضوية admin نشطة (حارس refuseAdminBusinessAction يرصدها). */
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'ncr-admin@example.test'",
    )
    .run();
  /* إشعار الدخول من جهاز جديد يكتبه تسجيل الدخول — يُحذف للحساسية. */
  await db
    .prepare(
      "DELETE FROM network_notification WHERE type = 'security_new_device_signin' AND identity_id IN " +
        "(SELECT id FROM network_identity WHERE email LIKE 'ncr-%@example.test')",
    )
    .run();
});

/** صف سوق غير مقروء — يعيد معرّفه (بالاستعلام بمفتاح dedupe فريد —
 * إدخال INSERT…RETURNING لا يعيد صفاً عبر محول D1 هذا). */
async function seedMarketRow(email: string, at: number, read = false): Promise<number> {
  const db = await rawDb(worker);
  const key = `ncr-mk:${email}:${at}:${Math.random().toString(36).slice(2, 10)}`;
  await db
    .prepare(
      "INSERT INTO mk_notification (identity_id, kind, params, listing_id, read_at, created_at, dedupe_key) " +
        "VALUES ((SELECT id FROM network_identity WHERE email = ?), 'listing_expired', NULL, NULL, ?, ?, ?)",
    )
    .bind(email, read ? at + 1 : null, at, key)
    .run();
  const row = await db
    .prepare("SELECT id FROM mk_notification WHERE dedupe_key = ?")
    .bind(key)
    .first<{ id: number }>();
  return Number(row!.id);
}

/** صف network غير مقروء — يعيد معرّفه (بالاستعلام بمفتاح idempotency فريد). */
async function seedNetworkRow(
  email: string,
  at: number,
  read = false,
  type = "dv2_d_new_request",
): Promise<number> {
  const db = await rawDb(worker);
  const key = `ncr:${email}:${at}:${Math.random().toString(36).slice(2, 10)}`;
  await db
    .prepare(
      "INSERT INTO network_notification (identity_id, type, target_path, payload_json, read_at, created_at, idempotency_key) " +
        "VALUES ((SELECT id FROM network_identity WHERE email = ?), ?, '/v2/driver/requests', NULL, ?, ?, ?)",
    )
    .bind(email, type, read ? at + 1 : null, at, key)
    .run();
  const row = await db
    .prepare("SELECT id FROM network_notification WHERE idempotency_key = ?")
    .bind(key)
    .first<{ id: number }>();
  return Number(row!.id);
}

async function readAtOf(
  table: "mk_notification" | "network_notification",
  id: number,
): Promise<number | null> {
  const db = await rawDb(worker);
  const row = await db
    .prepare(`SELECT read_at FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ read_at: number | null }>();
  return row?.read_at === null || row?.read_at === undefined ? null : Number(row.read_at);
}

describe("ش2 — «مقروء» في مصدره: POST api/notifications/center/read", () => {
  it("تعليم صف سوق بالمعرّف لا يلمس صف توصيل بالرقم نفسه، ومعرّف حساب آخر لا يتغير، والتكرار لا يغيّر read_at الأول، والجواب يعيد العددين", async () => {
    const marketId = await seedMarketRow("ncr-user@example.test", T0 - MIN);
    const networkSameNumber = await seedNetworkRow("ncr-user@example.test", T0 - 2 * MIN);
    /* الرقم نفسه على حساب آخر — لا يتغير بتعليم الطالب. */
    const otherSameNumber = await seedNetworkRow("ncr-other@example.test", T0 - 3 * MIN);

    const first = await apiPost(worker, userCookie, "/api/notifications/center/read", {
      items: [{ source: "market", id: marketId }],
    });
    expect(first.status).toBe(200);
    const counts = (await first.json()) as CenterCounts;
    expect(await readAtOf("mk_notification", marketId)).not.toBeNull();
    /* الرقم نفسه في الجدول الآخر — لم يُلمس. */
    expect(await readAtOf("network_notification", networkSameNumber)).toBeNull();
    /* حساب آخر — لا يتغير. */
    expect(await readAtOf("network_notification", otherSameNumber)).toBeNull();
    /* الجواب: العدّان الجديدان للطالب — سوقه صار صفر غير مقروء وnetwork صفر أيضاً؟
     * network صفه ما زال غير مقروء (الرقم نفسه لم يُلمس) — العدد الكلي 1. */
    const countsNow = (await (
      await apiGet(worker, userCookie, "/api/notifications/center/counts")
    ).json()) as CenterCounts;
    expect(counts).toEqual(countsNow);
    expect(counts.unreadCount).toBe(1);

    /* التكرار لا يغيّر read_at الأول. */
    const firstReadAt = await readAtOf("mk_notification", marketId);
    const repeat = await apiPost(worker, userCookie, "/api/notifications/center/read", {
      items: [{ source: "market", id: marketId }],
    });
    expect(repeat.status).toBe(200);
    expect(await readAtOf("mk_notification", marketId)).toBe(firstReadAt);
  });

  it("items عبر الجدولين في معاملة واحدة — زوجا market وnetwork يُعلَّمان معاً", async () => {
    const marketId = await seedMarketRow("ncr-user@example.test", T0 - 4 * MIN);
    const networkId = await seedNetworkRow("ncr-user@example.test", T0 - 5 * MIN);
    const res = await apiPost(worker, userCookie, "/api/notifications/center/read", {
      items: [
        { source: "market", id: marketId },
        { source: "network", id: networkId },
      ],
    });
    expect(res.status).toBe(200);
    expect(await readAtOf("mk_notification", marketId)).not.toBeNull();
    expect(await readAtOf("network_notification", networkId)).not.toBeNull();
  });

  it("upTo يعلّم ما هو بعمره أو أقدم في الجدولين ولو لم تُحمَّل صفحاته، وما وصل بعده يبقى غير مقروء", async () => {
    /* أقدم من upTo في الجدولين + على الحد نفسه + بعده. */
    const marketOld = await seedMarketRow("ncr-user@example.test", T0 - 10 * MIN);
    const networkOld = await seedNetworkRow("ncr-user@example.test", T0 - 10 * MIN);
    const marketEdge = await seedMarketRow("ncr-user@example.test", T0 - 7 * MIN);
    const marketNewer = await seedMarketRow("ncr-user@example.test", T0 - 6 * MIN);
    const networkNewer = await seedNetworkRow(
      "ncr-user@example.test",
      T0 - 6 * MIN,
      false,
      "dv2_o_rate_reminder",
    );

    const res = await apiPost(worker, userCookie, "/api/notifications/center/read", { upTo: T0 - 7 * MIN });
    expect(res.status).toBe(200);
    expect(await readAtOf("mk_notification", marketOld)).not.toBeNull();
    expect(await readAtOf("network_notification", networkOld)).not.toBeNull();
    expect(await readAtOf("mk_notification", marketEdge)).not.toBeNull();
    /* ما وصل بعد upTo يبقى غير مقروء. */
    expect(await readAtOf("mk_notification", marketNewer)).toBeNull();
    expect(await readAtOf("network_notification", networkNewer)).toBeNull();

    /* الجواب: العدّان الجديدان — غير المقروء للطالب: صفاه الباقيان بعد upTo
     * (السوق T0-6MIN وnetwork T0-6MIN) زائد صف network غير المقروء الباقي
     * من اختبار التعليم بالمعرّف (أحدث من upTo فلم يُلمس) = 3. */
    const counts = (await res.json()) as CenterCounts;
    const countsNow = (await (
      await apiGet(worker, userCookie, "/api/notifications/center/counts")
    ).json()) as CenterCounts;
    expect(counts).toEqual(countsNow);
    expect(counts.unreadCount).toBe(3);
    /* «يتطلب إجراءك»: dv2_o_rate_reminder غير المقروء — مع dv2_o_rate_reminder الجديد في المجموعة. */
    expect(counts.needsActionCount).toBe(1);
  });

  it("upTo يعلّم صفحات لم تُحمَّل — 70 صفاً يمسحها نداء واحد بلا تحميل", async () => {
    const pageEmail = "ncr-page@example.test";
    const pageCookie = (await signInAs(worker, { sub: "ncr-page", email: pageEmail })).cookieHeader;
    for (let i = 0; i < 70; i += 1) {
      if (i % 2 === 0) await seedMarketRow(pageEmail, T0 - 500 * MIN - i * MIN);
      else await seedNetworkRow(pageEmail, T0 - 500 * MIN - i * MIN);
    }
    const res = await apiPost(worker, pageCookie, "/api/notifications/center/read", { upTo: T0 });
    expect(res.status).toBe(200);
    const counts = (await res.json()) as CenterCounts;
    expect(counts.unreadCount).toBe(0);
    expect(counts.needsActionCount).toBe(0);
  });

  it("حساب الإدارة: items على السوق يبقى رفض refuseAdminBusinessAction نفسه مع سطر التدقيق، وupTo منه يعلّم network وحدها", async () => {
    const marketId = await seedMarketRow("ncr-admin@example.test", T0 - 20 * MIN);
    const networkId = await seedNetworkRow("ncr-admin@example.test", T0 - 21 * MIN);

    const refused = await apiPost(worker, adminCookie, "/api/notifications/center/read", {
      items: [{ source: "market", id: marketId }],
    });
    expect(refused.status).toBe(403);
    const body = (await refused.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("admin_account_no_business");
    expect(await readAtOf("mk_notification", marketId)).toBeNull();

    /* upTo من الإدارة: يعلّم network وحدها — السوق يبقى كما هو. */
    const adminUpTo = await apiPost(worker, adminCookie, "/api/notifications/center/read", {
      upTo: T0 - 20 * MIN,
    });
    expect(adminUpTo.status).toBe(200);
    expect(await readAtOf("network_notification", networkId)).not.toBeNull();
    expect(await readAtOf("mk_notification", marketId)).toBeNull();
  });

  it("حساب الإدارة: items على network وحدها يعلّمها كما يفعل اليوم", async () => {
    const networkId = await seedNetworkRow("ncr-admin@example.test", T0 - 22 * MIN);
    const res = await apiPost(worker, adminCookie, "/api/notifications/center/read", {
      items: [{ source: "network", id: networkId }],
    });
    expect(res.status).toBe(200);
    expect(await readAtOf("network_notification", networkId)).not.toBeNull();
  });

  it("رفض الشكل الفاسد: 400 — لا عناصر ولا 101 ولا مصدر فاسد ولا الشكلان معاً ولا ولا شكل", async () => {
    const bad: unknown[] = [
      {},
      { items: [] },
      { items: Array.from({ length: 101 }, (_, i) => ({ source: "network", id: i + 1 })) },
      { items: [{ source: "other", id: 1 }] },
      { items: [{ source: "network", id: 0 }] },
      { items: [{ source: "network" }] },
      { items: [{ id: 1 }] },
      { upTo: -1 },
      { upTo: "not-a-number" },
      { items: [{ source: "network", id: 1 }], upTo: T0 },
    ];
    for (const body of bad) {
      const res = await apiPost(worker, userCookie, "/api/notifications/center/read", body as never);
      expect(res.status).toBe(400);
    }
  });
});
