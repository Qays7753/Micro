/*
 * ح2 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): منطق السؤال والجواب
 * بلا DOM ولا شبكة. الفهم الحقيقي يُستعمل حيث ينتج الحالة، وفهم مصنوع حيث لا
 * ينتجه الفهم من نص (سؤال ناقصه منتج، وخيار `choice`) لأن الشاشة يجب أن تعمل
 * مع كل شكل من أشكال العقد.
 */
import { describe, expect, it } from "vitest";
import type {
  AskFigureAnswer,
  AskFigureRequest,
  AskNamesResponse,
  AskUnderstanding,
} from "@micro-domain/ask/index.js";
import { ApiError } from "./askApi";
import {
  answerUnderstanding,
  choiceUnderstanding,
  fillNeed,
  readNeedValue,
  type AskQuestionContext,
} from "./askQuestion";

const TODAY = "2027-01-15";
const names: AskNamesResponse = {
  people: [{ name: "رنا", owesMe: true, iOwe: false }],
  products: [
    { id: "p1", name: "كيك شوكولاتة" },
    { id: "p2", name: "كيك فانيليا" },
  ],
  components: ["طحين"],
  schedules: [],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};
const ctx: AskQuestionContext = {
  names,
  today: TODAY,
  lastAnswer: null,
  labels: { rent: "إيجار", cash: "الكاش", account: "الحساب" },
};

function understanding(patch: Partial<AskUnderstanding>): AskUnderstanding {
  return {
    kind: "question",
    source: "micro",
    confident: true,
    questionIds: [],
    period: null,
    compare: null,
    filter: {},
    params: {},
    operations: [],
    topic: null,
    choice: null,
    unread: [],
    ...patch,
  };
}

function answer(amount: number): AskFigureAnswer {
  return {
    status: "ok",
    period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
    value: { unit: "fils", amount },
    rows: [],
    rowsTotal: 0,
    operations: [],
    operationsTotal: 0,
    facts: {},
    gaps: [],
  };
}

function fakeApi(reply: (requests: AskFigureRequest[]) => AskFigureAnswer[] | Error) {
  const calls: AskFigureRequest[][] = [];
  const api = {
    postFigures: async (requests: AskFigureRequest[]) => {
      calls.push(requests);
      const result = reply(requests);
      if (result instanceof Error) throw result;
      return { answers: result };
    },
  };
  return { api, calls };
}

