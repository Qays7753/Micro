/**
 * أمر أساس القالب 2/1/2027 — البند 1: الأثر قبل الحفظ من الخادم.
 *
 * القبول (نص الأمر): لكل نوع يستطيع نموذج مانج حفظه، على مشروع مختلط:
 *  ١. طلب الأثر وحده لا يغيّر أي جدول (لقطة كل الجداول قبل وبعد متطابقة)؛
 *  ٢. الأثر المعلن (كل صندوق، وصافي الربح، وما لك وما عليك لكل شخص، وباقي
 *     الطلب وحالته) يساوي نتيجة الحفظ الحقيقي بالفلس — والنتيجة الحقيقية
 *     تُقرأ من قاعدة البيانات مباشرة (مجاميع القيود الخام) لا من موديل
 *     القراءة نفسه؛
 *  ٣. الأرقام المتوقعة محسوبة يدوياً ومكتوبة في التعليقات؛
 *  ٤. العملية المرفوضة تعيد الرفض نفسه (الرمز والحالة) من الأثر والحفظ.
 *
 * المشروع المختلط (فلس): افتتاح نقد 100000 وحساب 50000؛ بيع مسلّم لرنا
 * 2000 قُبض منه 1500 نقداً (باقي 500)؛ طلب قادم لمنى 1000 عليه دفعة 300
 * نقداً؛ مصروف نقد 2000؛ مصروف آجل 1500 لمحطّة؛ التزام سابق لسامي 700؛
 * إيداع حساب 10000؛ سلفة لهاني 2000 من النقد. صافي الربح = 2000 − 3500
 * = −1500. النقد 97800 والحساب 60000.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, rawDb, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { boxBalance, fileSqlUrl, linesWithOutstanding, scopedClient } from "./manage.v2.helpers.ts";
import { moneyFigure } from "../application/manage/readModel.ts";

let worker: WorkerInstance;
let dbUrl = "";
let cookie = "";
let projectId = "";
/* بتاريخ عمّان الفعلي (UTC+3): الخادم يقرأ «اليوم» من ساعته، والتاريخ الثابت
   في الماضي يجعل الطلب القادم «متأخراً». */
const TODAY = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const TOMORROW = new Date(Date.now() + 27 * 3_600_000).toISOString().slice(0, 10);

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
  cookie = (await signInAs(worker, { sub: "effect-owner", email: "effect@example.com" })).cookieHeader;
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

function rid(): string {
  return `effect-${Math.random().toString(36).slice(2)}`;
}

async function post<T = Record<string, unknown>>(
  path: string,
  body: unknown,
): Promise<{ status: number; body: T }> {
  const response = await apiPost(worker, cookie, path, body);
  return { status: response.status, body: (await response.json()) as T };
}

/** لقطة كل جداول المشروع العامّة — لخطوطها بترتيب ثابت. */
async function tableSnapshot(): Promise<string> {
  const db = await rawDb(worker);
  const tables = (
    await db.prepare("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename").all<{
      tablename: string;
    }>()
  ).results;
  const parts: string[] = [];
  for (const { tablename } of tables) {
    const rows = await db.prepare(`SELECT * FROM "${tablename}"`).all<Record<string, unknown>>();
    const text = rows.results.map(row => JSON.stringify(row, Object.keys(row).sort())).sort();
    parts.push(`${tablename}:${text.join("|")}`);
  }
  return parts.join("\n");
}

interface RawState {
  cash: number;
  account: number;
  /** Σ REV − Σ EXP على كل القيود الخام (فلس). */
  netProfit: number;
  /** ما لك وما عليك لكل اسم معروض (مجموع المفتوح الموجب). */
  toMe: Map<string, number>;
  byMe: Map<string, number>;
}

async function rawState(): Promise<RawState> {
  return withSql(async sql => {
    const totals = await sql`
      SELECT account, COALESCE(SUM(delta_minor), 0)::bigint AS total
      FROM ledger_posting WHERE project_id = ${projectId} AND account IN ('REV', 'EXP')
      GROUP BY account`;
    const rev = totals.find(row => row.account === "REV");
    const exp = totals.find(row => row.account === "EXP");
    const lines = await sql`
      SELECT l.direction, COALESCE(l.counterparty_name, s.customer_name) AS name,
             COALESCE(SUM(p.delta_minor), 0)::bigint AS outstanding
      FROM balance_line l
      LEFT JOIN sale s ON s.id = l.sale_id AND s.project_id = l.project_id
      LEFT JOIN ledger_posting p ON p.project_id = l.project_id AND p.account IN ('AR', 'AP') AND p.ref_id = l.id
      WHERE l.project_id = ${projectId}
      GROUP BY l.id, l.direction, COALESCE(l.counterparty_name, s.customer_name)`;
    const toMe = new Map<string, number>();
    const byMe = new Map<string, number>();
    for (const line of lines) {
      const bucket = line.direction === "to_me" ? toMe : byMe;
      bucket.set(
        String(line.name),
        (bucket.get(String(line.name)) ?? 0) + Math.max(Number(line.outstanding), 0),
      );
    }
    return {
      cash: await boxBalance(sql, projectId, "cash"),
      account: await boxBalance(sql, projectId, "account"),
      netProfit: Number(rev?.total ?? 0) - Number(exp?.total ?? 0),
      toMe,
      byMe,
    };
  });
}

interface AnnouncedChange {
  before: number | null;
  after: number | null;
  beforeText: string | null;
  afterText: string | null;
}

interface Announced {
  boxes: Array<{ kind: string } & AnnouncedChange>;
  netProfit?: AnnouncedChange;
  people: Array<{
    name: string | null;
    toMe?: { before: number; after: number };
    byMe?: { before: number; after: number };
  }>;
  sales: Array<{
    saleId: string;
    status?: { before: string; after: string };
    remaining?: { before: number | null; after: number | null };
    paid?: { before: number | null; after: number | null };
  }>;
  result?: unknown;
}

interface FiguresSale {
  id: string;
  status: string;
  paid: { paidFils: number; ofFils: number | null };
  /** المتبقي الخام في خط دين الطلب (إن وُجد) — من القراءة بعد الحفظ. */
  remainderOutstanding: number | null;
}

async function figuresSales(): Promise<Map<string, FiguresSale>> {
  const response = await apiGet(worker, cookie, "/api/manage-v2/figures?period=month");
  const body = (await response.json()) as {
    salesList: Array<Omit<FiguresSale, "remainderOutstanding">>;
    balanceLines: Array<{ saleId: string | null; direction: string; outstandingFils: number }>;
  };
  return new Map(
    body.salesList.map(sale => [
      sale.id,
      {
        ...sale,
        remainderOutstanding:
          body.balanceLines.find(line => line.saleId === sale.id && line.direction === "to_me")
            ?.outstandingFils ?? null,
      },
    ]),
  );
}

