/**
 * اختبار ف6: النصوص المعتمدة حرفية من ملفها، وكل حالة من حالات الأسئلة الـ92 تُركَّب
 * باسمها وبلا موضع فارغ، والناقص يُرجع «لا جواب بعد» لا نصاً ناقصاً.
 */
import textsSource from "../../../../docs/ask/spec-2026-12-31/1-TEXTS.md?raw";
import { describe, expect, it } from "vitest";
import type { AskFigureAnswer } from "../contract.js";
import { ASK_QUESTIONS, type AskQuestion } from "../questions.js";
import { APPROVED_FAILURES, APPROVED_GENERAL, APPROVED_SPECIAL } from "./approvedOther.js";
import { APPROVED_HOW_TO, APPROVED_TERMS } from "./approvedHelp.js";
import { APPROVED_QUESTIONS } from "./approvedTexts.js";
import { ANSWER_STATES } from "./answerStates.js";
import {
  askForField,
  composeAnswer,
  composeFailure,
  composeGeneral,
  composeGapNotes,
  composeRecording,
  composeSpecial,
  composeTerm,
  howToUse,
  periodLabel,
  type GeneralKey,
  type RecordingKey,
  type SpecialKey,
  type TermKey,
} from "./compose.js";
import { answersFor, money, OPTIONS, OPTIONS_NO_TODAY, sampleAnswer, sampleFor } from "./compose.fixture.js";
import { APPROVED_RECORDING } from "./approvedRecording.js";
import type { Raw } from "./sources.js";

/** مال بالدينار كقيمة خام بالفلس، لملء «{مبلغ}». */
const cash = (dinars: number): Raw => ({ value: dinars * 1000, unit: "fils" });
import { conditionHolds } from "./conditions.js";
import { placeholders } from "./fill.js";
import { formatCount, formatDate, formatMoney, formatPercent, formatQuantity, formatTime } from "./format.js";
import { resolve } from "./sources.js";

const BY_ID = new Map<number, AskQuestion>(ASK_QUESTIONS.map(question => [question.id, question]));
const CLEAN = /\{|\}|null|NaN|undefined/u;
const NO_ANSWER = "لا أعرف جواب هذا السؤال بعد.";
const DATE = { value: "2027-01-10", unit: "date" } as const;

function compose(questionId: number, answers: AskFigureAnswer[], options = OPTIONS) {
  const question = BY_ID.get(questionId);
  return question ? composeAnswer(question, answers, options) : null;
}

function composedState(question: AskQuestion, index: number) {
  const sample = sampleFor(question, index);
  const answers = sample ? answersFor(question, index, sample) : [sampleAnswer()];
  return { sample, result: composeAnswer(question, answers, OPTIONS) };
}

it("كل نص في ملف البيانات موجود حرفياً في 1-TEXTS.md", () => {
  const lines = [
    ...APPROVED_QUESTIONS.flatMap(question =>
      question.states.flatMap(state => [state.text, ...state.buttons]),
    ),
    ...[...APPROVED_GENERAL, ...APPROVED_RECORDING, ...APPROVED_SPECIAL, ...APPROVED_FAILURES].flatMap(
      line => [line.text, ...line.buttons],
    ),
    ...APPROVED_HOW_TO.flatMap(entry => [...entry.steps, ...(entry.button ? [entry.button] : [])]),
    ...APPROVED_TERMS.flatMap(term => [term.definition, term.example]),
  ];
  expect(lines.length).toBeGreaterThan(300);
  expect(lines.filter(line => !textsSource.includes(line))).toEqual([]);
});

