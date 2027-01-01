/*
 * ح4 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): دوال بطاقة التسجيل النقية.
 *
 * القبول من الأمر: سؤال واحد في كل مرة لما في `missing` بنصوص القسم 3 المعتمدة
 * وأزرارها بأسماء المشروع؛ و«تأكّد منه» لكل حقل في `guessed`؛ وملاحظات
 * `draft-check` بنصوصها المعتمدة (التكرار والصندوق السالب وأكثر من المستحق
 * والاسم الجديد والموعد)؛ و«تأكيد» لا يعمل قبل حلّ الناقص والمراجعة الصريحة
 * حيث يلزم (كلمات لم تُقرأ أو فهم غير واثق)؛ وسؤال «للمجموع أم لكل وحدة؟»
 * لمبلغ بيع غامض؛ ومصروف لم يُدفع منه شيء يصير شراءً بالدين بأسأل عن اسم صاحبه.
 */
import { describe, expect, it } from "vitest";
import type { AskDraftCheck, AskOperationDraft, AskNamesResponse } from "@micro-domain/ask/index.js";
import {
  answerQuestion,
  cardRows,
  cardTitle,
  markReviewed,
  newCard,
  nextQuestion,
  reviewQuestion,
  setField,
  type AskCard,
} from "./askCard";
import { typedAnswer } from "./askCardAnswers";
import { ammanClock, canConfirm, checkNotices, noticeAction, type CardNotice } from "./askCardChecks";
import { EXPENSE_CATEGORY_KEYS } from "./askTexts";
import type { AskQuestionContext } from "./askQuestion";

const TODAY = "2027-01-15";

const NAMES: AskNamesResponse = {
  people: [
    { name: "رنا", owesMe: true, iOwe: false },
    { name: "سارة", owesMe: false, iOwe: true },
    { name: "هلا", owesMe: false, iOwe: false },
  ],
  products: [
    { id: "p1", name: "كيك شوكولاتة" },
    { id: "p2", name: "كيك فانيليا" },
  ],
  components: ["طحين"],
  schedules: [
    { id: "s1", name: "اشتراك إنترنت" },
    { id: "s2", name: "رخصة" },
  ],
  boxes: ["cash", "account"],
  firstOperationOn: "2026-11-01",
};

/** أسماء أنواع المصروف كما يمرّرها الهاتف من كتالوج مانج (مفتاح ← اسم). */
const LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  EXPENSE_CATEGORY_KEYS.map((key, index) => [key, `نوع ${index + 1}`]),
);

const ctx: AskQuestionContext = { names: NAMES, today: TODAY, lastAnswer: null, labels: LABELS };

function draft(partial: Partial<AskOperationDraft>): AskOperationDraft {
  return {
    type: "expense",
    amountFils: null,
    unitPriceFils: null,
    quantityMilli: null,
    paidFils: null,
    category: null,
    personName: null,
    itemName: null,
    box: null,
    toBox: null,
    effectiveOn: null,
    timeMinutes: null,
    missing: [],
    guessed: [],
    ...partial,
  };
}

const expense = (missing: AskOperationDraft["missing"], extra: Partial<AskOperationDraft> = {}) =>
  draft({ type: "expense", missing, ...extra });

/** يبني بطاقة في مرحلة المراجعة بفحص لكل عملية. */
function reviewedCard(
  operations: AskOperationDraft[],
  checks: Array<AskDraftCheck | null>,
  unread: string[] = [],
  confident = true,
): AskCard {
  const card = newCard("c1", operations, unread, confident);
  return { ...card, checks, reviewed: true, phase: "review" };
}

const NO_CHECK: AskDraftCheck = {
  duplicateOf: null,
  boxAfterFils: null,
  outstandingFils: null,
  personKnown: null,
  dueSchedule: null,
};

