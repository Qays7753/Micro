/**
 * أ4 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): مسارات الأرقام الثلاثة —
 * `/api/ask/figures` و`/api/ask/names` و`/api/ask/draft-check`: لصاحب المشروع
 * وحده كما في قراءات مانج. لا يرى النداء أرقام ولا أسماء مشروع آخر في
 * المسارات الثلاثة، ومورد/سائق بلا مشروع مانج يلقى الرفض نفسه (404).
 * الأرقام المعروفة محسوبة يدوياً من جدول البذر (رأس `ask.figures.seed.ts`).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { createApprovedDriver, type WorkerRefs } from "./delivery.v2.helpers.ts";
import { seedAskProject, type AskSeed } from "./ask.figures.seed.js";

let worker: WorkerInstance;
let dbUrl = "";
const FIGURES = "/api/ask/figures";
const NAMES = "/api/ask/names";
const DRAFTS = "/api/ask/draft-check";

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

let seq = 0;
/** جلسة جديدة لكل اختبار (دلو الحد في الدقيقة لكل هوية). */
async function freshUser(label: string) {
  seq += 1;
  const sub = `askf-${label}-${seq}`;
  const session = await signInAs(worker, { sub, email: `${sub}@example.test` });
  const identityId = await withSql(async sql => {
    const rows = (await sql`SELECT id::text AS id FROM network_identity WHERE google_sub = ${sub}`) as Array<{
      id: string;
    }>;
    return String(rows[0]!.id);
  });
  return { cookie: session.cookieHeader, identityId };
}
const bodyOf = async (response: Response) => (await response.json()) as Record<string, unknown>;