/** «الباقي» كما يُعرض: قبل التسليم السعر ناقص المدفوع، وبعده المتبقي في خط الدين؛ ولا باقي لطلب ملغى أو مسدَّد. */
function remainingOf(sale: FiguresSale): number | null {
  if (sale.status === "cancelled" || sale.paid.ofFils === null) return null;
  const delivered = sale.status === "delivered_unpaid" || sale.status === "completed";
  if (delivered)
    return sale.remainderOutstanding !== null && sale.remainderOutstanding > 0
      ? sale.remainderOutstanding
      : null;
  const left = sale.paid.ofFils - sale.paid.paidFils;
  return left > 0 ? left : null;
}

/**
 * قلب القبول: الأثر يُطلب وحده (ولا تتغير الجداول)، ثم الحفظ الحقيقي بجسمه
 * نفسه، ثم كل رقم معلن يُقارن بالفرق الحقيقي الخام.
 */
async function assertEffect(
  kind: string,
  body: Record<string, unknown>,
  expected: { boxes?: Array<[string, number, number]>; netProfit?: [number, number] },
) {
  const snapshotBefore = await tableSnapshot();
  const before = await rawState();
  const salesBefore = await figuresSales();

  const effectResponse = await apiPost(worker, cookie, `/api/manage-v2/effect/${kind}`, body);
  const effectText = await effectResponse.text();
  expect(effectResponse.status, `effect ${kind}: ${effectText}`).toBe(200);
  const announced = JSON.parse(effectText) as Announced;

  /* ١. لا شيء كُتب: لا عملية، ولا حجز تكرار، ولا سطر تدقيق. */
  expect(await tableSnapshot(), `${kind}: the effect alone must write nothing`).toBe(snapshotBefore);

  /* ٢. الأرقام المتوقعة المحسوبة يدوياً. */
  for (const [boxKind, from, to] of expected.boxes ?? []) {
    const change = announced.boxes.find(box => box.kind === boxKind);
    expect(change, `${kind}: box ${boxKind} announced`).toMatchObject({
      kind: boxKind,
      before: from,
      after: to,
    });
    /* النص الجاهز من مهيّأ أرقام مانج نفسه (العميل يعرضه ولا يحسبه). */
    expect(change?.afterText).toBe(moneyFigure(to).text);
    expect(change?.beforeText).toBe(moneyFigure(from).text);
  }
  if (expected.netProfit !== undefined) {
    expect(announced.netProfit, `${kind}: net profit announced`).toMatchObject({
      before: expected.netProfit[0],
      after: expected.netProfit[1],
    });
  }

  /* ٣. الحفظ الحقيقي بجسم الطلب نفسه والرقم نفسه. */
  const saved = await post(`/api/manage-v2/${kind}`, body);
  expect(saved.status, `${kind}: real save`).toBe(200);
  expect((saved.body as { outcome?: string }).outcome).toBe("applied");

  const after = await rawState();
  const salesAfter = await figuresSales();

  /* ٤. كل صندوق معلن يساوي الفرق الحقيقي الخام بالفلس، وما لم يُعلن لم يتغير. */
  const rawBoxes: Record<string, { before: number; after: number }> = {
    cash: { before: before.cash, after: after.cash },
    account: { before: before.account, after: after.account },
  };
  for (const [boxKind, raw] of Object.entries(rawBoxes)) {
    const change = announced.boxes.find(box => box.kind === boxKind);
    if (raw.before === raw.after) {
      expect(change, `${kind}: ${boxKind} must not be announced`).toBeUndefined();
    } else {
      expect(change, `${kind}: ${boxKind} announced`).toMatchObject({
        kind: boxKind,
        before: raw.before,
        after: raw.after,
      });
    }
  }
  const netProfitChanged = before.netProfit !== after.netProfit;
  if (netProfitChanged) {
    expect(announced.netProfit, `${kind}: net profit`).toMatchObject({
      before: before.netProfit,
      after: after.netProfit,
    });
  } else {
    expect(announced.netProfit, `${kind}: net profit must not be announced`).toBeUndefined();
  }
  /* الأشخاص: ما أُعلن يساوي الخام، وما لم يُعلن لم يتغير. */
  const names = new Set([
    ...before.toMe.keys(),
    ...after.toMe.keys(),
    ...before.byMe.keys(),
    ...after.byMe.keys(),
  ]);
  for (const name of names) {
    const person = announced.people.find(entry => entry.name === name);
    const toMeBefore = before.toMe.get(name) ?? 0;
    const toMeAfter = after.toMe.get(name) ?? 0;
    const byMeBefore = before.byMe.get(name) ?? 0;
    const byMeAfter = after.byMe.get(name) ?? 0;
    if (toMeBefore !== toMeAfter)
      expect(person?.toMe, `${kind}: ${name} to me`).toMatchObject({ before: toMeBefore, after: toMeAfter });
    else expect(person?.toMe, `${kind}: ${name} to me must not be announced`).toBeUndefined();
    if (byMeBefore !== byMeAfter)
      expect(person?.byMe, `${kind}: ${name} by me`).toMatchObject({ before: byMeBefore, after: byMeAfter });
    else expect(person?.byMe, `${kind}: ${name} by me must not be announced`).toBeUndefined();
  }
  /* الطلبات: الحالة والباقي والمدفوع المعلنة تساوي ما تعرضه القراءة بعد الحفظ. */
  for (const sale of announced.sales) {
    /* طلب جديد: معرّفه داخل المعاملة المرجَعة لا يعود بعد الحفظ الحقيقي (معرّف
       جديد) — فيُقارن بالطلب الوحيد الذي ظهر بعد الحفظ ولم يكن قبله. */
    const newAfter = [...salesAfter].filter(([id]) => !salesBefore.has(id));
    const afterSale =
      sale.status?.before === "" && newAfter.length === 1 ? newAfter[0]![1] : salesAfter.get(sale.saleId);
    expect(afterSale, `${kind}: sale ${sale.saleId} exists after save`).toBeDefined();
    if (sale.status !== undefined) expect(sale.status.after).toBe(afterSale!.status);
    if (sale.remaining !== undefined) expect(sale.remaining.after).toBe(remainingOf(afterSale!));
    if (sale.paid !== undefined) expect(sale.paid.after).toBe(afterSale!.paid.paidFils);
    const beforeSale = salesBefore.get(
      sale.status?.before === "" && newAfter.length === 1 ? newAfter[0]![0] : sale.saleId,
    );
    if (sale.status !== undefined && beforeSale !== undefined)
      expect(sale.status.before).toBe(beforeSale.status);
    if (sale.remaining !== undefined && beforeSale !== undefined)
      expect(sale.remaining.before).toBe(remainingOf(beforeSale));
    if (sale.paid !== undefined && beforeSale !== undefined)
      expect(sale.paid.before).toBe(beforeSale.paid.paidFils);
  }
  /* ما لم يُعلن من الطلبات لم تتغير حالته ولا باقيه. */
  for (const [id, afterSale] of salesAfter) {
    if (announced.sales.some(sale => sale.saleId === id)) continue;
    if (!salesBefore.has(id)) continue;
    const beforeSale = salesBefore.get(id);
    expect(beforeSale, `${kind}: sale ${id} known before`).toBeDefined();
    expect(afterSale.status, `${kind}: sale ${id} status unchanged`).toBe(beforeSale!.status);
    expect(remainingOf(afterSale), `${kind}: sale ${id} remaining unchanged`).toBe(remainingOf(beforeSale!));
  }
  return { announced, saved: saved.body };
}

