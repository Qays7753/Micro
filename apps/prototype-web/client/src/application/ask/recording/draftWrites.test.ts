/**
 * اختبار ف7: من البطاقة إلى مدخلات الحفظ، والحفظ الواحد بعد الآخر بمفتاح ثابت،
 * ونمط الجملة بلا أسماء ولا مبالغ ولا تواريخ.
 */
import type { AskOperationDraft } from "@micro-domain/ask/index.js";
import { understandMessage } from "@micro-domain/ask/index.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/application/network";
import { NAMES } from "@micro-domain/ask/understanding/sentences.fixture.js";
import {
  assistantSentencePattern,
  planDraftWrites,
  saveDraftWrites,
  type DraftWrite,
  type WriteOutcome,
  type WriteRunner,
} from "./index";
import { createSale, recordPrepayment } from "@/application/manage/api/writes";

vi.mock("@/application/network", () => ({ apiFetch: vi.fn(), newIdempotencyKey: vi.fn(() => "key") }));

/** ربطٌ تجريبي بدوال writes.ts كما سيُربط الباب حين يُسمح زوج البيوتين (انظر index). */
const manageWriteRunner: WriteRunner = async (kind, requestId, input) => {
  if (kind === "order") {
    const done = await createSale({
      requestId,
      ...(input as Omit<Parameters<typeof createSale>[0], "requestId">),
    });
    return {
      outcome: done.outcome,
      result: { operationId: done.result.operationId, data: done.result.data },
    };
  }
  const done = await recordPrepayment({
    requestId,
    ...(input as Omit<Parameters<typeof recordPrepayment>[0], "requestId">),
  });
  return { outcome: done.outcome, result: { operationId: done.result.operationId } } satisfies WriteOutcome;
};

const CATALOG = { ...NAMES, today: "2027-01-15" };

function draftOf(text: string): AskOperationDraft {
  const got = understandMessage({
    text,
    today: CATALOG.today,
    names: NAMES,
    openDraft: null,
    lastAnswer: null,
  });
  const draft = got.operations[0];
  if (!draft) throw new Error(`no draft for: ${text}`);
  return draft;
}

function draft(overrides: Partial<AskOperationDraft>): AskOperationDraft {
  return {
    type: "expense",
    amountFils: 1000,
    unitPriceFils: null,
    quantityMilli: null,
    paidFils: null,
    category: "utilities",
    personName: null,
    itemName: null,
    box: "cash",
    toBox: null,
    effectiveOn: null,
    timeMinutes: null,
    missing: [],
    guessed: [],
    ...overrides,
  };
}

/** مدخلات الكتابات بعد تنفيذها بلا شبكة. */
function inputsOf(plan: ReturnType<typeof planDraftWrites>) {
  if ("blocked" in plan) return plan;
  const done: Array<{
    kind: DraftWrite["kind"];
    requestId: string;
    outcome: { outcome: "applied"; result: { data: { saleId: "sale-1" } } };
  }> = [];
  return plan.writes.map(write => {
    const input = write.input(done);
    done.push({
      kind: write.kind,
      requestId: write.requestId,
      outcome: { outcome: "applied", result: { data: { saleId: "sale-1" } } },
    });
    return { kind: write.kind, requestId: write.requestId, input };
  });
}