describe("ح4 — سؤال واحد في كل مرة بنصوص القسم 3", () => {
  it("المصروف: كم المبلغ؟ ثم ما نوع المصروف؟ بأنواع مايكرو، ثم من أين دفعت؟ بأزرارها الأربعة", () => {
    let card = newCard("c1", [expense(["amount", "category", "box"])], [], true);
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "amount",
      text: "كم المبلغ؟",
      buttons: [],
    });
    card = setField(card, 0, "amount", "5", ctx);
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "category",
      text: "ما نوع المصروف؟",
      buttons: EXPENSE_CATEGORY_KEYS.map(key => LABELS[key]),
    });
    card = setField(card, 0, "category", LABELS.utilities!, ctx);
    expect(card.operations[0]?.category).toBe("utilities");
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "box",
      text: "من أين دفعت؟",
      buttons: ["الكاش", "الحساب", "من مالي الخاص", "لم أدفع بعد"],
    });
    card = answerQuestion(card, nextQuestion(card, ctx)!, "الكاش", ctx);
    expect(card.operations[0]).toMatchObject({ box: "cash", missing: [] });
    expect(nextQuestion(card, ctx)).toBeNull();
  });

  it("المصروف الذي لم يُدفع منه شيء: يصير شراءً بالدين بلا صندوق، ويسأل «لمن الباقي؟» بأسماء المشروع", () => {
    let card = newCard(
      "c1",
      [draft({ type: "expense", amountFils: 5000, category: "utilities", missing: ["box"] })],
      [],
      true,
    );
    card = answerQuestion(card, nextQuestion(card, ctx)!, "لم أدفع بعد", ctx);
    expect(card.operations[0]).toMatchObject({
      type: "credit_purchase",
      paidFils: 0,
      box: null,
      missing: ["person"],
    });
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "person",
      text: "لمن الباقي؟",
      buttons: [],
    });
    card = setField(card, 0, "person", "مخبز الحكيم", ctx);
    expect(nextQuestion(card, ctx)).toBeNull();
  });

  it("التحصيل: «ممن حصّلت؟» بمن عليهم مستحقات فقط، ثم «أين وضعت المبلغ؟» [الكاش] [الحساب]", () => {
    let card = newCard(
      "c1",
      [draft({ type: "collect", amountFils: 5000, missing: ["person", "box"] })],
      [],
      true,
    );
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "person",
      text: "ممن حصّلت؟",
      buttons: ["رنا"],
    });
    card = answerQuestion(card, nextQuestion(card, ctx)!, "رنا", ctx);
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "box",
      text: "أين وضعت المبلغ؟",
      buttons: ["الكاش", "الحساب"],
    });
  });

  it("السداد: «لمن دفعت؟» بمن لهم مستحقات، ودفع الموعد: «أي موعد دفقت؟» بمواعيد الدفع", () => {
    const pay = newCard(
      "c1",
      [draft({ type: "pay_debt", amountFils: 5000, missing: ["person", "box"] })],
      [],
      true,
    );
    expect(nextQuestion(pay, ctx)).toEqual({
      operation: 0,
      field: "person",
      text: "لمن دفعت؟",
      buttons: ["سارة"],
    });
    const schedule = newCard(
      "c1",
      [draft({ type: "pay_schedule", personName: null, missing: ["person"] })],
      [],
      true,
    );
    expect(nextQuestion(schedule, ctx)).toEqual({
      operation: 0,
      field: "person",
      text: "أي موعد دفعت؟",
      buttons: ["اشتراك إنترنت", "رخصة"],
    });
  });

  it("التحويل: زرّا «من أي صندوق إلى أي صندوق؟» يملآن الصندوقين معاً", () => {
    let card = newCard(
      "c1",
      [draft({ type: "transfer", amountFils: 20000, missing: ["box", "to_box"] })],
      [],
      true,
    );
    const question = nextQuestion(card, ctx)!;
    expect(question).toEqual({
      operation: 0,
      field: "box",
      text: "من أي صندوق إلى أي صندوق؟",
      buttons: ["من الكاش إلى الحساب", "من الحساب إلى الكاش"],
    });
    card = answerQuestion(card, question, "من الحساب إلى الكاش", ctx);
    expect(card.operations[0]).toMatchObject({ box: "account", toBox: "cash", missing: [] });
  });

  it("الطلب: «ما موعد الطلب؟» [اليوم] [غداً] — و«تاريخ آخر» يُكتب؛ والغد من نواة التاريخ", () => {
    let card = newCard(
      "c1",
      [
        draft({
          type: "order",
          amountFils: 10000,
          box: "cash",
          paidFils: 0,
          effectiveOn: null,
          missing: ["date"],
        }),
      ],
      [],
      true,
    );
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "date",
      text: "ما موعد الطلب؟",
      buttons: ["اليوم", "غداً"],
    });
    card = answerQuestion(card, nextQuestion(card, ctx)!, "غداً", ctx);
    expect(card.operations[0]).toMatchObject({ effectiveOn: "2027-01-16", missing: [] });
    const day = newCard(
      "c1",
      [expense(["date"], { amountFils: 1000, category: "rent", box: "cash" })],
      [],
      true,
    );
    expect(nextQuestion(day, ctx)).toEqual({
      operation: 0,
      field: "date",
      text: "في أي يوم كانت؟",
      buttons: ["اليوم", "أمس"],
    });
  });

  it("عدة عمليات: أسئلة العملية الأولى ثم الثانية", () => {
    const card = newCard(
      "c1",
      [
        draft({ type: "sale", amountFils: 10000, missing: ["box"] }),
        draft({ type: "collect", amountFils: 5000, personName: "رنا", missing: ["box"] }),
      ],
      [],
      true,
    );
    expect(nextQuestion(card, ctx)).toMatchObject({ operation: 0, text: "أين وضعت المبلغ؟" });
    const second = setField(card, 0, "box", "كاش", ctx);
    expect(nextQuestion(second, ctx)).toMatchObject({
      operation: 1,
      text: "أين وضعت المبلغ؟",
      buttons: ["الكاش", "الحساب"],
    });
  });

  it("مبلغ بيع غامض بكمية: «هل 10.000 للمجموع، أم لكل وحدة؟»؛ لكل وحدة يضاعف المبلغ ويحدد سعر الوحدة", () => {
    const sale = draft({ type: "sale", amountFils: 10000, quantityMilli: 2000, missing: [] });
    const card = newCard("c1", [sale], [], false);
    expect(nextQuestion(card, ctx)).toEqual({
      operation: 0,
      field: "unit",
      text: "هل 10.000 للمجموع، أم لكل وحدة؟",
      buttons: ["للمجموع", "لكل وحدة"],
    });
    const perUnit = setField(card, 0, "unit", "لكل وحدة", ctx);
    expect(perUnit.operations[0]).toMatchObject({ amountFils: 20000, unitPriceFils: 10000 });
    expect(nextQuestion(perUnit, ctx)).toBeNull();
    const total = setField(card, 0, "unit", "للمجموع", ctx);
    expect(total.operations[0]).toMatchObject({ amountFils: 10000, unitPriceFils: 5000 });
    /* فهم واثق حُسم سؤاله قبل البطاقة: لا يُعاد. */
    expect(nextQuestion(newCard("c1", [sale], [], true), ctx)).toBeNull();
    /* بلا كمية لا سؤال. */
    expect(
      nextQuestion(newCard("c1", [draft({ type: "sale", amountFils: 10000, missing: [] })], [], true), ctx),
    ).toBeNull();
  });
});

