/**
 * أمر «حدود الخطة المجانية» (البند 3، «أرسل أقل»): `lists=none`.
 *
 * الشاشات التي لا تعرض قوائم الطلبات والذمم (الرئيسية، الصناديق،
 * التقارير…) كانت تنزّل كل طلب وكل سطر دين مع كل رقم — ميغابايتات على
 * مشروع كبير. الآن تطلب `lists=none` فتعود القوائم الثلاث فارغة وكل رقم
 * آخر مطابقًا للجواب الكامل بالفلس. النسخ القديمة لا ترسل المعامل فتأخذ
 * الجواب الكامل كما كان (لا يكسر أحدًا)، وقيمة أخرى غير «none» تُرفض.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, type WorkerInstance } from "./harness.ts";

describe("free-limits: figures without lists (lists=none)", () => {
  let worker: WorkerInstance;
  let cookieHeader: string;

  beforeAll(async () => {
    worker = await startWorkerOnce();
    const session = await signInAs(worker, {
      sub: "free-limits-lists",
      email: "free-limits-lists@example.com",
    });
    cookieHeader = session.cookieHeader;
    const setup = await apiPost(worker, cookieHeader, "/api/manage-v2/setup", {
      requestId: "fl-lists-setup",
      projectName: "مشروع القوائم",
      boxes: [
        { kind: "cash", opening: { openingFils: 100_000 } },
        { kind: "account", opening: { openingFils: 0 } },
      ],
    });
    expect(setup.status).toBe(200);
    const projectId = ((await setup.json()) as { projectId: string }).projectId;
    // A sale on credit → one sale remainder line (the lists are non-empty).
    const sale = await apiPost(worker, cookieHeader, "/api/manage-v2/sale-create", {
      requestId: "fl-lists-sale",
      projectId,
      lines: [{ description: "كيك", quantityMilli: 1000, unitPriceFils: 2_500 }],
      plannedDeliveryOn: "2027-01-02",
      finalPriceFils: 2_500,
      customerName: "رنا",
    });
    expect(sale.status).toBe(200);
    const saleId = ((await sale.json()) as { result: { data: { saleId: string } } }).result.data.saleId;
    const deliver = await apiPost(worker, cookieHeader, "/api/manage-v2/deliver", {
      requestId: "fl-lists-deliver",
      projectId,
      saleId,
    });
    expect(deliver.status).toBe(200);
  });

  afterAll(async () => {
    await worker.close();
  });

  async function startWorkerOnce(): Promise<WorkerInstance> {
    const mod = await import("./harness.ts");
    return mod.startWorker();
  }

  it("the full response still carries the lists (older clients)", async () => {
    const response = await apiGet(worker, cookieHeader, "/api/manage-v2/figures?period=month");
    expect(response.status).toBe(200);
    const figures = (await response.json()) as { salesList: unknown[]; balanceLines: unknown[] };
    expect(figures.salesList.length).toBeGreaterThan(0);
    expect(figures.balanceLines.length).toBeGreaterThan(0);
  });

  it("lists=none returns empty lists and every other figure identical", async () => {
    const full = (await (
      await apiGet(worker, cookieHeader, "/api/manage-v2/figures?period=month")
    ).json()) as Record<string, unknown>;
    const response = await apiGet(worker, cookieHeader, "/api/manage-v2/figures?period=month&lists=none");
    expect(response.status).toBe(200);
    const lite = (await response.json()) as Record<string, unknown>;
    expect(lite.salesList).toEqual([]);
    expect(lite.balanceLines).toEqual([]);
    expect(lite.openSales).toEqual([]);
    const { salesList: _s, balanceLines: _b, openSales: _o, ...fullRest } = full;
    const { salesList: _s2, balanceLines: _b2, openSales: _o2, ...liteRest } = lite;
    void _s;
    void _b;
    void _o;
    void _s2;
    void _b2;
    void _o2;
    expect(liteRest).toEqual(fullRest);
    expect(JSON.stringify(lite).length).toBeLessThan(JSON.stringify(full).length);
  });

  it("an unknown lists value is refused", async () => {
    const response = await apiGet(worker, cookieHeader, "/api/manage-v2/figures?period=month&lists=all");
    expect(response.status).toBe(400);
  });
});
