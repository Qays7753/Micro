/**
 * ما ليس سؤال أرقام في «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح2):
 * كيف أستعمل مايكرو (القسم 9)، ومعاني المصطلحات (القسم 10)، والحالات الخاصة
 * (القسم 4)، والتحية وخارج الموضوع. كل جملة من نصوص المحرّك المعتمدة، وكل رقم
 * من الخادم؛ ونص العطل الموحّد (`failureOutcome`) لكل طريق.
 */
import {
  ASK_QUESTIONS,
  composeRecording,
  composeSpecial,
  composeTerm,
  defaultPeriod,
  howToUse,
  type AskFigureAnswer,
  type AskFigureRequest,
  type AskPeriod,
  type AskSpecialCase,
  type HowToKey,
  type TermKey,
} from "@micro-domain/ask/index.js";
import { isOfflineError, isSignedOutError } from "./askApi";
import type { AskFiguresPort, AskOutcome, AskQuestionContext } from "./askQuestion";

/** عطل الشبكة بطريق الشاشة: انقطاع (النص يبقى في الخانة)، أو جلسة انتهت، أو فشل آخر. */
export function failureOutcome(error: unknown): AskOutcome {
  if (isOfflineError(error)) return { kind: "offline" };
  if (isSignedOutError(error)) return { kind: "signed-out" };
  return { kind: "failed" };
}

/* ---- كيف أستعمل مايكرو (القسم 9) ---- */

const HOW_TO: ReadonlyArray<readonly [RegExp, HowToKey]> = [
  [/مرتجع/u, "كيف أسجّل مرتجعاً؟"],
  [/مصروف/u, "كيف أسجّل مصروفاً؟"],
  [/بالدين|على الحساب|آجل/u, "كيف أسجّل بيعاً بالدين؟"],
  [/موعد|مواعيد/u, "كيف أضيف موعد دفع؟"],
  [/مطابق/u, "كيف أطابق الرصيد؟"],
  [/تكلفة/u, "كيف أحسب تكلفة منتج؟"],
  [/عدل/u, "كيف أعدّل عملية؟"],
  [/أخفي|اخفي|إخفاء/u, "كيف أخفي المبالغ؟"],
  [/تحويل|صندوق/u, "كيف أحوّل بين الصناديق؟"],
  [/بيع/u, "كيف أسجّل بيعاً؟"],
];

/** الزر الذي يفتح صفحة الشرح: نصّه المعتمد ومساره في مايكرو. */
export const HOW_TO_PAGES: Readonly<Record<string, string>> = {
  "افتح البيع": "/manage/op/sale",
  "افتح المصروف": "/manage/op/expense",
  "افتح الطلبات": "/manage/tracker",
  "افتح المواعيد": "/manage/payment-dates",
  "افتح المطابقة": "/manage/reconcile",
  "افتح المنتجات": "/manage/products",
  "افتح السجل": "/manage/activity",
  "افتح التحويل": "/manage/op/transfer",
};

function howToOutcome(spoken: string): AskOutcome {
  const key = HOW_TO.find(([pattern]) => pattern.test(spoken))?.[1] ?? "كيف أسجّل بيعاً؟";
  const entry = howToUse(key);
  return {
    kind: "line",
    line: { text: entry.key, buttons: entry.button ? [entry.button] : [], steps: [...entry.steps] },
  };
}

/* ---- معاني المصطلحات (القسم 10): المثال من أرقام هذا الشهر ---- */

const TERMS: ReadonlyArray<readonly [RegExp, TermKey]> = [
  [/صافي قيمة/u, "صافي قيمة المشروع"],
  [/صافي المبيعات/u, "صافي المبيعات"],
  [/صافي الربح/u, "صافي الربح"],
  [/الفرق بين/u, "الفرق بين الربح والرصيد"],
  [/المطابق/u, "المطابقة"],
  [/المستحقات/u, "المستحقات لك"],
  [/الالتزامات/u, "الالتزامات"],
  [/الدفعات الثابتة|المصاريف الثابتة/u, "المصاريف الثابتة"],
  [/الدفعة المقدمة|دفعات مقدمة/u, "الدفعة المقدمة"],
  [/التكلفة/u, "التكلفة"],
  [/الربح المتوقع/u, "الربح المتوقع"],
  [/نقطة التعادل/u, "نقطة التعادل"],
  [/السحب/u, "السحب الشخصي"],
  [/الشطب/u, "الشطب"],
  [/الرصيد/u, "الرصيد"],
];

/** قياسات مثال كل مصطلح بترتيب مواضعه (هذا الشهر إلا ما هو بلا فترة). */
const TERM_MEASURES: Readonly<Record<string, readonly string[]>> = {
  "صافي الربح": ["sales", "expenses", "net_profit"],
  الرصيد: ["balance"],
  "المستحقات لك": ["receivables"],
  الالتزامات: ["payables"],
  "المصاريف الثابتة": ["fixed_monthly_payments"],
  "السحب الشخصي": ["personal_withdrawals"],
  "صافي قيمة المشروع": ["net_worth"],
};

/** فترة الشهر الحالي من نواة التاريخ (حارس ملكية حساب التاريخ: لا حساب تاريخ هنا). */
function monthPeriod(today: string): AskPeriod {
  return defaultPeriod("this_month", today);
}

