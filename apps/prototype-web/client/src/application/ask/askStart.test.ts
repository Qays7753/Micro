/*
 * ح3 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): دوال البداية النقية.
 *
 * القبول: نصوص القسم 8 حرفياً من 1-TEXTS.md (العنوان والأمثلة و«كل الأسئلة»
 * وقالب السطر المهم الأربعة)؛ والسطر المهم واحد على الأكثر بترتيب أولويات
 * الخادم، من صفوف الخادم بلا رقم يُحسب هنا؛ والمشروع الفارغ بنصّه المعتمد؛
 * و«كل الأسئلة» الـ92 بأقسامها مع بحث في العنوان.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ASK_QUESTIONS,
  ASK_REPORT_ROW_KEYS,
  type AskFigureAnswer,
  type AskNamesResponse,
} from "@micro-domain/ask/index.js";
import {
  ALL_QUESTIONS,
  EXAMPLE_ADVICE,
  EXAMPLE_FIGURE,
  EXAMPLE_RECORD,
  GROUP_TITLES,
  START_TITLE,
  groupQuestions,
  importantLine,
  questionTitle,
  questionUnderstanding,
  startRequests,
  startView,
} from "./askStart";

const TODAY = "2027-01-15";

const NAMES: AskNamesResponse = {
  people: [],
  products: [],
  components: [],
  schedules: [],
  boxes: [],
  firstOperationOn: "2026-11-01",
};

function answer(amount: number, rows: AskFigureAnswer["rows"] = []): AskFigureAnswer {
  return {
    status: "ok",
    period: { kind: "day", from: TODAY, to: TODAY },
    value: { unit: "fils", amount },
    rows,
    rowsTotal: rows.length,
    operations: [],
    operationsTotal: 0,
    facts: {},
    gaps: [],
  };
}

function priorities(keys: string[]): AskFigureAnswer {
  return answer(
    keys.length,
    keys.map(key => ({ key, label: null, value: { unit: "count", amount: 1 } })),
  );
}

/** أجوبة نداء البداية بترتيب طلباته، مع صفوف تفصيل اختيارية لكل موضع. */
function answers(
  first: string[],
  rows: Partial<Record<number, AskFigureAnswer["rows"]>> = {},
): AskFigureAnswer[] {
  const values = [0, 100_000, 50_000, 3_000, 400_000, 150_000];
  return [priorities(first), ...values.slice(1).map((value, index) => answer(value, rows[index + 1] ?? []))];
}

const TEXTS = readFileSync(
  new URL("../../../../../../docs/ask/spec-2026-12-31/1-TEXTS.md", import.meta.url),
  "utf8",
);

describe("ح3 — نصوص القسم 8 حرفياً", () => {
  it("العنوان والأمثلة و«كل الأسئلة» وقوالب السطر المهم موجودة في 1-TEXTS.md كما هي", () => {
    for (const text of [START_TITLE, EXAMPLE_FIGURE, EXAMPLE_RECORD, EXAMPLE_ADVICE, ALL_QUESTIONS]) {
      expect(TEXTS, text).toContain(`| ${text} |`);
    }
    const templates = [
      "{وصف} {تاريخ}: {مبلغ}، ورصيدك {مبلغ}.",
      "{وصف} متأخرة منذ {مدة}: {مبلغ}.",
      "طلب {اسم} تجاوز موعده، وكان {تاريخ}.",
      "على {اسم} {مبلغ} منذ {مدة}.",
    ];
    for (const template of templates) expect(TEXTS, template).toContain(`| ${template} |`);
    /* كل قالب يُصاغ بدلالته حرفياً: يُنتج نصاً يطابق القالب بعد تعويض حقوله. */
    const filled = [
      importantLine(
        answers(["payment_overdue"], {
          1: [{ key: "s", label: "وصف", on: "2027-01-10", value: { unit: "fils", amount: 1 } }],
        }),
        TODAY,
      ),
      importantLine(
        answers(["payment_not_covered"], {
          2: [{ key: "s", label: "وصف", on: "2027-01-20", value: { unit: "fils", amount: 2 } }],
        }),
        TODAY,
      ),
      importantLine(
        answers(["order_late"], {
          3: [{ key: "o", label: "اسم", on: "2027-01-01", value: { unit: "fils", amount: 3 } }],
        }),
        TODAY,
      ),
      importantLine(
        answers(["receivable_old"], {
          4: [{ key: "p", label: "اسم", on: "2027-01-01", value: { unit: "fils", amount: 4 } }],
        }),
        TODAY,
      ),
    ].map(line => line?.text);
    expect(filled[0]).toMatch(/^وصف متأخرة منذ .+: .+\.$/u);
    expect(filled[1]).toMatch(/^وصف .+: .+، ورصيدك .+\.$/u);
    expect(filled[2]).toMatch(/^طلب اسم تجاوز موعده، وكان .+\.$/u);
    expect(filled[3]).toMatch(/^على اسم .+ منذ .+\.$/u);
  });
});