describe("من البطاقة إلى مدخلات الحفظ", () => {
  it("مصروف وشراء بالدين وبيع وتحويل بمدخلات دوال الحفظ", () => {
    expect(inputsOf(planDraftWrites(draftOf("سجل مصروف كهربا 20 كاش"), "k1", CATALOG))).toEqual([
      {
        kind: "expense",
        requestId: "ask-k1-0",
        input: { amountFils: 20000, category: "utilities", payment: { type: "full" }, source: "cash" },
      },
    ]);
    expect(inputsOf(planDraftWrites(draftOf("اشتريت طحين 10 من ابو علي بالدين"), "k2", CATALOG))).toEqual([
      {
        kind: "credit_purchase",
        requestId: "ask-k2-0",
        input: {
          amountFils: 10000,
          category: "materials_packaging",
          payment: { type: "credit" },
          supplierName: "أبو علي",
        },
      },
    ]);
    expect(inputsOf(planDraftWrites(draftOf("بعت كيكة 15 كاش"), "k3", CATALOG))).toEqual([
      {
        kind: "sale_delivered",
        requestId: "ask-k3-0",
        input: {
          lines: [{ productId: "p-cake", quantityMilli: 1000 }],
          plannedDeliveryOn: "2027-01-15",
          finalPriceFils: 15000,
        },
      },
    ]);
    expect(inputsOf(planDraftWrites(draftOf("حولت 10 من الكاش للحساب"), "k4", CATALOG))).toEqual([
      {
        kind: "transfer",
        requestId: "ask-k4-0",
        input: { fromBox: "cash", toBox: "account", amountFils: 10000 },
      },
    ]);
  });

  it("مصروف جزئي، ومن المال الخاص، وتاريخ مدخل", () => {
    expect(
      inputsOf(planDraftWrites(draft({ paidFils: 4000, effectiveOn: "2027-01-10" }), "k", CATALOG)),
    ).toEqual([
      {
        kind: "expense",
        requestId: "ask-k-0",
        input: {
          amountFils: 1000,
          category: "utilities",
          payment: { type: "partial", paidFils: 4000 },
          source: "cash",
          effectiveOn: "2027-01-10",
        },
      },
    ]);
    expect(inputsOf(planDraftWrites(draft({ box: "personal" }), "k", CATALOG))).toEqual([
      {
        kind: "expense",
        requestId: "ask-k-0",
        input: { amountFils: 1000, category: "utilities", payment: { type: "full" }, source: "personal" },
      },
    ]);
  });

  it("تحصيل وسداد وسحب وإيداع وموعد دفع", () => {
    expect(inputsOf(planDraftWrites(draftOf("حصّلت 10 من رنا كاش"), "k", CATALOG))).toEqual([
      {
        kind: "collect",
        requestId: "ask-k-0",
        input: { amountFils: 10000, box: "cash", counterpartyName: "رنا" },
      },
    ]);
    expect(
      inputsOf(
        planDraftWrites(draft({ type: "pay_debt", amountFils: 5000, personName: "أبو علي" }), "k", CATALOG),
      ),
    ).toEqual([
      {
        kind: "pay_debt",
        requestId: "ask-k-0",
        input: { amountFils: 5000, box: "cash", counterpartyName: "أبو علي" },
      },
    ]);
    expect(inputsOf(planDraftWrites(draft({ type: "withdrawal" }), "k", CATALOG))).toEqual([
      {
        kind: "withdrawal",
        requestId: "ask-k-0",
        input: { amountFils: 1000, box: "cash", type: { type: "personal" } },
      },
    ]);
    expect(
      inputsOf(planDraftWrites(draft({ type: "withdrawal", personName: "أبو علي" }), "k", CATALOG)),
    ).toEqual([
      {
        kind: "withdrawal",
        requestId: "ask-k-0",
        input: { amountFils: 1000, box: "cash", type: { type: "loan_given", name: "أبو علي" } },
      },
    ]);
    expect(inputsOf(planDraftWrites(draft({ type: "deposit" }), "k", CATALOG))).toEqual([
      {
        kind: "deposit",
        requestId: "ask-k-0",
        input: { amountFils: 1000, box: "cash", source: { type: "personal" } },
      },
    ]);
    expect(
      inputsOf(
        planDraftWrites(
          draft({ type: "pay_schedule", amountFils: null, personName: "الايجار" }),
          "k",
          CATALOG,
        ),
      ),
    ).toEqual([
      {
        kind: "pay_schedule",
        requestId: "ask-k-0",
        input: { scheduleId: "s-rent", dueOns: ["2027-01-15"], box: "cash" },
      },
    ]);
  });

  it("طلب جديد بوقته، ثم دفعة مقدمة تحتاج معرّف البيع المحفوظ", () => {
    const order = draft({
      type: "order",
      amountFils: 10000,
      paidFils: 3000,
      personName: "رنا",
      itemName: "كيكة",
      effectiveOn: "2027-01-16",
      timeMinutes: 600,
    });
    expect(inputsOf(planDraftWrites(order, "k", CATALOG))).toEqual([
      {
        kind: "order",
        requestId: "ask-k-0",
        input: {
          lines: [{ productId: "p-cake", quantityMilli: 1000 }],
          plannedDeliveryOn: "2027-01-16",
          plannedTimeMinutes: 600,
          finalPriceFils: 10000,
          customerName: "رنا",
        },
      },
      {
        kind: "prepayment",
        requestId: "ask-k-1",
        input: { saleId: "sale-1", amountFils: 3000, box: "cash" },
      },
    ]);
    const plan = planDraftWrites(order, "k", CATALOG);
    if ("blocked" in plan) throw new Error("expected writes");
    expect(plan.writes[1]?.input([])).toBeNull();
  });

  it("بطاقة بنقص لا تُحفظ، ولا بيع بلا منتج ولا وصف، ولا موعد بلا سجل، ولا تحصيل بلا مبلغ", () => {
    expect(planDraftWrites(draftOf("سجل مصروف 20 كاش"), "k", CATALOG)).toEqual({ blocked: "missing" });
    expect(planDraftWrites(draft({ missing: ["box"] }), "k", CATALOG)).toEqual({ blocked: "missing" });
    expect(planDraftWrites(draftOf("بعت 20 كاش"), "k", CATALOG)).toEqual({ blocked: "item" });
    expect(
      planDraftWrites(draft({ type: "pay_schedule", amountFils: null, personName: "نوفي" }), "k", CATALOG),
    ).toEqual({
      blocked: "schedule",
    });
    expect(planDraftWrites(draft({ type: "collect", amountFils: null }), "k", CATALOG)).toEqual({
      blocked: "amount",
    });
    expect(planDraftWrites(draft({ box: null }), "k", CATALOG)).toEqual({ blocked: "box" });
    // مدفوع جزئياً بلا مصدر معروف: المال المدفوع جاء من حيث لا يُعرف، فلا يُحفظ.
    expect(planDraftWrites(draft({ box: null, paidFils: 4000 }), "k", CATALOG)).toEqual({
      blocked: "box",
    });
  });
});