describe("أمر أساس القالب — البند 1: الأثر قبل الحفظ", () => {
  let productId = "";
  let saleA = "";
  let saleB = "";
  let saleC = "";
  let saleD = "";
  let depositOperationId = "";
  let expenseOperationId = "";
  let returnOperationId = "";
  let saleDRequestId = "";

  beforeAll(async () => {
    const setup = await post<{ projectId: string }>("/api/manage-v2/setup", {
      requestId: rid(),
      projectName: "مشروع مختلط",
      boxes: [
        { kind: "cash", opening: { openingFils: 100_000 } },
        { kind: "account", opening: { openingFils: 50_000 } },
      ],
    });
    expect(setup.status).toBe(200);
    projectId = setup.body.projectId;
    productId = crypto.randomUUID();
    const product = await post("/api/manage-v2/products", {
      productId,
      name: "كعكة",
      unitLabel: "قطعة",
      unitPriceFils: 1000,
      components: [{ name: "دقيق", costFils: 400 }],
    });
    expect(product.status, JSON.stringify(product.body)).toBe(200);

    /* بيع مسلّم لرنا: 2 × 1000 = 2000، قُبض 1500 نقداً. */
    const a = await post<{ result: { saleId: string } }>("/api/manage-v2/sale-deliver", {
      requestId: rid(),
      lines: [{ productId, quantityMilli: 2000 }],
      plannedDeliveryOn: TODAY,
      finalPriceFils: 2000,
      customerName: "رنا",
      collection: { amountFils: 1500, box: "cash" },
    });
    expect(a.status).toBe(200);
    saleA = a.body.result.saleId;
    /* طلب قادم لمنى 1000 بلا مال. */
    const b = await post<{ result: { data?: { saleId?: string } } }>("/api/manage-v2/sale-create", {
      requestId: rid(),
      lines: [{ productId, quantityMilli: 1000 }],
      plannedDeliveryOn: TOMORROW,
      finalPriceFils: 1000,
      customerName: "منى",
    });
    expect(b.status).toBe(200);
    saleB = b.body.result.data!.saleId as string;
    expect(
      (
        await post("/api/manage-v2/prepayment", {
          requestId: rid(),
          saleId: saleB,
          amountFils: 300,
          box: "cash",
        })
      ).status,
    ).toBe(200);
    const e1 = await post<{ result: { operationId: string } }>("/api/manage-v2/expense", {
      requestId: rid(),
      amountFils: 2000,
      category: "materials_packaging",
      payment: { type: "full" },
      source: "cash",
    });
    expect(e1.status).toBe(200);
    expenseOperationId = e1.body.result.operationId;
    expect(
      (
        await post("/api/manage-v2/expense", {
          requestId: rid(),
          amountFils: 1500,
          category: "gas",
          payment: { type: "credit" },
          supplierName: "محطّة",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await post("/api/manage-v2/add-prior-balance", {
          requestId: rid(),
          direction: "by_me",
          counterpartyName: "سامي",
          amountFils: 700,
        })
      ).status,
    ).toBe(200);
    const d = await post<{ result: { operationId: string } }>("/api/manage-v2/owner-deposit", {
      requestId: rid(),
      amountFils: 10_000,
      box: "account",
      source: { type: "personal" },
    });
    expect(d.status).toBe(200);
    depositOperationId = d.body.result.operationId;
    expect(
      (
        await post("/api/manage-v2/owner-withdrawal", {
          requestId: rid(),
          amountFils: 2000,
          box: "cash",
          type: { type: "loan_given", name: "هاني" },
        })
      ).status,
    ).toBe(200);

    const seeded = await rawState();
    /* يدوياً: نقد = 100000 + 1500 + 300 − 2000 − 2000 = 97800؛ حساب = 50000 + 10000 = 60000؛
       صافي الربح = 2000 − (2000 + 1500) = −1500. */
    expect(seeded.cash).toBe(97_800);
    expect(seeded.account).toBe(60_000);
    expect(seeded.netProfit).toBe(-1_500);
  });

  it("مصروف نقداً: النقد ينقص وصافي الربح ينقص بالمبلغ نفسه", async () => {
    /* يدوياً: 97800 − 1000 = 96800؛ الربح −1500 − 1000 = −2500. */
    await assertEffect(
      "expense",
      { requestId: rid(), amountFils: 1000, category: "gas", payment: { type: "full" }, source: "cash" },
      {
        boxes: [["cash", 97_800, 96_800]],
        netProfit: [-1_500, -2_500],
      },
    );
  });

  it("مصروف آجل: يزيد ما على المورد ولا يتحرك مال", async () => {
    /* يدوياً: محطّة 1500 → 2000؛ الربح −2500 − 500 = −3000. */
    const { announced } = await assertEffect(
      "expense",
      {
        requestId: rid(),
        amountFils: 500,
        category: "gas",
        payment: { type: "credit" },
        supplierName: "محطّة",
      },
      { netProfit: [-2_500, -3_000] },
    );
    expect(announced.people).toMatchObject([{ name: "محطّة", byMe: { before: 1500, after: 2000 } }]);
    expect(announced.boxes).toEqual([]);
  });

  it("تحصيل من رنا: النقد يزيد وما لك ينقص", async () => {
    /* يدوياً: 96800 + 500 = 97300؛ رنا 500 → 0. */
    const { announced } = await assertEffect(
      "collect",
      { requestId: rid(), amountFils: 500, box: "cash", counterpartyName: "رنا" },
      {
        boxes: [["cash", 96_800, 97_300]],
      },
    );
    expect(announced.people).toMatchObject([{ name: "رنا", toMe: { before: 500, after: 0 } }]);
    expect(announced.netProfit).toBeUndefined();
  });

  it("سداد لسامي: النقد ينقص وما عليك ينقص", async () => {
    /* يدوياً: 97300 − 700 = 96600؛ سامي 700 → 0. */
    const { announced } = await assertEffect(
      "pay",
      { requestId: rid(), amountFils: 700, box: "cash", counterpartyName: "سامي" },
      {
        boxes: [["cash", 97_300, 96_600]],
      },
    );
    expect(announced.people).toMatchObject([{ name: "سامي", byMe: { before: 700, after: 0 } }]);
  });

  it("لن يُحصَّل من سلفة هاني: ينقص ما لك ولا يتحرك مال ولا ربح (السلفة سحب شخصي لا بيع)", async () => {
    /* يدوياً: هاني ما لك 2000 → 1500؛ شطب السلفة يُحتسب سحباً شخصياً (d.writeoff_loan) فلا يمس الربح. */
    const lines = await withSql(sql => linesWithOutstanding(sql, projectId));
    const hani = lines.find(line => line.counterpartyName === "هاني")!;
    const { announced } = await assertEffect(
      "write-off",
      { requestId: rid(), balanceLineId: hani.id, amountFils: 500 },
      {},
    );
    expect(announced.people).toMatchObject([{ name: "هاني", toMe: { before: 2000, after: 1500 } }]);
    expect(announced.boxes).toEqual([]);
    expect(announced.netProfit).toBeUndefined();
  });

  it("تحويل بين الصندوقين: كل صندوق يتحرك بالمبلغ والربح لا يتغير", async () => {
    /* يدوياً: 96600 − 300 = 96300؛ 60000 + 300 = 60300. */
    const { announced } = await assertEffect(
      "transfer",
      { requestId: rid(), fromBox: "cash", toBox: "account", amountFils: 300 },
      {
        boxes: [
          ["cash", 96_600, 96_300],
          ["account", 60_000, 60_300],
        ],
      },
    );
    expect(announced.netProfit).toBeUndefined();
  });

  it("إيداع في الحساب: الحساب يزيد والربح لا يتغير", async () => {
    /* يدوياً: 60300 + 400 = 60700. */
    const { announced } = await assertEffect(
      "owner-deposit",
      { requestId: rid(), amountFils: 400, box: "account", source: { type: "personal" } },
      { boxes: [["account", 60_300, 60_700]] },
    );
    expect(announced.netProfit).toBeUndefined();
  });

  it("سحب شخصي: النقد ينقص والربح لا يتغير", async () => {
    /* يدوياً: 96300 − 200 = 96100. */
    await assertEffect(
      "owner-withdrawal",
      { requestId: rid(), amountFils: 200, box: "cash", type: { type: "personal" } },
      {
        boxes: [["cash", 96_300, 96_100]],
      },
    );
  });

  it("سلفة لشخص: النقد ينقص وما لك يزيد والربح لا يتغير", async () => {
    /* يدوياً: 96100 − 250 = 95850؛ ليان ما لك 0 → 250 (السلفة مال له عندك). */
    const { announced } = await assertEffect(
      "owner-withdrawal",
      { requestId: rid(), amountFils: 250, box: "cash", type: { type: "loan_given", name: "ليان" } },
      { boxes: [["cash", 96_100, 95_850]] },
    );
    expect(announced.people).toMatchObject([{ name: "ليان", toMe: { before: 0, after: 250 } }]);
  });

  it("مستحق سابق: ما لك يزيد ولا يتحرك مال ولا ربح", async () => {
    const { announced } = await assertEffect(
      "add-prior-balance",
      { requestId: rid(), direction: "to_me", counterpartyName: "عمر", amountFils: 900 },
      {},
    );
    expect(announced.people).toMatchObject([{ name: "عمر", toMe: { before: 0, after: 900 } }]);
    expect(announced.boxes).toEqual([]);
    expect(announced.netProfit).toBeUndefined();
  });

  it("دفعة مقدمة: النقد يزيد والباقي على الطلب ينقص", async () => {
    /* يدوياً: 95850 + 200 = 96050؛ طلب منى: مدفوع 300 → 500، باقٍ 700 → 500. */
    const { announced } = await assertEffect(
      "prepayment",
      { requestId: rid(), saleId: saleB, amountFils: 200, box: "cash" },
      {
        boxes: [["cash", 95_850, 96_050]],
      },
    );
    expect(announced.sales).toMatchObject([
      { saleId: saleB, remaining: { before: 700, after: 500 }, paid: { before: 300, after: 500 } },
    ]);
  });

  it("تسليم مع قبض الباقي: النقد يزيد والربح يزيد والطلب يصبح مكتمل ولا باقي", async () => {
    /* يدوياً: 96050 + 500 = 96550؛ إيراد 1000 → الربح −3000 + 1000 = −2000؛ باقٍ 500 → لا باقي. */
    const { announced } = await assertEffect(
      "deliver",
      { requestId: rid(), saleId: saleB, collection: { amountFils: 500, box: "cash" } },
      { boxes: [["cash", 96_050, 96_550]], netProfit: [-3_000, -2_000] },
    );
    expect(announced.sales).toMatchObject([
      {
        saleId: saleB,
        status: { before: "scheduled", after: "completed" },
        remaining: { before: 500, after: null },
        paid: { before: 500, after: 1000 },
      },
    ]);
  });

  it("طلب جديد: يظهر قادماً بباقيه ولا يتحرك مال ولا ربح", async () => {
    const knownBefore = new Set((await figuresSales()).keys());
    const { announced } = await assertEffect(
      "sale-create",
      {
        requestId: rid(),
        lines: [{ productId, quantityMilli: 2000 }],
        plannedDeliveryOn: TOMORROW,
        finalPriceFils: 2000,
        customerName: "دانة",
      },
      {},
    );
    /* معرّف الطلب الجديد في الأثر معرّض المعاملة المرجَعة؛ الحقيقي يُقرأ بعد الحفظ. */
    saleC = [...(await figuresSales()).keys()].find(id => !knownBefore.has(id))!;
    expect(announced.sales.map(({ saleId: _id, ...rest }) => rest)).toMatchObject([
      {
        orderNo: expect.anything(),
        status: { before: "", after: "scheduled" },
        remaining: { before: null, after: 2000 },
        paid: { before: null, after: 0 },
      },
    ]);
    expect(announced.boxes).toEqual([]);
    expect(announced.netProfit).toBeUndefined();
  });

  it("حفظ وتم التسليم: طلب جديد مكتمل بقبض كامل، والنقد والربح يزيدان", async () => {
    /* يدوياً: 96550 + 1000 = 97550؛ الربح −2000 + 1000 = −1000. */
    saleDRequestId = rid();
    const { announced, saved } = await assertEffect(
      "sale-deliver",
      {
        requestId: saleDRequestId,
        lines: [{ productId, quantityMilli: 1000 }],
        plannedDeliveryOn: TODAY,
        finalPriceFils: 1000,
        customerName: "لينا",
        collection: { amountFils: 1000, box: "cash" },
      },
      { boxes: [["cash", 96_550, 97_550]], netProfit: [-2_000, -1_000] },
    );
    saleD = (saved as { result: { saleId: string } }).result.saleId;
    /* معرّف الطلب الجديد في الأثر معرّض المعاملة المرجَعة (لا يعرف الحفظ
       معرّفه قبل أن يحدث) — تُقارن الحالة والأرقام وحدها. */
    expect(announced.sales.map(({ saleId: _id, ...rest }) => rest)).toMatchObject([
      {
        orderNo: expect.anything(),
        status: { before: "", after: "completed" },
        remaining: { before: null, after: null },
        paid: { before: null, after: 1000 },
      },
    ]);
  });

  it("مرتجع بردّ الآن: النقد ينقص والربح ينقص بالمبلغ", async () => {
    /* يدوياً: طلب رنا مسلّم وباقيه محصَّل (0)، فالرد كله من الصندوق: 97550 − 400 = 97150؛
       الربح −1000 − 400 = −1400. */
    const returned = await assertEffect(
      "return",
      { requestId: rid(), saleId: saleA, amountFils: 400, refund: { mode: "now", box: "cash" } },
      { boxes: [["cash", 97_550, 97_150]], netProfit: [-1_000, -1_400] },
    );
    returnOperationId = (returned.saved as { result: { operationId: string } }).result.operationId;
    /* «المدفوع» المعروض للطلب ينقص بالمبلغ المرتجَع (صافي إيراده) — ولا يتحرك دين. */
    expect(returned.announced.sales).toMatchObject([{ saleId: saleA, paid: { before: 2000, after: 1600 } }]);
    expect(returned.announced.people).toEqual([]);
  });

  it("تصحيح السعر بعد التسليم: الربح يزيد بالفرق وما لك يزيد بالفرق", async () => {
    /* يدوياً: من 2000 إلى 2500 → إيراد +500: الربح −1400 + 500 = −900؛ ما لرنا 0 → 500. */
    const { announced } = await assertEffect(
      "price-correction",
      { requestId: rid(), saleId: saleA, newPriceFils: 2500 },
      { netProfit: [-1_400, -900] },
    );
    expect(announced.people).toMatchObject([{ name: "رنا", toMe: { before: 0, after: 500 } }]);
    expect(announced.boxes).toEqual([]);
  });

  it("إلغاء طلب عليه دفعة: الطلب يصبح ملغى والرد من الصندوق والربح بالمحتفَظ به", async () => {
    const prepayC = await post("/api/manage-v2/prepayment", {
      requestId: rid(),
      saleId: saleC,
      amountFils: 600,
      box: "cash",
    });
    expect(prepayC.status, JSON.stringify(prepayC.body)).toBe(200);
    /* يدوياً: النقد 97150 + 600 = 97750 قبل الأثر؛ الاحتفاظ 200 والرد 400: 97750 − 400 = 97350؛
       إيراد المحتفَظ به 200: الربح −900 + 200 = −700؛ باقٍ 1400 → لا باقي (ملغى). */
    const { announced } = await assertEffect(
      "cancel-sale",
      { requestId: rid(), saleId: saleC, keptFils: 200, refund: { mode: "now", box: "cash" } },
      { boxes: [["cash", 97_750, 97_350]], netProfit: [-900, -700] },
    );
    expect(announced.sales[0]).toMatchObject({
      saleId: saleC,
      status: { before: "scheduled", after: "cancelled" },
    });
  });

  it("إلغاء التسليم: الإيراد يُلغى فينقص الربح والطلب يعود قادماً والصناديق لا تتغير", async () => {
    /* المرتجع الفعّال يمنع إلغاء التسليم (E-UNDO-DELIVERY-BLOCKED) — يُلغى أولاً
       بحركة حقيقية: الربح −700 + 400 = −300 والنقد 97350 + 400 = 97750. */
    const cancelledReturn = await post<{ result: { operationId: string } }>(
      `/api/manage-v2/effect/cancel-operation`,
      { requestId: rid(), operationId: returnOperationId },
    );
    expect(cancelledReturn.status, JSON.stringify(cancelledReturn.body)).toBe(200);
    expect(
      (await post("/api/manage-v2/cancel-operation", { requestId: rid(), operationId: returnOperationId }))
        .status,
    ).toBe(200);
    /* يدوياً: طلب رنا صافي إيراده 2500: الربح −300 − 2500 = −2800؛ ما لرنا 500 → 0. */
    const { announced } = await assertEffect(
      "undo-delivery",
      { requestId: rid(), saleId: saleA },
      { netProfit: [-300, -2_800] },
    );
    expect(announced.boxes).toEqual([]);
    expect(announced.sales[0]).toMatchObject({
      saleId: saleA,
      status: { before: "delivered_unpaid", after: "scheduled" },
    });
    expect(announced.people).toMatchObject([{ name: "رنا", toMe: { before: 500, after: 0 } }]);
  });

  it("تعديل حركة ماضية (مصروف من 2000 إلى 2500): الفرق وحده على الصندوق والربح", async () => {
    /* يدوياً: 97750 − 500 = 97250؛ الربح −2800 − 500 = −3300. */
    await assertEffect(
      "correct",
      {
        requestId: rid(),
        operationId: expenseOperationId,
        inputs: {
          amountFils: 2500,
          category: "materials_packaging",
          payment: { type: "full" },
          source: "cash",
        },
      },
      { boxes: [["cash", 97_750, 97_250]], netProfit: [-2_800, -3_300] },
    );
  });

  it("إلغاء حركة (الإيداع): الحساب يعود والربح لا يتغير", async () => {
    /* يدوياً: 60700 − 10000 = 50700. */
    const { announced } = await assertEffect(
      "cancel-operation",
      { requestId: rid(), operationId: depositOperationId },
      {
        boxes: [["account", 60_700, 50_700]],
      },
    );
    expect(announced.netProfit).toBeUndefined();
  });

  it("تراجع عن حفظ بيع كامل: يعلن عكس ما فعله الحفظ", async () => {
    /* يدوياً: طلب لينا: إيراد 1000 وقبض 1000 → النقد 97250 − 1000 = 96250؛ الربح −3300 − 1000 = −4300. */
    const { announced } = await assertEffect(
      "sale-save-undo",
      { requestId: rid(), saleId: saleD, requestIds: [saleDRequestId] },
      { boxes: [["cash", 97_250, 96_250]], netProfit: [-3_300, -4_300] },
    );
    expect(announced.sales[0]).toMatchObject({
      saleId: saleD,
      status: { before: "completed", after: "cancelled" },
    });
  });

  it("دمج الصندوقين ثم فصلهما: المال ينتقل بينهما والربح لا يتغير", async () => {
    /* يدوياً: دمج: الحساب 50700 كله إلى النقد: 96250 + 50700 = 146950، الحساب 0. */
    const merge = await assertEffect(
      "merge-boxes",
      { requestId: rid() },
      {
        boxes: [
          ["cash", 96_250, 146_950],
          ["account", 50_700, 0],
        ],
      },
    );
    expect(merge.announced.netProfit).toBeUndefined();
    /* يدوياً: فصل بـ1000: 146950 − 1000 = 145950؛ الحساب 1000. */
    await assertEffect(
      "split-boxes",
      { requestId: rid(), amountFils: 1000 },
      {
        boxes: [
          ["cash", 146_950, 145_950],
          ["account", 0, 1000],
        ],
      },
    );
  });

  it("مطابقة الرصيد بزيادة 200 في النقد: الزيادة وحدها ولا تُحسب ربحاً", async () => {
    /* يدوياً: 145950 + 200 = 146150؛ الربح −4300 كما هو (الفرق غير المفسَّر ليس ربحاً). */
    const { announced } = await assertEffect(
      "reconcile",
      {
        requestId: rid(),
        context: "routine",
        boxes: [
          { box: "cash", countedFils: 146_150, recordedAtStartFils: 145_950 },
          { box: "account", countedFils: 1000, recordedAtStartFils: 1000 },
        ],
      },
      { boxes: [["cash", 145_950, 146_150]] },
    );
    expect(announced.netProfit).toBeUndefined();
  });

  it("دفع موعد (إيجار 5000 نقداً): النقد ينقص والربح ينقص", async () => {
    const scheduleId = crypto.randomUUID();
    expect(
      (
        await post("/api/manage-v2/payment-schedule-create", {
          scheduleId,
          name: "إيجار",
          amountFils: 5000,
          firstDueOn: TODAY,
          category: "rent",
        })
      ).status,
    ).toBe(200);
    /* يدوياً: 146150 − 5000 = 141150؛ الربح −4300 − 5000 = −9300. */
    const { announced, saved } = await assertEffect(
      "pay-schedule-occurrences",
      { requestId: rid(), scheduleId, dueOns: [TODAY], box: "cash" },
      { boxes: [["cash", 146_150, 141_150]], netProfit: [-4_300, -9_300] },
    );
    const operations = (saved as { result: { operations: Array<{ operationId: string }> } }).result
      .operations;
    expect(operations.length).toBe(1);
    /* تراجع عن الدفع: يعيد النقد والربح كما كانا. */
    await assertEffect(
      "review-answer-undo",
      { requestId: rid(), operationIds: operations.map(op => op.operationId) },
      {
        boxes: [["cash", 141_150, 146_150]],
        netProfit: [-9_300, -4_300],
      },
    );
  });

  it("رفض يُعاد من الأثر كما يُعاد من الحفظ: الرمز والحالة واحدان ولا يُكتب شيء", async () => {
    const before = await tableSnapshot();
    /* مبلغ صفر: رفض §11 من المخطط قبل أي كتابة (E-AMOUNT). */
    const body = {
      requestId: rid(),
      amountFils: 0,
      category: "gas",
      payment: { type: "full" },
      source: "cash",
    };
    const effect = await apiPost(worker, cookie, "/api/manage-v2/effect/expense", body);
    const save = await apiPost(worker, cookie, "/api/manage-v2/expense", body);
    expect(effect.status).toBe(save.status);
    const effectBody = (await effect.json()) as { error: { code: string } };
    const saveBody = (await save.json()) as { error: { code: string } };
    expect(effectBody).toEqual(saveBody);
    expect(effectBody.error.code).toBe("e-amount");
    expect(await tableSnapshot()).toBe(before);
  });

  it("نوع مجهول في مسار الأثر: 400 بلا كتابة", async () => {
    const response = await apiPost(worker, cookie, "/api/manage-v2/effect/not-a-save", { requestId: rid() });
    expect(response.status).toBe(400);
  });

  it("أثر يطلب طلب مشروع آخر: الرفض نفسه من الأثر والحفظ، ولا يظهر رقم من ذلك المشروع", async () => {
    /* مالك آخر بمشروعه الخاص يسأل عن أثر دفعة مقدمة على طلب projectId غيره
       (saleB) — الأثر قراءة فقط لكنه لا يقرأ عبر حدود المشروع. */
    const other = (await signInAs(worker, { sub: "effect-other", email: "other@example.com" })).cookieHeader;
    const setup = await apiPost(worker, other, "/api/manage-v2/setup", {
      requestId: rid(),
      projectName: "مشروع الجار",
      boxes: [{ kind: "cash", opening: { openingFils: 10_000 } }],
    });
    expect(setup.status).toBe(200);
    const before = await tableSnapshot();
    const body = { requestId: rid(), saleId: saleB, amountFils: 100, box: "cash" };
    const effect = await apiPost(worker, other, "/api/manage-v2/effect/prepayment", body);
    const save = await apiPost(worker, other, "/api/manage-v2/prepayment", body);
    /* الرفض من نوع «الطلب غير موجود في مشروعك» كالمسار الحقيقي (400 بلا تمييز). */
    expect(effect.status).toBe(400);
    expect(effect.status).toBe(save.status);
    const effectBody = (await effect.json()) as Record<string, unknown>;
    const saveBody = (await save.json()) as Record<string, unknown>;
    expect(effectBody).toEqual(saveBody);
    for (const key of ["boxes", "netProfit", "people", "sales", "result"]) {
      expect(effectBody[key], `effect body must not carry ${key}`).toBeUndefined();
    }
    expect(await tableSnapshot()).toBe(before);
    /* ومسار السلسلة كذلك: خطوة على طلب مشروع آخر مرفوضة كالحفظ. */
    const chain = await apiPost(worker, other, "/api/manage-v2/effect-chain", {
      steps: [
        { kind: "prepayment", body: { requestId: rid(), saleId: saleB, amountFils: 100, box: "cash" } },
      ],
    });
    expect(chain.status).toBe(400);
    expect(await tableSnapshot()).toBe(before);
  });
  /* ── البند 6 (نموذج البيع على القالب): نوعان كانا ينقصان الأثر ── */

  it("تعديل الطلب (السعر والباقي): أثر sale-update يساوي فرق الحفظ الحقيقي بsale-fields", async () => {
    const created = await post("/api/manage-v2/sale-create", {
      requestId: rid(),
      lines: [{ productId, quantityMilli: 1000 }],
      plannedDeliveryOn: TOMORROW,
      finalPriceFils: 4000,
      customerName: "ليان",
    });
    expect(created.status).toBe(200);
    const saleId = String(
      (created.body as { result?: { data?: { saleId?: unknown } } }).result?.data?.saleId ?? "",
    );
    expect(saleId.length).toBeGreaterThan(0);
    const before = await rawState();
    const salesBefore = await figuresSales();
    const snapshotBefore = await tableSnapshot();

    const effectResponse = await apiPost(worker, cookie, "/api/manage-v2/effect/sale-update", {
      saleId,
      finalPriceFils: 3500,
      note: "سعر بعد خصم",
    });
    expect(effectResponse.status).toBe(200);
    const announced = (await effectResponse.json()) as Announced;
    expect(await tableSnapshot(), "sale-update effect must write nothing").toBe(snapshotBefore);

    const saved = await post("/api/manage-v2/sale-fields", {
      saleId,
      finalPriceFils: 3500,
      note: "سعر بعد خصم",
    });
    expect(saved.status).toBe(200);

    const after = await rawState();
    /* تعديل السعر قبل التسليم لا يحرك مالاً ولا ربحاً: لا صندوق ولا ربح يُعلنان. */
    expect(before.cash).toBe(after.cash);
    expect(before.account).toBe(after.account);
    expect(announced.boxes).toEqual([]);
    if (before.netProfit === after.netProfit) expect(announced.netProfit).toBeUndefined();
    /* الباقي على الطلب: معلن كما يُقرأ بعد الحفظ الحقيقي. */
    const afterSale = (await figuresSales()).get(saleId)!;
    expect(afterSale.paid.paidFils).toBe(0);
    expect(announced.sales).toMatchObject([
      { saleId, remaining: { before: remainingOf(salesBefore.get(saleId)!), after: remainingOf(afterSale) } },
    ]);
    expect(remainingOf(afterSale)).toBe(3500);
  });

  it("سلسلة «حفظ فقط» (إنشاء ثم دفعة مقدمة ثم تكلفة توصيل): الأثر المركّب فرق السلسلة كلها بالفلس، ولا تُكتب خطوة", async () => {
    const before = await rawState();
    const salesBefore = await figuresSales();
    const snapshotBefore = await tableSnapshot();
    const requestIds = { sale: rid(), money: rid(), delivery: rid() };
    const steps = [
      {
        kind: "sale-create",
        body: {
          requestId: requestIds.sale,
          lines: [{ productId, quantityMilli: 1000 }],
          plannedDeliveryOn: TOMORROW,
          finalPriceFils: 3000,
          customerName: "ليان",
        },
      },
      {
        kind: "prepayment",
        body: { requestId: requestIds.money, saleId: "$created", amountFils: 1000, box: "cash" },
      },
      {
        kind: "sale-delivery-cost",
        body: { requestId: requestIds.delivery, saleId: "$created", amountFils: 150, source: "cash" },
      },
    ];

    const effectResponse = await apiPost(worker, cookie, "/api/manage-v2/effect-chain", { steps });
    const effectText = await effectResponse.text();
    expect(effectResponse.status, effectText).toBe(200);
    const announced = JSON.parse(effectText) as Announced;
    /* ١. السلسلة كلها رُجعت: لا عملية ولا حجز ولا تدقيق. */
    expect(await tableSnapshot(), "effect-chain must write nothing").toBe(snapshotBefore);

    /* ٢. السلسلة الحقيقية بالأجسام والأرقام نفسها (بالمعرّف الحقيقي للطلب). */
    const created = await post("/api/manage-v2/sale-create", steps[0]!.body);
    expect(created.status).toBe(200);
    const saleId = String(
      (created.body as { result?: { data?: { saleId?: unknown } } }).result?.data?.saleId ?? "",
    );
    for (const step of steps.slice(1)) {
      const saved = await post(`/api/manage-v2/${step!.kind}`, { ...step!.body, saleId });
      expect(saved.status, step!.kind).toBe(200);
      expect((saved.body as { outcome?: string }).outcome).toBe("applied");
    }

    const after = await rawState();
    /* ٣. الصندوق: 1000 دفعة − 150 توصيل = 850 بالفلس، مرة واحدة في سطر واحد. */
    expect(after.cash - before.cash).toBe(850);
    expect(announced.boxes).toMatchObject([{ kind: "cash", before: before.cash, after: after.cash }]);
    expect(announced.boxes.filter(box => box.kind === "cash")).toHaveLength(1);
    if (before.account === after.account)
      expect(announced.boxes.some(box => box.kind === "account")).toBe(false);
    /* ٤. الربح: التوصيل مصروف فينقص الربح 150؛ الدفعة المقدمة لا ربح فيها. */
    expect(after.netProfit - before.netProfit).toBe(-150);
    expect(announced.netProfit).toMatchObject({ before: before.netProfit, after: after.netProfit });
    /* ٥. الطلب الجديد: باقيه ومدفوعه كما تقرأه القراءة بعد الحفظ. */
    const newIds = [...(await figuresSales()).keys()].filter(id => !salesBefore.has(id));
    expect(newIds).toHaveLength(1);
    const afterSale = (await figuresSales()).get(newIds[0]!)!;
    expect(announced.sales).toHaveLength(1);
    expect(announced.sales[0]).toMatchObject({
      status: { before: "", after: afterSale.status },
      remaining: { before: null, after: remainingOf(afterSale) },
      paid: { before: null, after: afterSale.paid.paidFils },
    });
    expect(afterSale.paid.paidFils).toBe(1000);
    expect(remainingOf(afterSale)).toBe(2000);
  });

  it("سلسلة أثر بخطوة منحرفة: 400 بلا كتابة (نوع مجهول، أو $created بلا إنشاء)", async () => {
    const snapshotBefore = await tableSnapshot();
    const badKind = await apiPost(worker, cookie, "/api/manage-v2/effect-chain", {
      steps: [{ kind: "not-a-save", body: {} }],
    });
    expect(badKind.status).toBe(400);
    const orphan = await apiPost(worker, cookie, "/api/manage-v2/effect-chain", {
      steps: [
        { kind: "prepayment", body: { requestId: rid(), saleId: "$created", amountFils: 100, box: "cash" } },
      ],
    });
    expect(orphan.status).toBe(400);
    const empty = await apiPost(worker, cookie, "/api/manage-v2/effect-chain", { steps: [] });
    expect(empty.status).toBe(400);
    expect(await tableSnapshot()).toBe(snapshotBefore);
  });
});

describe("أمر أساس القالب — البند 8: الحفظ ثم التراجع يعيد كل رقم لما كان", () => {
  interface Case {
    kind: string;
    save: () => Promise<{ status: number; body: { result?: { operationId?: string } } }>;
  }
  const cases: Case[] = [
    {
      kind: "OP-RETURN",
      save: () =>
        post("/api/manage-v2/return", {
          requestId: rid(),
          saleId: saleAForUndo,
          amountFils: 300,
          refund: { mode: "now", box: "cash" },
        }),
    },
    {
      kind: "OP-WRITE-OFF",
      save: () =>
        post("/api/manage-v2/write-off", {
          requestId: rid(),
          balanceLineId: saleARemainderLineId,
          amountFils: 200,
        }),
    },
    {
      kind: "OP-ADD-PRIOR-BALANCE",
      save: () =>
        post("/api/manage-v2/add-prior-balance", {
          requestId: rid(),
          direction: "to_me",
          counterpartyName: "ليلى",
          amountFils: 400,
        }),
    },
    {
      kind: "OP-SALE-DELIVERY-COST",
      save: () =>
        post("/api/manage-v2/sale-delivery-cost", {
          requestId: rid(),
          saleId: saleAForUndo,
          amountFils: 250,
          source: "cash",
        }),
    },
    {
      kind: "OP-EXPENSE",
      save: () =>
        post("/api/manage-v2/expense", {
          requestId: rid(),
          amountFils: 900,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
    },
    {
      kind: "OP-COLLECT",
      save: () =>
        post("/api/manage-v2/collect", {
          requestId: rid(),
          amountFils: 100,
          box: "cash",
          balanceLineId: saleARemainderLineId,
        }),
    },
    {
      kind: "OP-PREPAYMENT",
      save: () =>
        post("/api/manage-v2/prepayment", {
          requestId: rid(),
          saleId: saleBForUndo,
          amountFils: 50,
          box: "cash",
        }),
    },
    {
      kind: "OP-OWNER-DEPOSIT",
      save: () =>
        post("/api/manage-v2/owner-deposit", {
          requestId: rid(),
          amountFils: 300,
          box: "cash",
          source: { type: "personal" },
        }),
    },
    {
      kind: "OP-OWNER-WITHDRAWAL",
      save: () =>
        post("/api/manage-v2/owner-withdrawal", {
          requestId: rid(),
          amountFils: 300,
          box: "cash",
          type: { type: "personal" },
        }),
    },
    {
      kind: "OP-TRANSFER",
      save: () =>
        post("/api/manage-v2/transfer", {
          requestId: rid(),
          fromBox: "cash",
          toBox: "account",
          amountFils: 400,
        }),
    },
    {
      kind: "OP-PAY",
      save: () =>
        post("/api/manage-v2/pay", {
          requestId: rid(),
          amountFils: 100,
          box: "cash",
          counterpartyName: "كرم",
        }),
    },
  ];
  let saleAForUndo = "";
  let saleBForUndo = "";
  let saleARemainderLineId = "";
  let productIdForUndo = "";
  let karmLineId = "";

  beforeAll(async () => {
    productIdForUndo = crypto.randomUUID();
    const product = await post("/api/manage-v2/products", {
      productId: productIdForUndo,
      name: "كيك",
      unitLabel: "قطعة",
      unitPriceFils: 1000,
      components: [{ name: "دقيق", costFils: 400 }],
    });
    expect(product.status, JSON.stringify(product.body)).toBe(200);
    const a = await post<{ result: { saleId: string } }>("/api/manage-v2/sale-deliver", {
      requestId: rid(),
      lines: [{ productId: productIdForUndo, quantityMilli: 3000 }],
      plannedDeliveryOn: TODAY,
      finalPriceFils: 3000,
      customerName: "هند",
      collection: { amountFils: 1000, box: "cash" },
    });
    expect(a.status).toBe(200);
    saleAForUndo = a.body.result.saleId;
    const b = await post<{ result: { data?: { saleId?: string } } }>("/api/manage-v2/sale-create", {
      requestId: rid(),
      lines: [{ productId: productIdForUndo, quantityMilli: 1000 }],
      plannedDeliveryOn: TOMORROW,
      finalPriceFils: 1000,
      customerName: "هند",
    });
    expect(b.status).toBe(200);
    saleBForUndo = b.body.result.data!.saleId as string;
    expect(
      (
        await post("/api/manage-v2/add-prior-balance", {
          requestId: rid(),
          direction: "by_me",
          counterpartyName: "كرم",
          amountFils: 600,
        })
      ).status,
    ).toBe(200);
    saleARemainderLineId = await withSql(async sql => {
      const rows =
        await sql`SELECT id FROM balance_line WHERE project_id = ${projectId} AND sale_id = ${saleAForUndo} AND direction = 'to_me'`;
      return String(rows[0].id);
    });
  });

  for (const item of cases) {
    it(`${item.kind}: الحفظ يغيّر الأرقام ثم «تراجع» يعيدها كما كانت`, async () => {
      const before = await rawState();
      const saved = await item.save();
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      const operationId = saved.body.result?.operationId;
      expect(typeof operationId).toBe("string");
      const afterSave = await rawState();
      expect(afterSave).not.toEqual(before);
      const undone = await post("/api/manage-v2/review-answer-undo", {
        requestId: rid(),
        operationIds: [operationId],
      });
      expect(undone.status, JSON.stringify(undone.body)).toBe(200);
      const afterUndo = await rawState();
      expect(JSON.stringify(afterUndo, [...afterUndo.toMe.keys(), ...afterUndo.byMe.keys()])).toBe(
        JSON.stringify(before, [...before.toMe.keys(), ...before.byMe.keys()]),
      );
    });
  }

  /* ── البند 6 (مواعيد الدفع): أثر إنشاء الموعد وتعديله من الخادم ── */

  it("مواعيد الدفع: أثر إنشاء الموعد من الخادم بلا قيد مالي ولا كتابة، ورفض الموعد الغائب كالمسار الحقيقي", async () => {
    const snapshotBefore = await tableSnapshot();
    /* معرّف الموعد UUID كما يولّده العميل (crypto.randomUUID). */
    const scheduleId = crypto.randomUUID();
    const effectResponse = await apiPost(worker, cookie, "/api/manage-v2/effect/payment-schedule-create", {
      scheduleId,
      name: "إيجار المحل",
      amountFils: 20_000,
      firstDueOn: TOMORROW,
      repeat: "monthly",
      category: "rent",
    });
    expect(effectResponse.status).toBe(200);
    expect(await tableSnapshot(), "schedule effect must write nothing").toBe(snapshotBefore);
    const announced = (await effectResponse.json()) as Announced;
    /* الموعد بلا قيد: لا صندوق ولا ربح ولا شخص يتغير — «لن يتغير أي رقم» من الخادم. */
    for (const box of announced.boxes) expect(box.after).toBe(box.before);
    if (announced.netProfit !== undefined) {
      expect(announced.netProfit.after).toBe(announced.netProfit.before);
    }
    expect(announced.people).toEqual([]);
    expect(announced.sales).toEqual([]);
    /* الموعد الغائب: رفض بالحالة نفسها التي يعيدها مسار التعديل الحقيقي (404). */
    const missing = await apiPost(worker, cookie, "/api/manage-v2/effect/payment-schedule-update", {
      scheduleId: crypto.randomUUID(),
      name: "اسم",
    });
    expect(missing.status).toBe(404);
    expect(await tableSnapshot()).toBe(snapshotBefore);
  });
});