describe("ح3 — السطر المهم", () => {
  it("نداء واحد بستة طلبات: الأولويات لليوم، وتفاصيلها، والرصيد؛ ودفعات الأيام السبعة بنافذة قاعدة الخادم", () => {
    const requests = startRequests(TODAY);
    expect(requests).toHaveLength(6);
    expect(requests[0]).toEqual({
      type: "report",
      report: "priorities",
      period: { kind: "day", from: TODAY, to: TODAY },
    });
    const due = requests[2];
    expect(due).toMatchObject({
      type: "measure",
      measure: "due_payments",
      period: { kind: "range", from: "2027-01-15", to: "2027-01-22" },
    });
    expect(requests[5]).toEqual({ type: "measure", measure: "balance" });
  });

  it("أول أولوية بترتيب الخادم لها قالب تُعرض، وما قبلها بلا قالب يُتجاوز", () => {
    const rows: Partial<Record<number, AskFigureAnswer["rows"]>> = {
      1: [
        { key: "s1", label: "اشتراك إنترنت", on: "2027-01-10", value: { unit: "fils", amount: 1_000_000 } },
      ],
      4: [{ key: "p", label: "رنا", on: "2026-11-11", value: { unit: "fils", amount: 2_000_000 } }],
    };
    expect(importantLine(answers(["payment_overdue", "receivable_old"], rows), TODAY)).toEqual({
      text: "اشتراك إنترنت متأخرة منذ 5 أيام: 1,000.000.",
      page: "/manage/payment-dates",
    });
    expect(importantLine(answers(["order_today", "receivable_old"], rows), TODAY)).toEqual({
      text: "على رنا 2,000.000 منذ شهران.",
      page: "/manage/balances?tab=to_me",
    });
    /* ترتيب الخادم لا يعتمد على ترتيب الصفوف العائد. */
    expect(importantLine(answers(["receivable_old", "payment_overdue"], rows), TODAY)?.page).toBe(
      "/manage/payment-dates",
    );
  });

  it("لا سطر بلا أولوية، ولا لأولوية بلا قالب وحدها، ولا لأولوية ناقصة تفصيلها (لا وصف يُختلق)", () => {
    expect(importantLine(answers([]), TODAY)).toBeNull();
    for (const alone of ["order_today", "refund_due", "reconciliation_due", "products_without_cost"]) {
      expect(importantLine(answers([alone]), TODAY), alone).toBeNull();
    }
    expect(importantLine(answers(["payment_overdue"]), TODAY)).toBeNull();
    /* صف بلا تسمية (موعد بلا اسم): لا {وصف} له فلا سطر. */
    const unnamed = [
      { key: "s", label: null, on: "2027-01-10", value: { unit: "fils" as const, amount: 5 } },
    ];
    expect(importantLine(answers(["payment_overdue"], { 1: unnamed }), TODAY)).toBeNull();
  });

  it("دفعة لا يغطيها الرصيد: موعدها وتاريخها ومبلغها ورصيدك من جواب الرصيد", () => {
    const rows: Partial<Record<number, AskFigureAnswer["rows"]>> = {
      2: [{ key: "s", label: "رخصة", on: "2027-01-25", value: { unit: "fils", amount: 15_000_000 } }],
    };
    expect(importantLine(answers(["payment_not_covered"], rows), TODAY)).toEqual({
      text: "رخصة 25/01/2027: 15,000.000، ورصيدك 150.000.",
      page: "/manage/payment-dates",
    });
    expect(
      importantLine(
        answers(["order_late"], {
          3: [{ key: "o", label: "كيك زفاف", on: "2027-01-12", value: { unit: "fils", amount: 9 } }],
        }),
        TODAY,
      )?.text,
    ).toBe("طلب كيك زفاف تجاوز موعده، وكان 12/01/2027.");
  });

  it("المشروع بلا عمليات: نص «لا بيانات أبداً» المعتمد وزرّه، بلا أي طلب ولا سطر؛ وإن وُجدت عمليات فالبداية", () => {
    const empty = startView({ ...NAMES, firstOperationOn: null }, [], TODAY);
    expect(empty).toEqual({
      kind: "empty",
      text: "لم تُسجَّل عمليات بعد. ابدأ بأول عملية، وستظهر الأجوبة من بياناتك.",
      button: "سجّل أول عملية",
    });
    expect(startView(NAMES, [], TODAY)).toEqual({ kind: "start", important: null });
  });
});

