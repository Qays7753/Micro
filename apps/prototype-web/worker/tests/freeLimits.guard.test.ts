/**
 * أمر «حدود الخطة المجانية» (البند 7): حارس عدد الاستعلامات.
 *
 * كل نقطة رئيسية لها عدد استعلامات مسجَّل في freeLimits.queryBaseline.json
 * (يُعدّ على سلك PostgreSQL — Query/Bind — لا بالوقت، فلا يسقط عشوائيًا).
 * زاد عدد استعلامات نقطة على رقمها فشل الحارس: كل استعلام يعني ذهابًا
 * وإيابًا إلى القاعدة، ويُحسب من حد Hyperdrive المجاني (100,000 استعلام
 * في اليوم) ويوقظ Neon. نقص العدد؟ يُنزل الرقم المسجَّل إلى العدد الجديد.
 *
 * الأرقام المسجَّلة لا تعتمد على حجم المشروع (عدد الاستعلامات لكل طلب لا
 * بعدد الصفوف)، فالبذرة صغيرة ومحدَّدة. العدّ على العدد الثابت لكل نداء
 * (countSteady: أقل عدد في ثلاث نداءات) لأن حدّ المعدّل ينظّف نوافذه
 * القديمة باحتمال 2% بلا انتظار فيظهر استعلام إضافي عرضًا — لا يُعدّ
 * ارتدادًا، وكل زيادة دائمة تُحسب.
 */
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, fileDatabaseUrl, signInAs } from "./harness.ts";
import { startCountedWorker, type CountedWorker } from "./freeLimits.helpers.ts";
import { seedProject } from "../../scripts/perf/seedPerf.ts";

const baselinePath = path.join(import.meta.dirname, "freeLimits.queryBaseline.json");
const TODAY = "2027-01-02";

interface Baseline {
  queries: Record<string, number>;
}