describe("ح2 — من الفهم إلى الجواب", () => {
  it("سؤالان في رسالة (الفهم يسأل أيّهما): جوابان بالترتيب من نداء واحد بطلبات السؤالين", async () => {
    const { api, calls } = fakeApi(requests => requests.map(() => answer(1000)));
    const outcome = await answerUnderstanding(
      understanding({
        questionIds: [11, 85],
        period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
        choice: {
          reason: "which_question",
          options: [
            { label: "كم صافي الربح هذا الشهر؟", understanding: understanding({ questionIds: [11] }) },
            { label: "كم مبيعات هذا الشهر؟", understanding: understanding({ questionIds: [85] }) },
          ],
        },
      }),
      ctx,
      api,
    );
    expect(outcome.kind).toBe("answers");
    if (outcome.kind !== "answers") return;
    expect(outcome.items.map(item => item.questionId)).toEqual([11, 85]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([
      {
        type: "measure",
        measure: "net_profit",
        period: { kind: "month", from: "2027-01-01", to: "2027-01-31" },
      },
      { type: "measure", measure: "sales", period: { kind: "month", from: "2027-01-01", to: "2027-01-31" } },
    ]);
    expect(outcome.items[0]!.text).toBe("صافي ربحك هذا الشهر 1.000.");
  });

  it("سؤال ناقصه منتج: يسأل بأزرار أسماء المنتجات (وقيمها معرّفاتها)، ولا يُرسل طلب ناقص", async () => {
    const { api, calls } = fakeApi(() => [answer(1000)]);
    const outcome = await answerUnderstanding(understanding({ questionIds: [64], params: {} }), ctx, api);
    expect(outcome.kind).toBe("ask");
    if (outcome.kind !== "ask") return;
    expect(outcome.ask.text).toBe("أي منتج؟");
    expect(outcome.ask.buttons).toEqual(["كيك شوكولاتة", "كيك فانيليا"]);
    expect(outcome.ask.values).toEqual(["p1", "p2"]);
    expect(calls).toHaveLength(0);
    /* الضغط يملأ الخانة في الفهم ويكمل: طلب واحد بمعرّف المنتج. */
    expect(outcome.ask.pending.kind).toBe("missing");
    if (outcome.ask.pending.kind !== "missing") return;
    const filled = fillNeed(outcome.ask.pending.understanding, "productId", "p2");
    expect(filled.params.productId).toBe("p2");
    const next = await answerUnderstanding(filled, ctx, api);
    expect(next.kind).toBe("answers");
    expect(calls[0]).toEqual([{ type: "measure", measure: "unit_profit", filter: { productId: "p2" } }]);
  });

  it("choice: أزرارها عناوين الخيارات، وفهم الخيار المضغوط هو ما يكمل", async () => {
    const { api } = fakeApi(() => [answer(1000)]);
    const chosen = understanding({ questionIds: [42], params: { personName: "رنا" } });
    const outcome = await answerUnderstanding(
      understanding({
        confident: false,
        questionIds: [42],
        choice: { reason: "which_person", options: [{ label: "رنا", understanding: chosen }] },
      }),
      ctx,
      api,
    );
    expect(outcome.kind).toBe("ask");
    if (outcome.kind !== "ask") return;
    expect(outcome.ask.text).toBe("هل تقصد:");
    expect(outcome.ask.buttons).toEqual(["رنا"]);
    if (outcome.ask.pending.kind !== "choice") throw new Error("expected choice");
    expect(choiceUnderstanding(outcome.ask.pending, 0)).toEqual(chosen);
    expect(choiceUnderstanding(outcome.ask.pending, 3)).toBeNull();
  });

  it("لم يُفهم: النص المعتمد مع [كل الأسئلة]، ولا نداء للأرقام", async () => {
    const { api, calls } = fakeApi(() => [answer(1000)]);
    const outcome = await answerUnderstanding(understanding({ confident: false }), ctx, api);
    expect(outcome.kind).toBe("line");
    if (outcome.kind !== "line") return;
    expect(outcome.line.text).toBe("لم أفهم السؤال. اكتبه بطريقة أخرى، أو اختر من الأسئلة.");
    expect(outcome.line.buttons).toEqual(["كل الأسئلة"]);
    expect(calls).toHaveLength(0);
  });

  it("انقطاع الاتصال وخطأ الخادم وجلوس منتهية: ثلاث نتائج مختلفة لا جواب فيها", async () => {
    const offline = await answerUnderstanding(
      understanding({ questionIds: [11] }),
      ctx,
      fakeApi(() => new TypeError("x")).api,
    );
    expect(offline.kind).toBe("offline");
    const failed = await answerUnderstanding(
      understanding({ questionIds: [11] }),
      ctx,
      fakeApi(() => new ApiError(500, { code: "internal", message: "خطأ" })).api,
    );
    expect(failed.kind).toBe("failed");
    const signedOut = await answerUnderstanding(
      understanding({ questionIds: [11] }),
      ctx,
      fakeApi(() => new ApiError(401, { code: "unauthorized", message: "لا جلسة" })).api,
    );
    expect(signedOut.kind).toBe("signed-out");
  });

  it("القيمة المكتوبة لسؤال ينقصه مبلغ أو نسبة: 20 ديناراً 20000 فلس، و30% 3000", () => {
    expect(readNeedValue("newPriceFils", "20", names)).toBe("20000");
    expect(readNeedValue("newPriceFils", "عشرين", names)).not.toBeNull();
    expect(readNeedValue("markupCenti", "30%", names)).toBe("3000");
    expect(readNeedValue("newPriceFils", "ما بعرف", names)).toBeNull();
  });

  it("فترة المستخدم غير شهر اليوم تحل محل «هذا الشهر»؛ وشهر اليوم يبقى كما هو", async () => {
    const { api } = fakeApi(requests => requests.map(request => answer(1000)));
    const now = await answerUnderstanding(
      understanding({ questionIds: [11], period: { kind: "month", from: "2027-01-01", to: "2027-01-31" } }),
      ctx,
      api,
    );
    const last = await answerUnderstanding(
      understanding({ questionIds: [11], period: { kind: "month", from: "2026-12-01", to: "2026-12-31" } }),
      ctx,
      api,
    );
    expect(now.kind === "answers" ? now.items[0]!.text : "").toBe("صافي ربحك هذا الشهر 1.000.");
    expect(last.kind === "answers" ? last.items[0]!.text : "").toBe("صافي ربحك في شهر 12/2026: 1.000.");
  });
});
