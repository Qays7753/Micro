/*
 * أمر «اسأل مايكرو» النسخة الثالثة (2/1/2027) — ج10: النوع `page` يفتح صفحته
 * ولا يسجّل شيئاً، والشخص المسمّى بثقة يُسمّى في السطر؛ و«خصمت لسلمى دينارين»
 * تفتح صفحة الطلبات بدل «لا جواب بعد». الفهم الحقيقي حيث ينتج الحالة.
 */
import { describe, expect, it } from "vitest";
import { understandMessage, type AskNamesResponse, type AskUnderstanding } from "@micro-domain/ask/index.js";
import { routeUnderstanding, type AskQuestionContext } from "./askQuestion";

const names: AskNamesResponse = {
  people: [
    { name: "سلمى", owesMe: true, iOwe: false },
    { name: "سامر", owesMe: true, iOwe: false },
  ],
  products: [{ id: "p1", name: "كيكة" }],
  components: [],
  schedules: [],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};
const ctx: AskQuestionContext = { names, today: "2027-01-15", lastAnswer: null, labels: {} };
const api = {
  postFigures: async () => {
    throw new Error("لا طلب أرقام لفعل ذي صفحة");
  },
};

function understanding(patch: Partial<AskUnderstanding>): AskUnderstanding {
  return {
    kind: "page",
    source: "assistant",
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
    page: null,
    ...patch,
  };
}

async function route(text: string) {
  const got = understandMessage({ text, today: ctx.today, names, openDraft: null, lastAnswer: null });
  return { got, outcome: await routeUnderstanding(got, text, ctx, api) };
}

describe("ج10: النوع page يفتح الصفحة ولا يسجّل", () => {
  it("«سلّمت طلب سلمى» و«شطبت دين سلمى» و«الطلبية انلغت»: سطر وزرّه يفتح الصفحة، والشخص المسمّى في السطر، ولا بطاقة", async () => {
    const delivered = await route("سلّمت طلب سلمى");
    expect(delivered.got.kind).toBe("page");
    expect(delivered.outcome).toEqual({
      kind: "line",
      line: {
        text: "هذا يتم من صفحة طلب سلمى، حتى ترى أثره قبل التأكيد.",
        buttons: ["افتح الصفحة"],
        page: "/manage/tracker?mode=list",
      },
    });
    const writtenOff = await route("شطبت دين سلمى");
    expect(writtenOff.outcome).toEqual({
      kind: "line",
      line: {
        text: "هذا يتم من صفحة لن يُحصَّل، حتى ترى أثره قبل التأكيد.",
        buttons: ["افتح الصفحة"],
        page: "/manage/op/write-off",
      },
    });
    const cancelled = await route("الطلبية انلغت");
    expect(cancelled.outcome).toEqual({
      kind: "line",
      line: {
        text: "هذا يتم من صفحة الطلبات، حتى ترى أثره قبل التأكيد.",
        buttons: ["افتح الصفحة"],
        page: "/manage/tracker?mode=list",
      },
    });
    // لا بطاقة ولا عملية: سطر وضمير الصفحة فقط.
    for (const { got, outcome } of [delivered, writtenOff, cancelled]) {
      expect(outcome.kind).toBe("line");
      expect(got.operations).toEqual([]);
    }
  });

  it("فهم من المساعد بالشكل نفسه: الصفحة من الحقل page والشخص من filter، وبلا page «لم يُفهم»", async () => {
    const outcome = await routeUnderstanding(
      understanding({ page: "return", filter: { personName: "سامر" } }),
      "مرتجع",
      ctx,
      api,
    );
    expect(outcome).toEqual({
      kind: "line",
      line: {
        text: "هذا يتم من صفحة طلب سامر، حتى ترى أثره قبل التأكيد.",
        buttons: ["افتح الصفحة"],
        page: "/manage/tracker?mode=list",
      },
    });
    const future = await routeUnderstanding(understanding({ page: "future_payment" }), "بدي أدفع", ctx, api);
    expect(future.kind === "line" && future.line.page).toBe("/manage/payment-dates");
    const missing = await routeUnderstanding(understanding({}), "...", ctx, api);
    expect(missing.kind === "line" && missing.line.notUnderstood).toBe(true);
  });

  it("«خصمت لسلمى دينارين» تفتح صفحة الطلبات بدل «لا جواب بعد»، ولا تُسجّل عملية", async () => {
    const { got, outcome } = await route("خصمت لسلمى دينارين");
    expect(got.special).toBe("discount");
    expect(outcome).toEqual({
      kind: "line",
      line: {
        text: "هذا يتم من صفحة الطلبات، حتى ترى أثره قبل التأكيد.",
        buttons: ["افتح الصفحة"],
        page: "/manage/tracker?mode=list",
      },
    });
  });
});