describe("ح4 — الجواب المكتوب", () => {
  it("المبلغ والكمية والساعة أرقام؛ والاسم والمنتج يطابقان أسماء المشروع أو يُؤخذان كما كُتبا", () => {
    const q = (field: AskOperationDraft["missing"][number]) => ({
      operation: 0,
      field,
      text: "",
      buttons: [],
    });
    expect(typedAnswer(q("amount"), "10", ctx)).toBe("10000");
    expect(typedAnswer(q("amount"), "10.5", ctx)).toBe("10500");
    expect(typedAnswer(q("paid"), "خمسة دنانير", ctx)).toBe("5000");
    expect(typedAnswer(q("amount"), "بنزين", ctx)).toBeNull();
    expect(typedAnswer(q("quantity"), "2", ctx)).toBe("2000");
    expect(typedAnswer(q("time"), "الساعة 3", ctx)).toBe("180");
    expect(typedAnswer(q("time"), "25", ctx)).toBeNull();
    expect(typedAnswer(q("person"), "من رنا", ctx)).toBe("رنا");
    expect(typedAnswer(q("person"), "ليان", ctx)).toBe("ليان");
    expect(typedAnswer(q("item"), "كيك شوكولاتة", ctx)).toBe("كيك شوكولاتة");
    expect(typedAnswer(q("category"), LABELS.transport!, ctx)).toBe("transport");
    expect(typedAnswer(q("box"), "ما دفعت شي", ctx)).toBe("لم أدفع بعد");
    expect(typedAnswer(q("box"), "كاش", ctx)).toBe("كاش");
    expect(typedAnswer(q("box"), "بنزين", ctx)).toBeNull();
    expect(typedAnswer(q("amount"), "   ", ctx)).toBeNull();
  });
});