describe("free-limits: main endpoints never exceed their recorded query count", () => {
  let counted: CountedWorker;
  let cookieHeader: string;
  let ids: { saleId: string; lineId: string; payableId: string; operationId: string; productId: string };

  beforeAll(async () => {
    counted = await startCountedWorker();
    const session = await signInAs(counted.worker, {
      sub: "free-limits-guard",
      email: "free-limits-guard@example.com",
    });
    cookieHeader = session.cookieHeader;
    const sql = (await import("postgres")).default(await fileDatabaseUrl(), { max: 1, onnotice: () => {} });
    try {
      const result = await seedProject(sql, {
        projectId: crypto.randomUUID(),
        owner: "free-limits-guard-owner",
        size: "small",
        today: TODAY,
        target: 60,
      });
      const openSale =
        await sql`select id from sale where project_id = ${result.projectId} and cancelled_on is null order by registered_on desc limit 1`;
      const line =
        await sql`select l.id from balance_line l join operation o on o.id = l.origin_operation_id where l.project_id = ${result.projectId} and l.direction = 'to_me' order by o.created_at desc limit 1`;
      const payable =
        await sql`select l.id from balance_line l join operation o on o.id = l.origin_operation_id where l.project_id = ${result.projectId} and l.direction = 'by_me' order by o.created_at desc limit 1`;
      const operation =
        await sql`select id from operation where project_id = ${result.projectId} and kind = 'OP-EXPENSE' order by created_at desc limit 1`;
      const product =
        await sql`select id from product where project_id = ${result.projectId} order by created_at desc limit 1`;
      ids = {
        saleId: String(openSale[0]!.id),
        lineId: String(line[0]!.id),
        payableId: String(payable[0]!.id),
        operationId: String(operation[0]!.id),
        productId: String(product[0]!.id),
      };
      // The seeded project belongs to a synthetic owner id; the signed-in
      // account must own it for the routes to accept it (R-24).
      const identity = await sql`select id from network_identity where email = ${session.identityEmail}`;
      await sql`update project set owner_account_id = ${String(identity[0]!.id)} where id = ${result.projectId}`;
    } finally {
      await sql.end();
    }
  });

  afterAll(async () => {
    await counted.close();
  });

  const endpoints: Array<[string, () => Promise<unknown>]> = [
    ["GET /api/health", () => apiGet(counted.worker, null, "/api/health")],
    ["GET /api/auth/session", () => apiGet(counted.worker, cookieHeader, "/api/auth/session")],
    ["GET /api/manage-v2/project", () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/project")],
    [
      "GET /api/manage-v2/figures",
      () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/figures?period=month"),
    ],
    ["GET /api/manage-v2/sale-rows", () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/sale-rows")],
    ["GET /api/manage-v2/activity", () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/activity")],
    [
      "GET /api/manage-v2/recent-activity",
      () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/recent-activity"),
    ],
    [
      "GET /api/manage-v2/payment-dates",
      () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/payment-dates"),
    ],
    [
      "GET /api/manage-v2/reconciliations",
      () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/reconciliations"),
    ],
    ["GET /api/manage-v2/products", () => apiGet(counted.worker, cookieHeader, "/api/manage-v2/products")],
    [
      "GET /api/notifications/center/counts",
      () => apiGet(counted.worker, cookieHeader, "/api/notifications/center/counts"),
    ],
    [
      "GET /api/notifications/center",
      () => apiGet(counted.worker, cookieHeader, "/api/notifications/center"),
    ],
    ["GET /api/ask/names", () => apiGet(counted.worker, cookieHeader, "/api/ask/names")],
    ["GET /api/market/v2/home", () => apiGet(counted.worker, cookieHeader, "/api/market/v2/home")],
    ["GET /api/market/v2/listings", () => apiGet(counted.worker, cookieHeader, "/api/market/v2/listings")],
    [
      "POST /api/manage-v2/absence-detect",
      () => apiPost(counted.worker, cookieHeader, "/api/manage-v2/absence-detect", {}),
    ],
    [
      "POST /api/manage-v2/collect-context",
      () => apiPost(counted.worker, cookieHeader, "/api/manage-v2/collect-context", { direction: "to_me" }),
    ],
  ];

  it("has a baseline entry for every guarded endpoint", () => {
    const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Baseline;
    const detailReads = [
      "GET /api/manage-v2/activity/:id",
      "GET /api/manage-v2/sale/:id",
      "GET /api/manage-v2/line/:id",
    ];
    expect(Object.keys(baseline.queries).sort()).toEqual(
      [...endpoints.map(([name]) => name), ...detailReads].sort(),
    );
  });

  for (const [name, run] of endpoints) {
    it(`${name} runs at most its recorded queries`, async () => {
      const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Baseline;
      await run(); // warm-up (the first call may compile plans)
      const { queries, result } = await counted.countSteady(run);
      const status = (result as Response).status;
      expect(status).toBeLessThan(400);
      if (process.env.FREE_LIMITS_PRINT === "1")
        appendFileSync("/tmp/free-limits-baseline.txt", `QUERY_BASELINE ${name} ${queries}\n`);
      expect(
        queries,
        `${name} ran ${queries} queries; the recorded number is ${baseline.queries[name]}. ` +
          "Fewer is welcome: lower the baseline. More needs a reason and a new measurement.",
      ).toBeLessThanOrEqual(baseline.queries[name]!);
    });
  }

  it("one detail read per kind is bounded too", async () => {
    const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Baseline;
    const reads: Array<[string, string]> = [
      ["GET /api/manage-v2/activity/:id", `/api/manage-v2/activity/${ids.operationId}`],
      ["GET /api/manage-v2/sale/:id", `/api/manage-v2/sale/${ids.saleId}`],
      ["GET /api/manage-v2/line/:id", `/api/manage-v2/line/${ids.lineId}`],
    ];
    for (const [name, pathAndQuery] of reads) {
      await apiGet(counted.worker, cookieHeader, pathAndQuery);
      const { queries, result } = await counted.countSteady(() =>
        apiGet(counted.worker, cookieHeader, pathAndQuery),
      );
      expect((result as Response).status).toBe(200);
      if (process.env.FREE_LIMITS_PRINT === "1")
        appendFileSync("/tmp/free-limits-baseline.txt", `QUERY_BASELINE ${name} ${queries}\n`);
      expect(queries, `${name} ran ${queries} queries`).toBeLessThanOrEqual(baseline.queries[name]!);
    }
    void ids.payableId;
    void ids.productId;
  });
});