describe("الحفظ الواحد بعد الآخر", () => {
  afterEach(() => vi.restoreAllMocks());

  function twoWrites(): DraftWrite[] {
    const plan = planDraftWrites(
      draft({
        type: "order",
        paidFils: 3000,
        personName: "رنا",
        itemName: "كيكة",
        effectiveOn: "2027-01-16",
      }),
      "k",
      CATALOG,
    );
    if ("blocked" in plan) throw new Error("expected writes");
    return plan.writes;
  }

  it("مفتاح ثابت لكل كتابة، يُعاد عند إعادة المحاولة", () => {
    const first = inputsOf(planDraftWrites(draftOf("سجل مصروف كهربا 20 كاش"), "k", CATALOG));
    const again = inputsOf(planDraftWrites(draftOf("سجل مصروف كهربا 20 كاش"), "k", CATALOG));
    expect(again).toEqual(first);
    expect(twoWrites().map(write => write.requestId)).toEqual(["ask-k-0", "ask-k-1"]);
  });

  it("فشل الثانية يبقي الأولى محفوظة ويذكر ما بقي", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const run: WriteRunner = async (kind, requestId, input) => {
      calls.push([requestId, input]);
      if (kind === "prepayment") throw new Error("network");
      return { outcome: "applied", result: { operationId: "op-1", data: { saleId: "sale-1" } } };
    };
    const result = await saveDraftWrites(twoWrites(), run);
    expect(result.done.map(done => done.kind)).toEqual(["order"]);
    expect(result.failed?.index).toBe(1);
    // إعادة المحاولة بالمفتاح نفسه: الأولى تعود بإعادة نداء، والثانية تنجح.
    const retry = await saveDraftWrites(twoWrites(), async (kind, requestId, input) => {
      calls.push([requestId, input]);
      return {
        outcome: kind === "order" ? "replay" : "applied",
        result: { operationId: "op-1", data: { saleId: "sale-1" } },
      };
    });
    expect(retry.failed).toBeNull();
    expect(retry.done.map(done => [done.kind, done.requestId, done.outcome.outcome])).toEqual([
      ["order", "ask-k-0", "replay"],
      ["prepayment", "ask-k-1", "applied"],
    ]);
    expect(calls.map(([requestId]) => requestId)).toEqual(["ask-k-0", "ask-k-1", "ask-k-0", "ask-k-1"]);
  });

  it("التنفيذ بدوال writes.ts وحدها: الطلب بوقته ومفتاحه يمرّان إلى الخادم", async () => {
    const fetchMock = vi.mocked(apiFetch);
    fetchMock.mockResolvedValue({
      outcome: "applied",
      result: { operationId: "op-1", data: { saleId: "sale-9" } },
    });
    const plan = planDraftWrites(
      draft({
        type: "order",
        amountFils: 10000,
        paidFils: 3000,
        personName: "رنا",
        itemName: "كيكة",
        effectiveOn: "2027-01-16",
        timeMinutes: 600,
      }),
      "k",
      CATALOG,
    );
    if ("blocked" in plan) throw new Error("expected writes");
    const result = await saveDraftWrites(plan.writes, manageWriteRunner);
    expect(result.failed).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/manage-v2/sale-create",
      expect.objectContaining({ body: expect.stringContaining('"plannedTimeMinutes":600') }),
      { idempotencyKey: "ask-k-0" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/manage-v2/prepayment", expect.anything(), {
      idempotencyKey: "ask-k-1",
    });
    const prepayment = fetchMock.mock.calls[1]?.[1] as { body: string };
    expect(JSON.parse(prepayment.body)).toEqual({
      requestId: "ask-k-1",
      saleId: "sale-9",
      amountFils: 3000,
      box: "cash",
    });
  });
});

describe("نمط الجملة المحفوظ", () => {
  it("بلا أسماء ولا مبالغ ولا تواريخ، ويبقى القصد بكلماته", () => {
    expect(assistantSentencePattern("بعت كيكة لرنا بـ5 دنانير", NAMES, CATALOG.today)).toBe("بعت");
    expect(assistantSentencePattern("حصّلت 10 من رنا كاش", NAMES, CATALOG.today)).toBe("حصلت كاش");
    expect(assistantSentencePattern("سجل مصروف كهربا 20 الشهر الماضي", NAMES, CATALOG.today)).toBe(
      "سجل مصروف كهربا",
    );
    expect(assistantSentencePattern("حولت 10 من الكاش للحساب", NAMES, CATALOG.today)).toBe(
      "حولت من الكاش للحساب",
    );
  });
});
