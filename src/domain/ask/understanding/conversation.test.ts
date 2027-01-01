/**
 * ما ظهر عند تشغيل الشاشة: العناوين المعتمدة تُفهم كما كُتبت، والرسالة القصيرة بعد جواب
 * لا تُعدّ متابعة إلا إن بُنيت عليه. المتوقع هنا من المعنى لا من ناتج الكود.
 */
import { describe, expect, it } from "vitest";
import type { AskNamesResponse } from "../contract.js";
import type { AskOperationDraft, AskUnderstanding } from "../conversation.js";
import { ASK_QUESTIONS } from "../questions.js";
import { NAMES, TODAY } from "./sentences.fixture.js";
import { understandMessage, type AskLastAnswer } from "./understand.js";

const SHOP: AskNamesResponse = {
  ...NAMES,
  people: [
    ...NAMES.people,
    { name: "كهرباء", owesMe: false, iOwe: true },
    { name: "سارة", owesMe: true, iOwe: false },
  ],
  products: [...NAMES.products, { id: "p-choc", name: "كيك شوكولاتة" }],
  components: ["الطحين"],
};
const LAST: AskLastAnswer = {
  questionIds: [11],
  period: { kind: "month", from: "2026-12-01", to: "2026-12-31" },
  filter: {},
  params: {},
  topic: null,
};

function understand(
  text: string,
  lastAnswer: AskLastAnswer | null = null,
  openDraft: AskOperationDraft | null = null,
): AskUnderstanding {
  return understandMessage({ text, today: TODAY, names: SHOP, openDraft, lastAnswer });
}

/** العنوان كما يكتبه المستخدم: مكان الاسم والمنتج والمكوّن والنوع قيمة من مشروعه. */
function written(title: string): string {
  return (
    title
      .replace("[نوع]", "الكهرباء")
      // «رنا» اسمان ثلاثة في هذا المشروع (رنا، رنا العبادي، رنا الحسن) فيسأل العنوان أيّهم (أمر 1/1/2027، 3أ)؛
      // والعنوان يُختبر بصيغته، فالاسم هنا اسم وحيد لا يسأل عنه.
      .replace(/\[اسم[^\]]*\]/u, "سامر")
      .replace("[منتج]", "الكنافة")
      .replace("[مكوّن]", "الطحين")
  );
}

describe("عناوين الأسئلة المعتمدة", () => {
  it.each(ASK_QUESTIONS.map(question => [question.id, written(question.title)] as const))(
    "س%i «%s» يُفهم برقمه وحده",
    (id, text) => {
      for (const last of [null, LAST]) {
        const got = understand(text, last);
        expect({ kind: got.kind, ids: got.questionIds, sure: got.confident, unread: got.unread }).toEqual({
          kind: "question",
          ids: [id],
          sure: true,
          unread: [],
        });
      }
    },
  );

  it("لا يضيف العنوان تصفية لم تُذكر", () => {
    expect(understand("كم الرصيد في الكاش وفي الحساب؟").filter).toEqual({});
    expect(understand("كم متوسط المصاريف اليومية؟").filter).toEqual({});
    expect(understand("كم متوسط المبيعات اليومية؟").filter).toEqual({});
    expect(understand("كم المصروف على الكهرباء؟").filter).toEqual({ category: "utilities" });
  });
});