describe("ح4 — عرض البطاقة", () => {
  it("العنوان: «راجعها قبل الحفظ:» لواحدة، و«هذه عمليتان. راجعها قبل الحفظ:» لاثنتين", () => {
    expect(cardTitle(newCard("c1", [expense([])], [], true))).toBe("راجعها قبل الحفظ:");
    expect(cardTitle(newCard("c1", [expense([]), expense([])], [], true))).toBe(
      "هذه عمليتان. راجعها قبل الحفظ:",
    );
    expect(cardTitle(newCard("c1", [expense([]), expense([]), expense([])], [], true))).toBe(
      "هذه 3 عمليات. راجعها قبل الحفظ:",
    );
  });

  it("ما سيُحفظ كاملاً: النوع والمبلغ والمدفوع والباقي والاسم والصندوق والتاريخ، و«تأكّد منه» لكل حقل مستنتَلَج فقط", () => {
    const rows = cardRows(
      draft({
        type: "sale",
        amountFils: 10000,
        paidFils: 4000,
        personName: "رنا",
        box: "cash",
        effectiveOn: TODAY,
        category: null,
        guessed: ["box", "person"],
      }),
      ctx,
    );
    expect(rows.map(row => [row.label, row.value, row.guessed])).toEqual([
      ["النوع", "بيع", false],
      ["المبلغ", "10.000", false],
      ["المدفوع", "4.000", false],
      ["الباقي", "6.000", false],
      ["الاسم", "رنا", true],
      ["الصندوق", "الكاش", true],
      ["التاريخ", "2027-01-15", false],
    ]);
    expect(
      cardRows(draft({ type: "expense", amountFils: 1000, category: "utilities", box: "personal" }), ctx).map(
        row => row.value,
      ),
    ).toEqual(["مصروف", "1.000", "نوع 2", "من مالي الخاص"]);
  });
});