it("الأسئلة الـ92 كاملة، ولكل سؤال حالاته بلا تكرار وبأسماء ملف النصوص نفسها", () => {
  expect(APPROVED_QUESTIONS.map(question => question.id)).toEqual(
    Array.from({ length: 92 }, (_, i) => i + 1),
  );
  for (const question of APPROVED_QUESTIONS) {
    const names = question.states.map(state => state.state).sort();
    expect(new Set(names).size, `س${question.id}`).toBe(names.length);
    // ترتيب ملف النصوص للعرض، وترتيب الجدول للمنطق؛ والأسماء واحدة.
    expect(
      [...(ANSWER_STATES[question.id]?.map(rule => rule.state) ?? [])].sort(),
      `س${question.id}`,
    ).toEqual(names);
  }
});

const failures: string[] = [];
let count = 0;
for (const question of APPROVED_QUESTIONS) {
  const askQuestion = BY_ID.get(question.id);
  if (!askQuestion) continue;
  (ANSWER_STATES[question.id] ?? []).forEach((rule, index) => {
    count += 1;
    const tag = `س${question.id} «${rule.state}»`;
    const { sample, result } = composedState(askQuestion, index);
    if (!sample) return failures.push(`${tag}: بيانات الحالة لم تتحقق`);
    if (result.state !== rule.state) failures.push(`${tag}: اختيرت «${result.state}»`);
    if (CLEAN.test(result.text)) failures.push(`${tag}: نص ناقص ${result.text}`);
    // بيانات هذه الحالة لا تحقق حالة قبلها، فهي حالة يمكن الوصول إليها.
    ANSWER_STATES[question.id]?.slice(0, index).forEach(before => {
      if (conditionHolds(before.when, [sample], 0, OPTIONS))
        failures.push(`${tag}: تحققت قبلها «${before.state}»`);
    });
  });
}

it("عددها 184، وكلها تُركَّب باسمها وبلا موضع فارغ", () => {
  expect(count).toBe(184);
  expect(failures, failures.join("\n")).toEqual([]);
});

it("القيم تُعرض كما في الشاشات: مال بثلاث منازل، وجمع عربي، وتاريخ بأرقام", () => {
  const receivables = sampleFor(BY_ID.get(39) as AskQuestion, 2);
  const profit = sampleFor(BY_ID.get(11) as AskQuestion, 2);
  expect(receivables).not.toBeNull();
  expect(profit).not.toBeNull();
  const owed = receivables as AskFigureAnswer;
  expect(compose(39, [owed])?.text).toBe(
    `لك ${formatMoney(Math.abs(owed.value?.amount ?? 0))} عند ${owed.rowsTotal} زبائن، أكبرها على كهرباء: 4.000.`,
  );
  expect(compose(11, [profit as AskFigureAnswer])?.text).toBe(
    `صافي ربحك هذا الشهر ${formatMoney(Math.abs((profit as AskFigureAnswer).value?.amount ?? 0))}.`,
  );
  expect(formatMoney(1_250_500)).toBe("1,250.500");
  expect(formatMoney(-2000)).toBe("-2.000");
  expect(formatCount(1, "طلب")).toBe("طلب واحد");
  expect(formatCount(2, "طلب")).toBe("طلبان");
  expect(formatCount(3, "طلب")).toBe("3 طلبات");
  expect(formatCount(11, "طلب")).toBe("11 طلباً");
  expect(formatCount(100, "طلب")).toBe("100 طلب");
  expect(formatCount(3, "شهر")).toBe("3 أشهر");
  expect(formatDate("2027-01-05")).toBe("05/01/2027");
  expect(formatTime("15:30")).toBe("03:30 م");
  expect(formatTime("09:05")).toBe("09:05 ص");
  expect(formatPercent(3000)).toBe("30%");
  expect(formatPercent(3050)).toBe("30.50%");
  expect(formatQuantity(1500)).toBe("1.5");
  expect(formatQuantity(2000)).toBe("2");
});

