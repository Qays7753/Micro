/**
 * سوق-78 (أمر phase4-final): إنشاء القسم والخاصية بمعاملات مقفلة —
 * طلبا إنشاء متزامنان ينجحان بمعرّفين مختلفين (لا سباق MAX(id)+1)،
 * والقسم الفرعي يرث kind من قسمه الرئيسي دائماً.
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";

let worker: WorkerInstance;
let adminCookie = "";

beforeAll(async () => {
  worker = await startWorker();
  adminCookie = (await signInAs(worker, { sub: "mkt78-admin", email: "mkt78-admin@example.test" }))
    .cookieHeader;
  const db = await rawDb(worker);
  await db
    .prepare(
      "INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at) " +
        "SELECT id, 'admin', 'active', 'test', 1 FROM network_identity WHERE email = 'mkt78-admin@example.test'",
    )
    .run();
});

afterAll(async () => {
  await worker.close();
});

describe("سوق-78 — إنشاء الأقسام والخصائص بمعاملة وقفل استشاري", () => {
  it("طلبا إنشاء قسم متزامنان ينجحان بمعرّفين مختلفين، والفرع يرث kind رئيسيه دائماً", async () => {
    /* رئيسي خدمات — الوراثة تُختبر تحته. */
    const serviceMain = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم خدمات سوق-78",
      nameShort: "خدمات 78",
      kind: "service",
      sort: 1,
    });
    expect(serviceMain.status).toBe(200);
    const mainId = ((await serviceMain.json()) as { id: number }).id;

    /* طلبان متزامنان (Promise.all) — القفل الاستشاري يسلّسلهما فلا
     * يتزاحمان على MAX(id)+1: معرّفان مختلفان ونجاح الاثنين. */
    const subPayload = (name: string, kind?: string) => ({
      parentId: mainId,
      nameFull: name,
      ...(kind === undefined ? {} : { kind }),
    });
    const [subA, subB] = await Promise.all([
      apiPost(worker, adminCookie, "/api/admin/market-v2/categories", subPayload("فرع خدمات أ", "product")),
      apiPost(worker, adminCookie, "/api/admin/market-v2/categories", subPayload("فرع خدمات ب")),
    ]);
    expect(subA.status).toBe(200);
    expect(subB.status).toBe(200);
    const subABody = (await subA.json()) as { id: number; kind: string | null };
    const subBBody = (await subB.json()) as { id: number; kind: string | null };
    expect(subABody.id).not.toBe(subBBody.id);

    /* الوراثة: كلا الفرعين service — حتى من أرسل kind آخر (يُتجاهل). */
    expect(subABody.kind).toBe("service");
    expect(subBBody.kind).toBe("service");

    /* المباشرة في القاعدة كذلك — لا انحراف عن الشجرة. */
    const db = await rawDb(worker);
    const rows = (
      await db
        .prepare("SELECT id, kind FROM mk_category WHERE parent_id = ? ORDER BY id")
        .bind(mainId)
        .all<{ id: number; kind: string | null }>()
    ).results;
    expect(rows.map(row => row.kind)).toEqual(["service", "service"]);
    expect(new Set(rows.map(row => row.id)).size).toBe(2);
  });

  it("طلبا إنشاء خاصية متزامنان على القسم نفسه ينجحان بمعرّفين مختلفين", async () => {
    const main = await apiPost(worker, adminCookie, "/api/admin/market-v2/categories", {
      nameFull: "قسم خصائص سوق-78",
      kind: "product",
      sort: 2,
    });
    expect(main.status).toBe(200);
    const mainId = ((await main.json()) as { id: number }).id;

    const [propA, propB] = await Promise.all([
      apiPost(worker, adminCookie, `/api/admin/market-v2/categories/${mainId}/properties`, {
        name: "اللون",
        values: ["أحمر", "أزرق"],
      }),
      apiPost(worker, adminCookie, `/api/admin/market-v2/categories/${mainId}/properties`, {
        name: "المقاس",
        values: ["كبير", "صغير"],
      }),
    ]);
    expect(propA.status).toBe(200);
    expect(propB.status).toBe(200);
    const propAId = ((await propA.json()) as { propertyId: number }).propertyId;
    const propBId = ((await propB.json()) as { propertyId: number }).propertyId;
    expect(propAId).not.toBe(propBId);

    /* القيم الأربع موجودة بمعرّفات مختلفة (لا تصادم MAX(id)+1). */
    const db = await rawDb(worker);
    const values = (
      await db
        .prepare("SELECT id, property_id FROM mk_property_value WHERE property_id IN (?, ?) ORDER BY id")
        .bind(propAId, propBId)
        .all<{ id: number; property_id: number }>()
    ).results;
    expect(values).toHaveLength(4);
    expect(new Set(values.map(row => row.id)).size).toBe(4);
  });
});