describe("ح4 — فحص ما قبل الحفظ بنصوصه المعتمدة", () => {
  it("التكرار: «سجّلت عملية مثلها اليوم الساعة {وقت}…» بوقت عمّان من لحظة الخادم", () => {
    expect(ammanClock("2027-01-15T07:30:00.000Z")).toBe("10:30");
    expect(ammanClock("2027-01-15T21:05:00.000Z")).toBe("00:05");
    expect(ammanClock("ليست لحظة")).toBeNull();
    const card = reviewedCard(
      [draft({ type: "expense", amountFils: 1000, category: "rent", box: "cash" })],
      [{ ...NO_CHECK, duplicateOf: { operationId: "op-1", recordedAt: "2027-01-15T07:30:00.000Z" } }],
    );
    const [notice] = checkNotices(card, ctx);
    expect(notice).toMatchObject({
      key: "duplicate",
      text: "سجّلت عملية مثلها اليوم الساعة 10:30 ص. هل هذه عملية ثانية؟",
      buttons: ["سجّل عملية ثانية", "لا، ألغِها"],
    });
    expect(canConfirm(card, ctx)).toBe(false);
    expect(canConfirm(noticeAction(card, notice!, "سجّل عملية ثانية", ctx).card, ctx)).toBe(true);
    expect(noticeAction(card, notice!, "لا، ألغِها", ctx).cancel).toBe(true);
  });

  it("الصندوق السالب وأكبر من المستحق: نصان بلا أزرار، ولا يمنعان «تأكيد»", () => {
    const card = reviewedCard(
      [draft({ type: "collect", amountFils: 5000, personName: "رنا", box: "cash" })],
      [{ ...NO_CHECK, boxAfterFils: -5000, outstandingFils: 3000 }],
    );
    const texts = checkNotices(card, ctx).map(notice => [notice.key, notice.text, notice.buttons]);
    expect(texts).toEqual([
      ["negative_box", "رصيد الكاش سيصبح سالباً بعد هذه العملية: 5.000.", []],
      ["over_outstanding", "المستحق 3.000 فقط. هل تسجّل 5.000؟", []],
    ]);
    expect(canConfirm(card, ctx)).toBe(true);
  });

  it("الاسم الجديد: «لا يوجد زبون باسم {اسم}…»؛ «نعم، جديد» يقبل، و«اختر من القائمة» يعيد سؤال الشخص", () => {
    const card = reviewedCard(
      [draft({ type: "collect", amountFils: 5000, personName: "ليان", box: "cash" })],
      [{ ...NO_CHECK, personKnown: false }],
    );
    const notice = checkNotices(card, ctx).find(item => item.key === "new_name")!;
    expect(notice).toMatchObject({
      text: "لا يوجد زبون باسم ليان. هل هو زبون جديد؟",
      buttons: ["نعم، جديد", "اختر من القائمة"],
    });
    expect(canConfirm(card, ctx)).toBe(false);
    expect(canConfirm(noticeAction(card, notice, "نعم، جديد", ctx).card, ctx)).toBe(true);
    const again = noticeAction(card, notice, "اختر من القائمة", ctx).card;
    expect(again).toMatchObject({ phase: "asking" });
    expect(again.operations[0]).toMatchObject({ personName: null, missing: ["person"] });
    expect(nextQuestion(again, ctx)).toEqual({
      operation: 0,
      field: "person",
      text: "ممن حصّلت؟",
      buttons: ["رنا"],
    });
  });

  it("الموعد: بلا دفعة مفتوحة «[افتح المواعيد]» يفتح الصفحة ولا يُحفظ؛ وبموعد بتاريخ سابق «[سجّله اليوم]» يضبط اليوم", () => {
    const none = reviewedCard([draft({ type: "pay_schedule", personName: "رخصة", box: "cash" })], [NO_CHECK]);
    const noPayment = checkNotices(none, ctx)[0]!;
    expect(noPayment).toMatchObject({
      key: "no_open_payment",
      text: "لا توجد دفعة مفتوحة باسم رخصة.",
      buttons: ["افتح المواعيد"],
    });
    expect(canConfirm(none, ctx)).toBe(false);
    expect(noticeAction(none, noPayment, "افتح المواعيد", ctx).page).toBe("/manage/payment-dates");

    const past = reviewedCard(
      [draft({ type: "pay_schedule", personName: "رخصة", box: "cash", effectiveOn: "2027-01-10" })],
      [{ ...NO_CHECK, dueSchedule: { scheduleId: "s2", dueOn: "2027-01-10", amountFils: 15000000 } }],
    );
    const pastNotice: CardNotice = checkNotices(past, ctx)[0]!;
    expect(pastNotice).toMatchObject({
      key: "past_schedule",
      text: "يُسجَّل دفع الموعد بتاريخ اليوم فقط.",
      buttons: ["سجّله اليوم", "إلغاء"],
    });
    expect(canConfirm(past, ctx)).toBe(false);
    const today = noticeAction(past, pastNotice, "سجّله اليوم", ctx).card;
    expect(today.operations[0]?.effectiveOn).toBe(TODAY);
    expect(canConfirm(today, ctx)).toBe(true);
    expect(noticeAction(past, pastNotice, "إلغاء", ctx).cancel).toBe(true);
  });

  it("تعديل عملية يمحو فحصها السابق (يُفحص من جديد قبل الحفظ)", () => {
    const card = reviewedCard(
      [draft({ type: "collect", amountFils: 5000, personName: "رنا", box: "cash" })],
      [{ ...NO_CHECK, personKnown: false }],
    );
    const edited = setField(card, 0, "amount", "6", ctx);
    expect(edited.checks).toEqual([null]);
    expect(checkNotices(edited, ctx)).toEqual([]);
  });
});