it("نقص قيمة أو وحدة لا تناسب الموضع يعيد «لا جواب بعد» لا نصاً ناقصاً", () => {
  const broken = sampleAnswer({ value: null });
  expect(compose(22, [broken])).toMatchObject({
    state: null,
    text: NO_ANSWER,
    buttons: ["أرسل السؤال لتحسين مايكرو"],
  });
  const countUnit = sampleAnswer({ value: { unit: "count", amount: 5 } });
  expect(compose(22, [countUnit])?.text).toBe(NO_ANSWER);
  expect(compose(11, [])?.text).toBe(NO_ANSWER);
  expect(compose(22, [sampleAnswer()], { ...OPTIONS, words: {} })?.text).toBe(
    "وصلت مبيعات هذا الأسبوع إلى 5.000.",
  );
});

it("الجمل المرافقة من القسم 2 تُبنى من نقص البيانات، وكل نقص له نصه", () => {
  const gaps = composeGapNotes([
    sampleAnswer({
      gaps: [
        { kind: "opening_balance_unknown" },
        { kind: "absence", from: "2027-01-03", to: "2027-01-06" },
        { kind: "products_without_cost", count: 2 },
        { kind: "reconciliation_due", lastOn: null },
        { kind: "no_data_in_period", firstOn: "2027-01-10" },
        { kind: "unnamed_operations", count: 4 },
      ],
    }),
  ]);
  expect(gaps.map(line => line.text)).toEqual([
    "لم يُسجَّل رصيدك الافتتاحي بعد، لذلك لا يُعرف المجموع.",
    "لم تُسجَّل عمليات بين 03/01/2027 و06/01/2027، فقد يكون الرقم ناقصاً.",
    "لم يدخل في الحساب منتجان بلا تكلفة.",
    "لم تطابق رصيدك بعد، فقد يختلف عن المال الموجود.",
    "لا توجد بيانات في 01/2027. أول عملية مسجّلة كانت 10/01/2027.",
    "4 عمليات بلا اسم، فلا تظهر عند الأشخاص.",
  ]);
  const others = composeGapNotes([
    sampleAnswer({
      gaps: [
        { kind: "reconciliation_due", lastOn: "2026-12-01" },
        { kind: "no_monthly_payments" },
        { kind: "orders_without_price", count: 2 },
        { kind: "too_few_days", days: 4 },
      ],
    }),
  ]);
  expect(others.map(line => line.text)).toEqual([
    "آخر مطابقة للرصيد كانت 01/12/2026، فقد يختلف عن المال الموجود.",
    "لا توجد مواعيد دفع شهرية مسجّلة، فقد تكون التزاماتك أكبر.",
    "طلبان بلا سعر، فلا تدخل في المجموع.",
    "الحساب مبني على 4 أيام فقط، فهو تقديري.",
  ]);
  expect(gaps[0]?.buttons).toEqual(["أضف الرصيد"]);
  expect(composeGapNotes([sampleAnswer({ gaps: [{ kind: "no_data_in_period", firstOn: null }] })])).toEqual(
    [],
  );
});

it("فترة المستخدم تحل محل «هذا الشهر» و«الشهر الماضي» في النص المعتمد", () => {
  const options = {
    ...OPTIONS,
    words: { ...OPTIONS.words, periodLabel: "12/2026", previousLabel: "11/2026" },
  };
  expect(compose(11, [sampleAnswer()], options)?.text).toBe("صافي ربحك في شهر 12/2026: 5.000.");
  expect(compose(23, [sampleAnswer()], options)?.text).toBe(
    "في ارتفاع. زادت 2.000 مقارنة بالأيام نفسها من شهر 11/2026.",
  );
  const labelled = (label: string) =>
    compose(11, [sampleAnswer()], { ...OPTIONS, words: { ...OPTIONS.words, periodLabel: label } })?.text;
  expect(labelled("14/01/2027")).toBe("صافي ربحك يوم 14/01/2027: 5.000.");
  expect(labelled("منذ البداية")).toBe("صافي ربحك منذ البداية: 5.000.");
});

