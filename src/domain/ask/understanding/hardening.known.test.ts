/**
 * الأخطاء المعروفة في أمر 1/1/2027 (البند 3)، كل واحد باختباره:
 * أ: اسمان متشابهان في بيع أو سؤال → يسأل أيهما، ولا يختار بصمت.
 * ب: كلمة مجهولة في بيع تُعلَّم «تأكّد منه» ولا تُسقط.
 * ج: «كهرباء» مورد ونوع: لا تُقرأ شخصاً في المصروف، ولا نوعاً في السداد.
 * د: كل عنوان معتمد كما يُكتب في «كل الأسئلة» يُفهم، بلاهه المكتوب بقيمته أو حرفياً.
 * المشروع: hardeningNames.fixture (رنا ورنا الحسن، ومورد اسمه كهرباء، واليوم 15/1/2027).
 */
import { describe, expect, it } from "vitest";
import { ASK_QUESTIONS } from "../questions.js";
import { NAMES, OPENS, TODAY } from "./hardeningNames.fixture.js";
import type { AskOperationDraft } from "../conversation.js";
import { understandMessage } from "./understand.js";

function understand(text: string, lastAnswer: Parameters<typeof understandMessage>[0]["lastAnswer"] = null) {
  return understandMessage({ text, today: TODAY, names: NAMES, openDraft: null, lastAnswer });
}

/** الخيار وأسماؤه إن كان السؤال «أي رنا؟»: الاسم في عملية الخيار (تسجيل) أو في تصفيته (سؤال). */
function personOptions(got: ReturnType<typeof understand>): string[] {
  return (got.choice?.options ?? []).map(
    option => option.understanding.operations[0]?.personName ?? option.understanding.filter.personName ?? "",
  );
}

describe("3أ — اسمان متشابهان: يسأل أيهما ولا يختار", () => {
  it.each([
    "بعت لرنا كيكة ب 15 كاش",
    "بعت لرنا ب 10",
    "رنا دفعتلي 20",
    "وصلني 20 من رنا",
    "قبضت 60 من طلب رنا",
    "طلب كيكة لرنا بكرا 10",
  ])("«%s» لا يحفظ على اسم مختار بصمت", text => {
    const got = understand(text);
    expect(got.choice?.reason).toBe("which_person");
    expect(got.confident).toBe(false);
    expect([...personOptions(got)].sort()).toEqual(["رنا", "رنا الحسن"]);
  });

  it.each([
    ["قديش على رنا", null],
    ["كم ذايل على رنا", null],
    ["شو دين رنا", null],
  ] as const)("«%s» سؤال بلا جواب واثق قبل اختيار الاسم", (text, last) => {
    const got = understand(text, last);
    expect(got.choice?.reason).toBe("which_person");
    expect(got.confident).toBe(false);
  });

  it("الاسم الكامل لا يسأل: «بعت لرنا الحسن كيكة ب 15 كاش»", () => {
    const got = understand("بعت لرنا الحسن كيكة ب 15 كاش");
    expect(got.choice).toBeNull();
    expect(got.operations[0]).toMatchObject({ type: "sale", personName: "رنا الحسن", amountFils: 15000 });
  });
});