describe("مراجعة ما قبل الدمج — التعديل لا يحمل قبولاً ولا سعراً قديماً", () => {
  it("تعديل المبلغ يلغي قبول التكرار وسعر الوحدة القديم، وتعديل الاسم يلغي قبول الاسم الجديد", () => {
    const sale = draft({
      type: "sale",
      amountFils: 15_000,
      unitPriceFils: 5_000,
      quantityMilli: 3000,
      box: "cash",
    });
    const card = {
      ...reviewedCard([sale], [NO_CHECK]),
      accepted: { second: true, newName: true },
    };
    const amount = setField(card, 0, "amount", "30", ctx);
    expect(amount.operations[0]).toMatchObject({ amountFils: 30_000, unitPriceFils: null });
    expect(amount.accepted).toEqual({ second: false, newName: true });
    expect(nextQuestion(amount, ctx)?.field).toBe("unit");
    expect(setField(card, 0, "person", "ليلى", ctx).accepted.newName).toBe(false);
  });
});

describe("ح4 — «تأكيد» لا يعمل قبل المراجعة", () => {
  const saved = (card: AskCard) => ({
    ...card,
    phase: "review" as const,
    checks: card.operations.map(() => NO_CHECK),
  });

  it("كلمات لم تُقرأ أو فهم غير واثق: «هل تسجّل هذه العملية؟» [نعم] [لا]، و«تأكيد» بعد «نعم» فقط", () => {
    expect(reviewQuestion()).toEqual({ text: "هل تسجّل هذه العملية؟", buttons: ["نعم", "لا"] });
    const unread = saved(
      newCard("c1", [draft({ type: "sale", amountFils: 10000, box: "cash" })], ["2"], true),
    );
    expect(canConfirm(unread, ctx)).toBe(false);
    expect(canConfirm(markReviewed(unread), ctx)).toBe(true);
    const unsure = saved(newCard("c1", [draft({ type: "sale", amountFils: 10000, box: "cash" })], [], false));
    expect(canConfirm(unsure, ctx)).toBe(false);
    expect(canConfirm(markReviewed(unsure), ctx)).toBe(true);
  });

  it("بلا مراجعة لازمة: يعمل في المراجعة فقط، وبلا سؤال ناقص", () => {
    const asking = newCard("c1", [draft({ type: "sale", amountFils: 10000, box: "cash" })], [], true);
    expect(canConfirm(saved(asking), ctx)).toBe(true);
    expect(canConfirm(asking, ctx)).toBe(false);
    expect(
      canConfirm(
        saved(newCard("c1", [draft({ type: "sale", amountFils: 10000, missing: ["box"] })], [], true)),
        ctx,
      ),
    ).toBe(false);
  });
});