it("تسمية الفترة: شهر برقمه، وآخر 7 أيام، ومنذ البداية", () => {
  expect(periodLabel({ kind: "month", from: "2026-12-01", to: "2026-12-31" })).toBe("12/2026");
  expect(periodLabel({ kind: "last_days", from: "2027-01-09", to: "2027-01-15" })).toBe("آخر 7 أيام");
  expect(periodLabel({ kind: "since_start", from: null, to: "2027-01-15" })).toBe("منذ البداية");
  expect(periodLabel({ kind: "range", from: "2027-01-01", to: "2027-01-10" })).toBe(
    "من 01/01/2027 إلى 10/01/2027",
  );
  expect(periodLabel({ kind: "day", from: "2027-01-15", to: "2027-01-15" })).toBe("15/01/2027");
});

const TIME = "10:30";

it("الجمل العامة (القسم 2)", () => {
  expect(composeGeneral("محادثة سابقة", [DATE, TIME])).toEqual({
    text: "جواب يوم 10/01/2027 الساعة 10:30 ص.",
    buttons: ["حدّث الجواب"],
  });
  expect(composeGeneral("اسمان متشابهان", ["رنا العبادي", "رنا الحسن"])).toEqual({
    text: "أيهما تقصد؟",
    buttons: ["رنا العبادي", "رنا الحسن"],
  });
  expect(composeGeneral("أول 3 أيام من الشهر", [3, cash(20)])?.text).toBe(
    "بدأ الشهر قبل 3 أيام. الشهر الماضي كان 20.000.",
  );
  const plain: GeneralKey[] = [
    "الرصيد الافتتاحي غير مسجّل",
    "مشتريات مواد كبيرة",
    "الشهر لم ينتهِ والمقارنة بالماضي",
    "المبالغ مخفية",
  ];
  for (const key of plain) expect(composeGeneral(key)?.text, key).toBeTruthy();
  expect(APPROVED_GENERAL).toHaveLength(16);
});

it("أسئلة التسجيل (القسم 3) وحقول البطاقة تحيل إليها", () => {
  expect(composeRecording("مبلغ البيع")).toEqual({ text: "كم المبلغ؟", buttons: [] });
  const where: RecordingKey = "أين المال";
  expect(composeRecording(where)).toEqual({
    text: "أين وضعت المبلغ؟",
    buttons: ["الكاش", "الحساب", "لم يُدفع بعد"],
  });
  expect(askForField("amount")).toEqual({ text: "كم المبلغ؟", buttons: [] });
  expect(askForField("category")).toEqual({
    text: "ما نوع المصروف؟",
    buttons: ["أكثر الأنواع استعمالاً", "نوع آخر"],
  });
  expect(askForField("box")).toEqual(composeRecording(where));
  expect(askForField("to_box")).toEqual({
    text: "من أي صندوق إلى أي صندوق؟",
    buttons: ["من الكاش إلى الحساب", "من الحساب إلى الكاش"],
  });
  expect(askForField("person", "collect")?.text).toBe("ممن حصّلت؟");
  expect(askForField("person", "pay_debt")?.text).toBe("لمن دفعت؟");
  expect(askForField("person", "sale")?.text).toBe("على من الباقي؟");
  expect(askForField("person", "credit_purchase")?.text).toBe("لمن الباقي؟");
  expect(askForField("person", "pay_schedule")?.text).toBe("أي موعد دفعت؟");
  expect(askForField("person", "expense")?.text).toBe("من الشخص؟");
  expect(askForField("date", "order")).toEqual({
    text: "ما موعد الطلب؟",
    buttons: ["اليوم", "غداً", "تاريخ آخر"],
  });
  expect(askForField("date", "expense")?.text).toBe("في أي يوم كانت؟");
  for (const field of ["item", "quantity", "time", "paid"] as const)
    expect(askForField(field)?.text, field).toBeTruthy();
  expect(composeRecording("عدة عمليات", [3])?.text).toBe("هذه 3 عمليات. راجعها قبل الحفظ:");
  expect(composeRecording("حُفظ جزء", [2, 1])?.text).toBe("حُفظت عمليتان، وبقيت عملية واحدة.");
});