describe("3ب — كلمة مجهولة في بيع: تُعلَّم ولا تُسقط", () => {
  it.each([
    ["بعت كيكة لاحمد ب 5", "احمد"],
    ["بعت كيكة فانيليا ب 4", "فانيليا"],
    ["بعت كيكة لخالد ب 5 وسمسرة", "سمسرة"],
  ])("«%s» يظهر مع «تأكّد منه» (%s)", (text, word) => {
    const got = understand(text);
    expect(got.kind).toBe("record");
    // تُعرض كما كتبها الصاحب لا منظَّمة («وسمسره» خطأ؛ «وسمسة» كما كتبها).
    expect(got.unread.some(typed => typed.includes(word))).toBe(true);
    expect(got.unread.every(typed => !/[هى]/u.test(typed.replace(/[ةى]/gu, "")) || /[ةى]/u.test(typed))).toBe(
      true,
    );
    // الكلمة المجهولة لا تصير شخصاً ولا مبلغاً ولا صندوقاً.
    expect(got.operations[0]?.personName ?? null).not.toBe(word);
  });

  it("الكلمة المجهولة مع اسم متشابه: السؤال أولاً عن الاسم، والكلمة باقية معلَّمة", () => {
    const got = understand("بعت كيكة لرنا ب 5 وسمسرة");
    expect(got.choice?.reason).toBe("which_person");
    expect(got.choice?.options.length).toBe(2);
    expect(
      got.choice?.options.every(option => option.understanding.unread.some(word => word.includes("سمسرة"))),
    ).toBe(true);
  });
});

describe("3ج — «كهرباء» مورد ونوع: لا شخصاً في المصروف ولا نوعاً في السداد", () => {
  it.each(["صرفت 10 كهرباء كاش", "دفعت 10 كهرباء", "دفعت 20 كهرباء من الحساب", "شحنت كهرباء 10"])(
    "«%s» مصروف كهرباء ومياه بلا شخص",
    text => {
      const got = understand(text);
      expect(got.kind).toBe("record");
      expect(got.operations).toHaveLength(1);
      expect(got.operations[0]).toMatchObject({ type: "expense", category: "utilities", personName: null });
    },
  );

  it.each([["سددت لكهرباء 40", "pay_debt"]])("«%s» سداد للمورد بلا نوع مصروف", (text, type) => {
    const got = understand(text);
    const option = got.choice ? got.choice.options[0] : null;
    const draft = (option?.understanding ?? got).operations[0];
    expect(draft).toMatchObject({ type, personName: "كهرباء", category: null });
  });
});

describe("3د — كل عنوان معتمد كما في «كل الأسئلة» يُفهم", () => {
  /** العنوان بقيم من المشروع: الاسم والمنتج والمكوّن والنوع. */
  function written(title: string): string {
    return title
      .replace("[نوع]", "الكهرباء")
      .replace(/\[اسم أو رقم\]/u, "سامر")
      .replace(/\[اسم[^\]]*\]/u, "سامر")
      .replace("[منتج]", "الكنافة")
      .replace("[مكوّن]", "الطحين");
  }

  it.each(ASK_QUESTIONS.map(question => [question.id, written(question.title)] as const))(
    "س%i «%s» بالقيم يُفهم برقمه وحده",
    (id, text) => {
      const got = understand(text);
      expect({ kind: got.kind, ids: got.questionIds, sure: got.confident, unread: got.unread }).toEqual({
        kind: "question",
        ids: [id],
        sure: true,
        unread: [],
      });
    },
  );

  it.each(ASK_QUESTIONS.filter(question => question.title.includes("[")))(
    "س$id «$title» بلاهه المكتوب حرفياً يُفهم بسؤاله فيسأل العميل عن الناقص",
    question => {
      for (const text of [question.title, question.title.replace(/[[\]]/gu, "")]) {
        const got = understand(text);
        expect({ kind: got.kind, ids: got.questionIds, sure: got.confident, unread: got.unread }).toEqual({
          kind: "question",
          ids: [question.id],
          sure: true,
          unread: [],
        });
      }
    },
  );
});

describe("البطاقة المفتوحة في هذا الملف", () => {
  it("«صرفت 10 كهرباء كاش» بعد بطاقة ناقصة المبلغ لا يقرأ كهرباء شخصاً", () => {
    const got = understandMessage({
      text: "صرفت 10 كهرباء كاش",
      today: TODAY,
      names: NAMES,
      openDraft: { ...OPENS.expense_no_amount } as AskOperationDraft,
      lastAnswer: null,
    });
    const draft = got.operations[0];
    expect(draft?.personName ?? null).toBeNull();
    expect(draft?.category).toBe("utilities");
  });
});
