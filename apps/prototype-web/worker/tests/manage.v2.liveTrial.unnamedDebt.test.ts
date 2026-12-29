/**
 * ت2 (أمر المالك 28/12/2026 — live-trial-round1): الدين «بدون اسم» لا يُحصَّل
 * من شاشة التحصيل العامة — المستحقات تعرضه والشاشة لا تقترحه وكتابة «بدون
 * اسم» تعطي «لا يوجد مستحق مفتوح بهذا الاسم» (تقرير التجربة الحية، المشكلة 2).
 *
 * القاعدة الملتزمة (نص الأمر): سياق التحصيل يرجع قائمة منفصلة بالسطور
 * المفتوحة بلا اسم في الاتجاه نفسه — lineId ووصف الطلب (أو التاريخ إن لم
 * يكن له طلب) والمتبقي؛ كل دين سطر منفصل بلا جمع، ولا مطابقة نص «بدون
 * اسم» في SQL؛ التحصيل على lineId يسقط دينه وحده والديون المسماة لا تتغير.
 *
 * تعديل الزرع (س1 أمر المالك 29/12/2026 — customer-debt-name): التسليم
 * الذي يترك ديناً على بيع بلا اسم صار مرفوضاً، فالدينان بلا اسم هنا
 * يُزرعان زرعاً مباشراً كبيانات قديمة سابقة للقاعدة (الدين القديم بلا
 * اسم باقٍ ومقبول بنص الأمر) — الميزة المختبرة نفسها لم تتغير.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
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

function request(projectId: string, body: Record<string, unknown>, cookie: string | null) {
  return apiPost(worker, cookie, "/api/manage-v2/collect-context", { projectId, ...body });
}

describe("ت2 (أمر المالك 28/12/2026 — live-trial-round1) — السطور المفتوحة بلا اسم في سياق التحصيل", () => {
  it("دينان بلا اسم: سطران منفصلان بمعرّف كل منهما ووصف طلبه — والتحصيل على أحدهما يسقط دينه وحده", async () => {
    const session = await signInAs(worker, { sub: "t2-unnamed", email: "t2-unnamed@example.test" });
    const setup = await apiPost(worker, session.cookieHeader, "/api/manage-v2/setup", {
      requestId: `t2-setup-${crypto.randomUUID()}`,
      projectName: "مشروع ت2",
      boxes: [{ kind: "cash", opening: { openingFils: 50_000 } }],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;

    /* ثلاثة طلبات مسلَّمة بلا تحصيل: اثنان بلا اسم (دينان منفصلان،
     * مزروعان كبيانات قديمة قبل قاعدة س1) وواحد باسم (بالتسليم النظامي)
     * — لا جمع بين ديون أشخاص بلا اسم في رقم واحد. */
    const makeNamedDebtSale = async (title: string, price: number, customerName: string) => {
      const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
        requestId: `t2-${crypto.randomUUID()}`,
        projectId,
        title,
        lines: [{ description: title, quantityMilli: 1000, unitPriceFils: price }],
        plannedDeliveryOn: "2026-12-28",
        finalPriceFils: price,
        customerName,
      });
      expect(created.status).toBe(200);
      const saleId = ((await created.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
      const delivered = await apiPost(worker, session.cookieHeader, "/api/manage-v2/deliver", {
        requestId: `t2-${crypto.randomUUID()}`,
        projectId,
        saleId,
      });
      expect(delivered.status).toBe(200);
      return saleId;
    };
    /* الدين القديم بلا اسم: إنشاء نظامي للطلب ثم زرع تسليمه وقيمه
     * مباشرة (كأنه حصل قبل قرار 28/12/2026). */
    const makeOldUnnamedDebt = async (sql: postgres.Sql, title: string, price: number) => {
      const created = await apiPost(worker, session.cookieHeader, "/api/manage-v2/sale-create", {
        requestId: `t2-${crypto.randomUUID()}`,
        projectId,
        title,
        lines: [{ description: title, quantityMilli: 1000, unitPriceFils: price }],
        plannedDeliveryOn: "2026-12-28",
        finalPriceFils: price,
      });
      expect(created.status).toBe(200);
      const saleId = ((await created.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
      const lineId = crypto.randomUUID();
      const operationId = crypto.randomUUID();
      const entryId = crypto.randomUUID();
      const createdAt = "2026-12-28T10:00:00.000Z";
      await sql`INSERT INTO operation (id, project_id, kind, effective_on, status, sale_id, balance_line_id,
                                       amount_minor, payload, created_by_account_id, created_at)
                VALUES (${operationId}, ${projectId}, ${"OP-DELIVER"}, ${"2026-12-28"}, ${"active"},
                        ${saleId}, ${lineId}, ${price}, ${"{}"}, ${"seed"}, ${createdAt})`;
      await sql`INSERT INTO balance_line (id, project_id, direction, kind, counterparty_name, origin_on,
                                          sale_id, origin_operation_id)
                VALUES (${lineId}, ${projectId}, ${"to_me"}, ${"sale_remainder"}, ${null},
                        ${"2026-12-28"}, ${saleId}, ${operationId})`;
      await sql`INSERT INTO ledger_entry (id, project_id, operation_id, entry_type, effective_on, created_at)
                VALUES (${entryId}, ${projectId}, ${operationId}, ${"Q5"}, ${"2026-12-28"}, ${createdAt})`;
      await sql`INSERT INTO ledger_posting (id, project_id, entry_id, account, ref_id, rev_kind, delta_minor)
                VALUES (${crypto.randomUUID()}, ${projectId}, ${entryId}, ${"REV"}, ${saleId}, ${"delivery"}, ${price}),
                       (${crypto.randomUUID()}, ${projectId}, ${entryId}, ${"AR"}, ${lineId}, ${null}, ${price})`;
      return saleId;
    };
    const sql = scopedClient(dbUrl);
    try {
      await makeOldUnnamedDebt(sql, "طلاء جدار", 8_000);
      await makeOldUnnamedDebt(sql, "توصيل كيك", 5_000);
      await makeNamedDebtSale("منسف سامي", 3_000, "سامي");

      const response = await request(projectId, { direction: "to_me" }, session.cookieHeader);
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        names: Array<{ name: string; remainingFils: number }>;
        unnamedLines: Array<{
          lineId: string;
          description: string;
          remainingFils: number;
          remainingText: string;
        }>;
      };
      /* الديون المسماة كما كانت: سامي وحده في names. */
      expect(body.names).toEqual([
        { name: "سامي", remainingFils: 3_000, remainingText: "3.000 د", linesCount: 1 },
      ]);
      /* الدينان بلا اسم: سطران منفصلان لا رقماً واحداً — كل بمعرّفه ووصف
       * طلبه وبمتبقيه (الأكثر متبقياً أولاً). */
      expect(body.unnamedLines).toHaveLength(2);
      expect(body.unnamedLines[0]).toMatchObject({
        description: "طلاء جدار",
        remainingFils: 8_000,
        remainingText: "8.000 د",
      });
      expect(body.unnamedLines[1]).toMatchObject({
        description: "توصيل كيك",
        remainingFils: 5_000,
        remainingText: "5.000 د",
      });
      expect(body.unnamedLines[0]!.lineId).not.toBe(body.unnamedLines[1]!.lineId);

      /* التحصيل على خط الأول وحده يسقط دينه وحده: الثاني وسامي كما هما. */
      const collect = await apiPost(worker, session.cookieHeader, "/api/manage-v2/collect", {
        requestId: `t2-${crypto.randomUUID()}`,
        projectId,
        amountFils: 8_000,
        box: "cash",
        balanceLineId: body.unnamedLines[0]!.lineId,
      });
      expect(collect.status).toBe(200);
      const after = (await (
        await request(projectId, { direction: "to_me" }, session.cookieHeader)
      ).json()) as {
        names: Array<{ name: string; remainingFils: number }>;
        unnamedLines: Array<{ lineId: string; remainingFils: number }>;
      };
      expect(after.unnamedLines).toHaveLength(1);
      expect(after.unnamedLines[0]).toMatchObject({ description: "توصيل كيك", remainingFils: 5_000 });
      expect(after.names).toEqual([
        { name: "سامي", remainingFils: 3_000, remainingText: "3.000 د", linesCount: 1 },
      ]);
    } finally {
      await sql.end();
    }
  });
});