it("سؤال الصندوق بحسب نوع العملية", () => {
  // «من أين دفعت؟» لما يخرج، و«أين وضعت المبلغ؟» لما يدخل؛ والأزرار ما يقبله الحفظ وحده.
  expect(askForField("box", "expense")?.buttons).toEqual(["الكاش", "الحساب", "من مالي الخاص", "لم أدفع بعد"]);
  expect(askForField("box", "pay_debt")).toEqual({ text: "من أين دفعت؟", buttons: ["الكاش", "الحساب"] });
  expect(askForField("box", "collect")).toEqual({
    text: "أين وضعت المبلغ؟",
    buttons: ["الكاش", "الحساب"],
  });
});

it("الحالات الخاصة (القسم 4)", () => {
  const unknown: SpecialKey = "لم يُفهم";
  const outside: SpecialKey = "خارج الموضوع";
  const forecast: SpecialKey = "توقع";
  const market: SpecialKey = "السوق أو التوصيل";
  const worry: SpecialKey = "قلق وفيه ربح";
  const unclear: SpecialKey = "غير واضح";
  expect(composeSpecial(unknown)).toEqual({
    text: "لم أفهم السؤال. اكتبه بطريقة أخرى، أو اختر من الأسئلة.",
    buttons: ["كل الأسئلة"],
  });
  expect(composeSpecial("لا جواب بعد")).toEqual({
    text: NO_ANSWER,
    buttons: ["أرسل السؤال لتحسين مايكرو"],
  });
  expect(composeSpecial(outside, ["كم ربحت هذا الشهر؟"])?.text).toBe(
    "أساعدك في مال مشروعك وإدارته فقط. جرّب مثلاً: «كم ربحت هذا الشهر؟».",
  );
  expect(composeSpecial(forecast, [cash(300), cash(120)])?.text).toBe(
    "لا يمكن تأكيد ربح قادم. المسجّل للشهر القادم: طلبات بـ300.000، ودفعات بـ120.000.",
  );
  expect(composeSpecial(forecast, [cash(300)])).toBeNull();
  expect(composeSpecial(unclear)?.buttons).toEqual(["سؤال", "سؤال", "سؤال"]);
  expect(composeSpecial(market, ["السوق"])?.text).toBe("هذا في صفحة السوق.");
  expect(composeSpecial(worry, [cash(50)])?.text).toBe("لنراجع الأرقام معاً: المشروع يربح هذا الشهر 50.000.");
});

it("كل سطر في الأقسام 2 إلى 4 يُملأ كاملاً بقيم مناسبة، بلا موضع فارغ", () => {
  const valueFor = (name: string) =>
    name === "مبلغ"
      ? cash(1)
      : name.startsWith("عدد:")
        ? 2
        : name === "تاريخ"
          ? DATE
          : name === "وقت"
            ? "10:30"
            : name === "مدة"
              ? 3
              : "كلمة";
  const composers = [
    [APPROVED_GENERAL, composeGeneral],
    [APPROVED_RECORDING, composeRecording],
    [APPROVED_SPECIAL, composeSpecial],
  ] as const;
  for (const [lines, composeLine] of composers) {
    for (const line of lines) {
      const filled = composeLine(line.key as never, placeholders(line).map(valueFor));
      expect(filled, line.key).not.toBeNull();
      expect(CLEAN.test(`${filled?.text ?? ""} ${filled?.buttons.join(" ") ?? ""}`), line.key).toBe(false);
    }
  }
  expect(APPROVED_RECORDING).toHaveLength(36);
  expect(APPROVED_SPECIAL).toHaveLength(18);
});

it("نصوص الأعطال بلا مواضع، وكل مفتاح موجود", () => {
  expect(composeFailure("لا إنترنت").text).toBe("لا يوجد اتصال. نصّك محفوظ، وترسله عند عودة الاتصال.");
  expect(composeFailure("رُفض الإذن").buttons).toEqual(["شغّله"]);
  expect(APPROVED_FAILURES).toHaveLength(9);
  for (const line of APPROVED_FAILURES) expect(placeholders(line), line.key).toEqual([]);
});