describe("ح3 — كل الأسئلة", () => {
  it("الـ92 كلها بأقسامها، كل سؤال مرة واحدة وبترتيب القائمة داخل قسمه، وأسماء الأقسام من الجدول", () => {
    const groups = groupQuestions("");
    const ids = groups.flatMap(group => group.items.map(item => item.id));
    expect(ids).toHaveLength(92);
    expect(new Set(ids).size).toBe(92);
    expect(new Set(ids)).toEqual(new Set(ASK_QUESTIONS.map(question => question.id)));
    for (const group of groups) {
      const catalog = ASK_QUESTIONS.filter(question => question.group === group.group).map(
        question => question.id,
      );
      expect(
        group.items.map(item => item.id),
        group.group,
      ).toEqual(catalog);
    }
    expect(groups.map(group => group.group)).toEqual([...new Set(groups.map(group => group.group))]);
    expect(Object.keys(GROUP_TITLES)).toHaveLength(groups.length);
    expect(groups.every(group => group.title === GROUP_TITLES[group.group])).toBe(true);
  });

  it("البحث في العنوان بتطبيع الهمزة والتاء والياء والتشكيل؛ وبلا نتيجة قائمة فارغة", () => {
    expect(groupQuestions("الطلبات المتأخرة")[0]?.items.map(item => item.id)).toEqual([54]);
    /* بلا همزة وبلا تشكيل: التطبيع يصل إلى العنوان نفسه. */
    expect(groupQuestions("الطلبات المتاخره").flatMap(group => group.items.map(item => item.id))).toEqual([
      54,
    ]);
    expect(groupQuestions("كم ربح الوحدة من")).toHaveLength(1);
    expect(groupQuestions("ليس في عنوان")).toEqual([]);
  });

  it("فهم السؤال المختار برقمه واثقاً، وعنوانه من القائمة", () => {
    expect(questionUnderstanding(26)).toMatchObject({
      kind: "question",
      source: "micro",
      confident: true,
      questionIds: [26],
      period: null,
    });
    expect(questionTitle(26)).toBe("كم طلباً سُلّم هذا الشهر؟");
    expect(questionTitle(999)).toBeUndefined();
  });

  it("كل أولوية في قالب السطر هي من مفاتيح تقرير الأولويات في العقد", () => {
    for (const key of ["payment_overdue", "payment_not_covered", "order_late", "receivable_old"]) {
      expect(ASK_REPORT_ROW_KEYS.priorities).toContain(key);
    }
  });
});