describe("بعد جواب سابق", () => {
  it.each([
    "والشهر الماضي؟",
    "طيب وبالحساب؟",
    "ومن أول السنة؟",
    "لماذا؟",
    "طيب ليش؟",
    "مين كمان؟",
    "ورنا؟",
    "الكنافة",
    "مبارح",
    "اشرحلي",
    "كيف حسبتها؟",
  ])("«%s» متابعة", text => {
    const got = understand(text, LAST);
    expect([got.kind, got.questionIds]).toEqual(["followup", [11]]);
  });

  it("«وبالحساب» يبدّل الصندوق، والفترة المذكورة تحل محل السابقة", () => {
    expect(understand("طيب وبالحساب؟", LAST).filter).toEqual({ box: "account" });
    expect(understand("ومن أول السنة؟", LAST).period?.from).toBe("2027-01-01");
  });

  it.each([
    ["كم معي بالصندوق؟", 2],
    ["كم بعت اليوم؟", 85],
    ["كم علي؟", 45],
    ["كم المستحق عليّ، ولمن؟", 45],
  ] as const)("«%s» سؤال جديد", (text, id) => {
    const got = understand(text, LAST);
    expect([got.kind, got.questionIds]).toEqual(["question", [id]]);
  });

  it.each(["صرفت 12 كهرباء كاش", "كهربا 20", "بعت كنافة بـ5"])("«%s» تسجيل لا متابعة", text => {
    expect(understand(text, LAST).kind).toBe("record");
  });

  it.each([
    ["انصحني", "advice"],
    ["كيف أزيد ربحي؟", "advice"],
    ["شو يعني صافي الربح", "term"],
    ["مرحبا", "smalltalk"],
    ["شكرا", "smalltalk"],
  ] as const)("«%s» %s", (text, kind) => {
    expect(understand(text, LAST).kind).toBe(kind);
  });

  it.each(["شو أخبار الطقس", "blabla كلام", "زنبق"])("«%s» لا يعيد الجواب السابق", text => {
    const got = understand(text, LAST);
    expect(got.questionIds).toEqual([]);
    expect(got.kind).not.toBe("followup");
  });
});

describe("التسجيل", () => {
  it("كمية منتج اسمه من كلمتين ليست مبلغاً", () => {
    const [sale] = understand("بعت 2 كيك شوكولاتة بـ10 دنانير كاش").operations;
    expect(sale).toMatchObject({ type: "sale", quantityMilli: 2000, amountFils: 10000, box: "cash" });
    const [order] = understand("طلب من سارة 3 كيك شوكولاتة غداً").operations;
    expect(order).toMatchObject({ type: "order", quantityMilli: 3000, amountFils: null, personName: "سارة" });
    expect(order?.missing).toContain("amount");
  });

  it("الباقي دين بلا مبلغ لا يُسقط بصمت", () => {
    const got = understand("صرفت 100 كهرباء من الحساب وباقي دين");
    expect([got.confident, got.unread]).toEqual([false, ["دين"]]);
    const sale = understand("بعت كيك شوكولاتة بـ10 كاش وباقي دين");
    expect([sale.confident, sale.unread]).toEqual([false, ["دين"]]);
  });

  it("نوع المصروف لا يُسجَّل اسم مورد", () => {
    const [expense] = understand("صرفت 10 كهرباء كاش").operations;
    expect(expense).toMatchObject({ type: "expense", category: "utilities", personName: null });
  });

  it("«بنزين» يجيب عن النوع الناقص في البطاقة", () => {
    const [draft] = understand("صرفت 10 كاش").operations;
    expect(draft?.missing).toContain("category");
    const edited = understand("بنزين", null, draft ?? null);
    expect(edited.kind).toBe("edit");
    expect(edited.operations[0]).toMatchObject({ category: "transport", missing: [] });
  });

  it("«ألغِ البيع» توجيه إلى الإلغاء لا سؤال مبيعات", () => {
    expect(understand("ألغِ البيع")).toMatchObject({ special: "cancel_order", questionIds: [] });
  });
});

it("«كم ديوني؟» يسأل: ما لي أم ما عليّ؟", () => {
  const { choice } = understand("كم ديوني؟");
  expect(choice?.reason).toBe("which_question");
  expect(choice?.options.map(option => option.understanding.questionIds)).toEqual([[38], [45]]);
});

it("«وهو قديش عليه؟» للاسم المذكور في الجواب السابق، وبلا اسم لا يُجاب بثقة", () => {
  const person = { ...LAST, questionIds: [56], params: { personName: "رنا" }, filter: { personName: "رنا" } };
  const got = understand("وهو قديش عليه؟", person);
  expect(got).toMatchObject({ kind: "followup", questionIds: [42], confident: true });
  expect(got.params.personName).toBe("رنا");
  expect(understand("وهو قديش عليه؟", LAST).confident).toBe(false);
});