it("المصادر: قيمة الجواب، والصفوف، والحقائق، والمدة، والجمع", () => {
  const answer = sampleAnswer();
  const ctx = { answers: [answer], index: 0, options: OPTIONS };
  expect(resolve("v", ctx)).toEqual({ value: 5000, unit: "fils" });
  expect(resolve("rl", ctx).value).toBe("كهرباء");
  expect(resolve("r1", ctx)).toEqual({ value: 2000, unit: "fils" });
  const opening = sampleAnswer({
    rows: [{ ...(answer.rows[0] as NonNullable<(typeof answer.rows)[number]>), key: "opening" }],
  });
  expect(resolve("rk", { ...ctx, answers: [opening] }).value).toBe("الرصيد الافتتاحي");
  const negative = sampleAnswer({ facts: { netProfitFils: -2500 } });
  expect(resolve("f:netProfitFils", { ...ctx, answers: [negative] })).toEqual({
    value: -2500,
    unit: "fils",
  });
  expect(resolve("add:0.v:1.v", { ...ctx, answers: [answer, sampleAnswer({ value: money(7) })] })).toEqual({
    value: 12000,
    unit: "fils",
  });
  const ads = sampleAnswer({ facts: { adsFils: 900, previousAdsFils: 400 } });
  expect(resolve("diff:f:adsFils:f:previousAdsFils", { ...ctx, answers: [ads] })).toEqual({
    value: 500,
    unit: "fils",
  });
  expect(resolve("age:ro", ctx)).toEqual({ value: 5, unit: "count" });
  expect(
    resolve("age:ro", {
      ...ctx,
      options: OPTIONS_NO_TODAY,
    }),
  ).toEqual({
    value: null,
    unit: "text",
  });
  expect(resolve("opt:nothing", ctx).value).toBeNull();
  expect(resolve("upl", ctx).value).toBe("كهرباء");
  expect(resolve("upd", ctx)).toEqual({ value: 2000, unit: "fils" });
  expect(resolve("dir", ctx).value).toBe("أعلى");
});

it("خطوات الاستعمال (القسم 9) حرفية", () => {
  expect(howToUse("كيف أسجّل بيعاً؟")).toEqual({
    key: "كيف أسجّل بيعاً؟",
    steps: ["افتح «بيع».", "اكتب المبلغ، وأضف المنتج أو الاسم إن أردت.", "اختر أين وُضع المال، ثم احفظ."],
    button: "افتح البيع",
  });
  expect(howToUse("كيف أخفي المبالغ؟")).toEqual({
    key: "كيف أخفي المبالغ؟",
    steps: ["اضغط رمز العين بجانب الرقم."],
    button: null,
  });
  expect(APPROVED_HOW_TO).toHaveLength(10);
});

it("المثال من أرقام صاحبه (القسم 10)، والتعريف حرفي", () => {
  expect(composeTerm("صافي الربح", [cash(100), cash(30), cash(70)])).toEqual({
    definition: "ما يبقى من المبيعات بعد المصاريف.",
    example: { text: "بعت بـ100.000 وصرفت 30.000، فربحك 70.000.", buttons: [] },
  });
  expect(composeTerm("المطابقة", [DATE])?.example?.text).toBe("آخر مطابقة 10/01/2027.");
  expect(composeTerm("الرصيد", [])?.example).toBeNull();
  expect(APPROVED_TERMS).toHaveLength(15);
  for (const term of APPROVED_TERMS) {
    const values = placeholders({ text: term.example, buttons: [] }).map(name =>
      name === "مبلغ" ? cash(1) : name === "تاريخ" ? DATE : "كيكة",
    );
    const example = composeTerm(term.key as TermKey, values);
    expect(example.definition, term.key).toBe(term.definition);
    expect(example.example !== null && !CLEAN.test(example.example.text), term.key).toBe(true);
  }
});