async function termOutcome(
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  const key = TERMS.find(([pattern]) => pattern.test(spoken))?.[1];
  const measures = key ? TERM_MEASURES[key] : undefined;
  if (!key || !measures) {
    /* مصطلح بلا قياس مباشر: التعريف وحده (المثال يحتاج أرقاماً لا يحملها قياس واحد). */
    const term = composeTerm(key ?? "الرصيد", []);
    return { kind: "line", line: { text: term.definition, buttons: [] } };
  }
  const period = monthPeriod(ctx.today);
  let answers: AskFigureAnswer[];
  try {
    answers = (
      await api.postFigures(
        measures.map(measure => ({ type: "measure", measure, period }) as AskFigureRequest),
      )
    ).answers;
  } catch (error) {
    return failureOutcome(error);
  }
  const term = composeTerm(
    key,
    answers.map(answer => ({ value: answer.value?.amount ?? null, unit: answer.value?.unit ?? "fils" })),
  );
  return {
    kind: "line",
    line: {
      text: [term.definition, term.example?.text ?? ""].filter(Boolean).join(" "),
      buttons: term.example?.buttons ?? [],
    },
  };
}

/* ---- الحالات الخاصة (القسم 4) ---- */

/** الحالات التي يحمل نصّها رقماً من أجوبة الأرقام. */
export async function specialOutcome(
  special: AskSpecialCase,
  spoken: string,
  ctx: AskQuestionContext,
  api: AskFiguresPort,
): Promise<AskOutcome> {
  /* القيمة الغائبة تُمرَّر خاماً بلا قيمة، فيختار المحرّك «لا جواب» بدل اختلاق رقم. */
  const MISSING = { value: null, unit: "text" as const };
  const text = (composed: { text: string; buttons: string[] } | null) => ({
    text: composed?.text ?? "",
    buttons: composed?.buttons ?? [],
  });
  const line = (key: Parameters<typeof composeSpecial>[0], values: (string | number | null)[] = []): AskOutcome => ({
    kind: "line",
    line: text(
      composeSpecial(
        key,
        values.map(value => (value === null ? MISSING : value)),
      ),
    ),
  });
  /* نص القسم 3 المعتمد للتسجيل، وزرّه [افتح الصفحة] يفتح صفحة الشيء نفسه. */
  const pageLine = (key: Parameters<typeof composeRecording>[0], values: string[], page: string): AskOutcome => ({
    kind: "line",
    line: { ...text(composeRecording(key, values)), page },
  });
  switch (special) {
    case "concern": {
      let answer: AskFigureAnswer | undefined;
      try {
        answer = (
          await api.postFigures([{ type: "measure", measure: "net_profit", period: monthPeriod(ctx.today) }])
        ).answers[0];
      } catch (error) {
        return failureOutcome(error);
      }
      const profit = answer?.value?.amount;
      return typeof profit === "number"
        ? line(profit < 0 ? "قلق وفيه خسارة" : "قلق وفيه ربح", profit < 0 ? [Math.abs(profit), ""] : [profit])
        : line("لا جواب بعد");
    }
    case "forecast": {
      let answer: AskFigureAnswer | undefined;
      try {
        answer = (await api.postFigures([{ type: "report", report: "next_month_recorded" }])).answers[0];
      } catch (error) {
        return failureOutcome(error);
      }
      return line("توقع", [answer?.facts.ordersFils ?? null, answer?.facts.paymentsFils ?? null]);
    }
    case "market_or_delivery": {
      const page = /توصيل|سائق|حجز/u.test(spoken) ? "التوصيل" : "السوق";
      const composed = composeSpecial("السوق أو التوصيل", [page]);
      return {
        kind: "line",
        line: {
          text: composed?.text ?? "",
          buttons: composed?.buttons ?? [],
          page: page === "التوصيل" ? "/v2/bookings" : "/market",
        },
      };
    }
    /* ح4: ما يُفعل من صفحته لا من هنا — نص القسم 3 وزرّه يفتح الصفحة. */
    case "future_record":
      return pageLine("تاريخ قادم", [], "/manage/payment-dates");
    case "cancel_order":
      return pageLine("إلغاء أو مرتجع أو حذف", ["الطلب"], "/manage/tracker");
    case "return":
    case "delete_data":
    case "undo":
      return pageLine("إلغاء أو مرتجع أو حذف", ["العملية"], "/manage/activity");
    case "inventory":
      return line("المخزون");
    case "competitors":
      return line("أسعار المنافسين");
    default:
      /* قرض أو ضريبة ومتى يدفع فلان: يحتاجان رقماً لا يحمله جواب اليوم. */
      return line("لا جواب بعد");
  }
}

function smalltalkOutcome(spoken: string): AskOutcome {
  const thanked = /شكر|يسلمو|متلك/u.test(spoken);
  const composed = composeSpecial(thanked ? "شكر" : "تحية");
  return { kind: "line", line: { text: composed?.text ?? "", buttons: [] } };
}

function outsideOutcome(): AskOutcome {
  /* مثال سؤال أرقام يُعرض لسؤال خارج الموضوع: عنوان السؤال 85 من القائمة. */
  const example = ASK_QUESTIONS.find(question => question.id === 85)?.title ?? "";
  const composed = composeSpecial("خارج الموضوع", [example]);
  return { kind: "line", line: { text: composed?.text ?? "", buttons: composed?.buttons ?? [] } };
}