describe("أ4 — المسارات الثلاثة لصاحب المشروع وحده", () => {
  let owner: Awaited<ReturnType<typeof freshUser>>;
  let seed: AskSeed;

  beforeAll(async () => {
    owner = await freshUser("owner");
    await withSql(async sql => {
      seed = await seedAskProject(sql, { owner: owner.identityId });
    });
  });

  it("بدون جلوس: 401 في المسارات الثلاثة", async () => {
    expect((await apiGet(worker, null, NAMES)).status).toBe(401);
    expect(
      (await apiPost(worker, null, FIGURES, { requests: [{ type: "measure", measure: "sales" }] })).status,
    ).toBe(401);
    expect((await apiPost(worker, null, DRAFTS, { operations: [] })).status).toBe(401);
  });

  it("POST /api/ask/figures: الأجوبة بترتيب الطلبات ورقم محسوب يدوياً، والطلب الفارغ أو الكثير 400", async () => {
    /* مبيعات ديسمبر 2026 كاملاً: س1 5.000 + س8 3.500 (بعد تصحيح السعر) +
     * س2 6.000 + س3 2.500 = 17.000 — فترة منتهية فلا تعتمد على ساعة اليوم. */
    const DEC = { kind: "range", from: "2026-12-01", to: "2026-12-31" } as const;
    const ok = await apiPost(worker, owner.cookie, FIGURES, {
      requests: [
        { type: "measure", measure: "sales", period: DEC },
        { type: "measure", measure: "expenses", period: DEC },
        { type: "report", report: "profit_reason", period: DEC },
      ],
    });
    expect(ok.status).toBe(200);
    const body = await bodyOf(ok);
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const answers = body.answers as Array<{
      value: { amount: number } | null;
      facts: Record<string, unknown>;
    }>;
    expect(answers).toHaveLength(3);
    expect(answers[0]!.value?.amount).toBe(17_000);
    expect(answers[1]!.value?.amount).toBe(5_800);
    expect(answers[2]!.facts).toEqual({ currentFils: 11_200, previousFils: 0, changeFils: 11_200 });
    for (const bad of [
      { requests: [] },
      { requests: Array(7).fill({ type: "measure", measure: "sales" }) },
      {},
    ]) {
      const response = await apiPost(worker, owner.cookie, FIGURES, bad);
      expect(response.status).toBe(400);
      expect(((await bodyOf(response)) as { error: { code: string } }).error.code).toBe("bad_request");
    }
    /* طلب بلا معنى: 400 واضح برقم الطلب وسببه. */
    const nonsense = await apiPost(worker, owner.cookie, FIGURES, {
      requests: [
        { type: "measure", measure: "sales" },
        { type: "measure", measure: "profit_margin" },
      ],
    });
    expect(nonsense.status).toBe(400);
    expect(
      ((await bodyOf(nonsense)) as { error: { details: { request: number; reason: string } } }).error.details,
    ).toMatchObject({ request: 1, reason: "unknown_measure" });
  });

  it("GET /api/ask/names: أسماء مشروع النداء — من له دين قائم أولاً ثم الأحدث، والمنتجات والمواعيد والصناديق", async () => {
    const response = await apiGet(worker, owner.cookie, NAMES);
    expect(response.status).toBe(200);
    const names = (await bodyOf(response)) as {
      people: Array<{ name: string; owesMe: boolean; iOwe: boolean }>;
      products: Array<{ id: string; name: string }>;
      components: string[];
      schedules: Array<{ id: string; name: string }>;
      boxes: string[];
      firstOperationOn: string;
    };
    const owed = names.people.slice(
      0,
      names.people.findIndex(p => !p.owesMe && !p.iOwe),
    );
    /* الديون القائمة: رنا 4.000 لنا (س3 1.000 + س5 3.000) ورد 500 عليها
     * (س9)، خالد 3.000 لنا، مخبز الحكيم 2.500 علينا، بكداش 1.500 علينا، عامل
     * 700 علينا — خمسة أسماء. */
    const byName = new Map(names.people.map(p => [p.name, p]));
    expect(byName.get("رنا")).toMatchObject({ owesMe: true, iOwe: true });
    expect(byName.get("خالد")).toMatchObject({ owesMe: true, iOwe: false });
    expect(byName.get("مخبز الحكيم")).toMatchObject({ owesMe: false, iOwe: true });
    expect(byName.get("بكداش")).toMatchObject({ owesMe: false, iOwe: true });
    /* من لا دين له لا يسبق أصحاب الديون. */
    expect(owed.length).toBe(5);
    expect(names.people.slice(owed.length).every(p => !p.owesMe && !p.iOwe)).toBe(true);
    /* الأحدث استعمالاً بعد الديون: سارة (طلب اليوم 15/1) قبل ليان (3/1). */
    const rest = names.people.slice(owed.length).map(p => p.name);
    expect(rest.indexOf("سارة")).toBeLessThan(rest.indexOf("ليان"));
    expect(names.people.length).toBeLessThanOrEqual(300);
    expect(names.products.map(p => p.name).sort()).toEqual(
      ["كيك شوكولاتة", "كيك فانيليا", "كيك بدون تكلفة"].sort(),
    );
    expect(names.products.map(p => p.id).sort()).toEqual(Object.values(seed.products).sort());
    expect(names.components.sort()).toEqual(["دقيق", "سكر", "فانيليا"].sort());
    expect(names.schedules.map(s => s.name).sort()).toEqual(["اشتراك إنترنت", "رخصة"].sort());
    expect(names.boxes.sort()).toEqual(["account", "cash"]);
    /* أول عملية لا تتأخر عن الإعداد (2026-11-01). */
    expect(names.firstOperationOn === null || names.firstOperationOn <= "2026-11-01").toBe(true);
  });

  it("POST /api/ask/draft-check: التكرار ورصيد الصندوق تراكمياً بالترتيب والمتبقي والموعد", async () => {
    const response = await apiPost(worker, owner.cookie, DRAFTS, {
      operations: [
        {
          type: "expense",
          amountFils: 3_000,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: "gas",
          personName: null,
          itemName: null,
          box: "cash",
          toBox: null,
          effectiveOn: "2026-12-10",
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
        {
          type: "expense",
          amountFils: 3_001,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: "gas",
          personName: null,
          itemName: null,
          box: "cash",
          toBox: null,
          effectiveOn: "2026-12-10",
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
        {
          type: "collect",
          amountFils: 500,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: null,
          personName: "رنا",
          itemName: null,
          box: "cash",
          toBox: null,
          effectiveOn: null,
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
        {
          type: "pay_debt",
          amountFils: 1_000,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: null,
          personName: "مخبز الحكيم",
          itemName: null,
          box: "account",
          toBox: null,
          effectiveOn: null,
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
        {
          type: "pay_schedule",
          amountFils: 1_000,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: "subscriptions",
          personName: "اشتراك إنترنت",
          itemName: null,
          box: "cash",
          toBox: null,
          effectiveOn: null,
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
        {
          type: "collect",
          amountFils: 100,
          unitPriceFils: null,
          quantityMilli: null,
          paidFils: null,
          category: null,
          personName: "شخص غريب",
          itemName: null,
          box: "cash",
          toBox: null,
          effectiveOn: null,
          timeMinutes: null,
          missing: [],
          guessed: [],
        },
      ],
    });
    expect(response.status).toBe(200);
    const body = (await bodyOf(response)) as { today: string; checks: Array<Record<string, unknown>> };
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [dup, noDup, collect, pay, schedule, unknown] = body.checks;
    /* المصروف 3.000 نقداً في 10/12 = بنزين المسجَّل (خلال 24 ساعة من تسجيله)؛
     * 3.001 ليس تكراراً. */
    expect(dup!.duplicateOf).toMatchObject({
      operationId: expect.any(String),
      recordedAt: expect.any(String),
    });
    expect(noDup!.duplicateOf).toBeNull();
    /* أرصدة الصناديق اليوم: كاش 107.500 وحساب 53.500 — الحركات على الصندوق نفسه. */
    expect(dup!.boxAfterFils).toBe(104_500);
    expect(noDup!.boxAfterFils).toBe(101_499);
    expect(collect!.boxAfterFils).toBe(101_999);
    expect(pay!.boxAfterFils).toBe(52_500);
    expect(schedule!.boxAfterFils).toBe(100_999);
    /* المتبقي على رنا: 1.000 (س3) + 3.000 (س5) = 4.000؛ على المخبز 2.500. */
    expect(collect!.outstandingFils).toBe(4_000);
    expect(pay!.outstandingFils).toBe(2_500);
    expect(collect!.personKnown).toBe(true);
    expect(unknown!.personKnown).toBe(false);
    expect(unknown!.outstandingFils).toBe(0);
    expect(dup!.personKnown).toBeNull();
    /* أقرب موعد مفتوح للاشتراك: 10/1 بـ1.000. */
    expect(schedule!.dueSchedule).toMatchObject({ dueOn: "2027-01-10", amountFils: 1_000 });
    expect(collect!.dueSchedule).toBeNull();
  });

  it("مراجعة draft-check: الدين والطلب يحرّكان المدفوع فقط، والبيع المكرر يُكتشف، والملغاة لا، والشكل الفاسد 400", async () => {
    const draft = (over: Record<string, unknown>) => ({
      amountFils: null,
      paidFils: null,
      personName: null,
      itemName: null,
      box: "cash",
      effectiveOn: null,
      ...over,
    });
    const response = await apiPost(worker, owner.cookie, DRAFTS, {
      operations: [
        draft({ type: "credit_purchase", amountFils: 10_000, paidFils: 4_000 }),
        draft({ type: "order", amountFils: 40_000 }),
        draft({ type: "order", amountFils: 40_000, paidFils: 10_000 }),
        /* س1: رنا 5.000 في 5/12. */
        draft({ type: "sale", amountFils: 5_000, personName: "رنا", effectiveOn: "2026-12-05" }),
        /* بنزين 10.000 أُلغي: إعادة إدخاله ليست تكراراً؛ والغرض لا يمنع التطابق. */
        draft({ type: "expense", amountFils: 10_000, effectiveOn: "2026-12-10" }),
        draft({ type: "expense", amountFils: 3_000, itemName: "بنزين", effectiveOn: "2026-12-10" }),
      ],
    });
    expect(response.status).toBe(200);
    const { checks } = (await bodyOf(response)) as { checks: Array<Record<string, unknown>> };
    /* كاش 107.500: −4.000 ← 103.500، والطلب بلا مقدم لا يحرّكه، ثم +10.000. */
    expect(checks.slice(0, 3).map(c => c.boxAfterFils)).toEqual([103_500, 103_500, 113_500]);
    expect(checks[3]!.duplicateOf).toMatchObject({ operationId: expect.any(String) });
    expect(checks[4]!.duplicateOf).toBeNull();
    expect(checks[5]!.duplicateOf).toMatchObject({ operationId: expect.any(String) });
    for (const operations of [
      [null],
      [{ type: "حذف" }],
      [draft({ type: "expense", amountFils: "5" })],
      [draft({ type: "sale", personName: 7 })],
      Array.from({ length: 21 }, () => draft({ type: "expense" })),
    ]) {
      expect((await apiPost(worker, owner.cookie, DRAFTS, { operations })).status).toBe(400);
    }
  });

  it("لا مشروع آخر في المسارات: مشروع ثانٍ يرى أرقامه وأسماءه وحدها، وسياق ليس له 404", async () => {
    const other = await freshUser("other");
    /* المشروع الثاني عبر مسار الإعداد: صندوق كاش 50.000 فقط. */
    const setup = await apiPost(worker, other.cookie, "/api/manage-v2/setup", {
      requestId: `setup-${seq}`,
      projectName: "مشروع آخر",
      boxes: [{ kind: "cash", opening: { openingFils: 50_000 } }],
    });
    expect(setup.status).toBe(200);
    const names = (await (await apiGet(worker, other.cookie, NAMES)).json()) as {
      people: string[];
      products: string[];
    };
    expect(names.people).toEqual([]);
    expect(names.products).toEqual([]);
    const figures = (await bodyOf(
      await apiPost(worker, other.cookie, FIGURES, {
        requests: [{ type: "measure", measure: "balance" }],
      }),
    )) as { answers: Array<{ value: { amount: number } | null }> };
    expect(figures.answers[0]!.value?.amount).toBe(50_000);
    /* سياق (workspaceId) ليس للنداء: 404 مثل «لا مشروع»، في المسارات الثلاثة. */
    for (const [path, call] of [
      [
        FIGURES,
        () =>
          apiPost(worker, other.cookie, FIGURES, {
            workspaceId: "not-his",
            requests: [{ type: "measure", measure: "balance" }],
          }),
      ],
      [NAMES, () => apiGet(worker, other.cookie, `${NAMES}?workspaceId=not-his`)],
      [DRAFTS, () => apiPost(worker, other.cookie, DRAFTS, { workspaceId: "not-his", operations: [] })],
    ] as const) {
      const refused = await call();
      expect(refused.status, path).toBe(404);
      expect(((await bodyOf(refused)) as { error: { code: string } }).error.code).toBe("not_found");
    }
    /* الصاحب نفسه لا يُجمع مع الثاني: أسماء الأصحاب ما زالت له وحده. */
    const again = (await (await apiGet(worker, owner.cookie, NAMES)).json()) as { products: string[] };
    expect(again.products.length).toBe(3);
  });

  it("مورد وسائق بلا مشروع مانج: الرفض نفسه (404)", async () => {
    const vendorUser = await freshUser("vendor");
    await withSql(async sql => {
      await sql`INSERT INTO mk_vendor (id, identity_id, display_name, vendor_type, terms_version, verified_status, trust_level, created_at, updated_at)
        VALUES (${"vnd_" + vendorUser.identityId.slice(0, 8)}, ${vendorUser.identityId}, 'مورد', 'shop', 't1', 'pending', 'new', 1, 1)`;
    });
    const admin = await freshUser("admin");
    await withSql(async sql => {
      await sql`INSERT INTO network_membership (identity_id, role, status, granted_by, granted_at)
        VALUES (${admin.identityId}, 'admin', 'active', 'test', 1)`;
    });
    const refs: WorkerRefs = { worker, adminCookie: admin.cookie };
    const driver = await createApprovedDriver(refs, `askf-driver-${seq}@example.test`, `askf-driver-${seq}`);
    for (const cookie of [vendorUser.cookie, driver.cookie]) {
      expect((await apiGet(worker, cookie, NAMES)).status).toBe(404);
      const figures = await apiPost(worker, cookie, FIGURES, {
        requests: [{ type: "measure", measure: "balance" }],
      });
      expect(figures.status).toBe(404);
      expect((await apiPost(worker, cookie, DRAFTS, { operations: [] })).status).toBe(404);
    }
  });

  it("حد في الدقيقة بالطريقة الموجودة: النداء الحادي والثلاثون في الدقيقة 429", async () => {
    const busy = await freshUser("busy");
    const setup = await apiPost(worker, busy.cookie, "/api/manage-v2/setup", {
      requestId: `setup-${seq}`,
      projectName: "مشروع الحد",
      boxes: [{ kind: "cash", opening: { openingFils: 10_000 } }],
    });
    expect(setup.status).toBe(200);
    let last = 200;
    for (let i = 0; i < 31; i += 1) {
      last = (await apiGet(worker, busy.cookie, NAMES)).status;
    }
    expect(last).toBe(429);
    const error = (await bodyOf(await apiGet(worker, busy.cookie, NAMES))) as { error: { code: string } };
    expect(error.error.code).toBe("too_many_requests");
  });
});
