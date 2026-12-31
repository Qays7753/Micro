/**
 * ش1 (أمر المالك 31/12/2026 — «سبب تغيّر الربح»، عبر DOC-074): الدالة النقية
 * التي تحسب سبب تغيّر صافي الربح بين الفترة الحالية والفترة السابقة في
 * قائمة الدخل.
 *
 * القاعدة (نص الأمر): ثلاثة عوامل فقط — المبيعات والمرتجعات والخصومات
 * والمصاريف. أثر كل عامل على الربح هو فرقه بين الفترتين بإشارته (زيادة
 * المبيعات موجبة، وزيادة المرتجعات أو المصاريف سالبة)، ومجموع الثلاثة
 * يساوي تغيّر الربح بالفلس — بالمعادلة القائمة نفسها: صافي الربح =
 * المبيعات − المرتجعات والخصومات − المصاريف. لا معادلة جديدة ولا تقريب.
 *
 * الجمل (كل حالة جملة كاملة بمفتاحها، لا كلمات تُركّب في الواجهة):
 *  1. النتيجة — دائمًا وواحدة فقط: ارتفاع أو انخفاض أو ثبات، أو الانتقال
 *     بين الربح والخسارة. الصفر من جهة الربح (ربح أو صفر ← خسارة؛ خسارة
 *     ← ربح أو صفر)، وربح أو صفر ← ربح أو صفر يقارن بالمقدار.
 *  2. أكبر سبب — صاحب أكبر أثر في اتجاه تغيّر الربح نفسه؛ وإن كان المصاريف
 *     ذُكر التصنيف الذي تحرك أكثر في الاتجاه نفسه (تصنيف واحد).
 *  3. العامل المعاكس — أكبر عامل أثره عكس اتجاه الربح، إن وُجد.
 *  بلا تغيير في الربح: الجملة الأولى وحدها. عند التعادل: المبيعات ثم
 *  المصاريف ثم المرتجعات؛ وبين التصنيفات أبجدياً (بمفتاح التصنيف —
 *  المجال لا يعرف أسماء العرض).
 *
 * null حين: إحدى الفترتين بلا مبيعات ولا مصاريف ولا مرتجعات، أو إحداهما
 * تتقاطع مع غياب غير مكتمل (يحسبه الخادم بـperiodOverlapsIncompleteAbsence
 * ويمرره عَلَمًا). رصيد افتتاحي مجهول وحده لا يمنع الشرح (لا يغيّر الربح).
 * «لا مقارنة» شرط الخادم (periodComparison فارغة) فلا يصل إلى هنا.
 *
 * المبالغ موجبة بنص الخادم (المنسّق يُمرَّر كما في expectedProfitFils)،
 * والتصنيف مفتاح يُستوفى في الواجهة من الكتالوج كما في صفوف المصاريف.
 *
 * الدالة نقية صرف (R-6): لا ساعة ولا عشوائية ولا قاعدة — أرقام بالفلس
 * الصحيح تصل جاهزة من وحدة القراءة الواحدة.
 */

/** أرقام فترة واحدة كما تحتاجها الجمل — بالفلس الصحيح، المرتجعات موجبة. */
export interface ProfitExplanationPeriodFigures {
  salesFils: number;
  returnsFils: number;
  expensesFils: number;
  /** كل تصنيف له مصروف في الفترة — الغائب في الأخرى صفر. */
  expensesByCategory: ReadonlyArray<{ category: string; fils: number }>;
}

/** مفاتيح الجمل الـ21 — نص كل مفتاح في كتالوج مانج (§10.8). */
export type ProfitExplanationKey =
  /* الجملة الأولى — النتيجة */
  | "px.profit_up"
  | "px.profit_down"
  | "px.unchanged"
  | "px.to_profit"
  | "px.to_loss"
  | "px.loss_up"
  | "px.loss_down"
  /* الجملة الثانية — أكبر سبب */
  | "px.cause_sales_up"
  | "px.cause_sales_down"
  | "px.cause_returns_up"
  | "px.cause_returns_down"
  | "px.cause_expenses_up"
  | "px.cause_expenses_down"
  | "px.cause_expenses_up_category"
  | "px.cause_expenses_down_category"
  /* الجملة الثالثة — العامل المعاكس */
  | "px.despite_sales_up"
  | "px.despite_sales_down"
  | "px.despite_returns_up"
  | "px.despite_returns_down"
  | "px.despite_expenses_up"
  | "px.despite_expenses_down";

/** جملة واحدة: مفتاحها ومعاملاتها الجاهزة (نص المبلغ أو مفتاح التصنيف). */
export interface ProfitExplanationSentence {
  key: ProfitExplanationKey;
  params: Record<string, string>;
}

/** العوامل الثلاثة وآثارها على الربح — أثر كل عامل بفرقه بين الفترتين بإشارته. */
export type ProfitFactorName = "sales" | "returns" | "expenses";

export interface ProfitFactorEffects {
  sales: number;
  returns: number;
  expenses: number;
}

/** آثار العوامل الثلاثة على الربح: Σها = تغيّر الربح بالفلس دائمًا. */
export function profitFactorEffects(
  current: ProfitExplanationPeriodFigures,
  previous: ProfitExplanationPeriodFigures,
): ProfitFactorEffects {
  return {
    sales: current.salesFils - previous.salesFils,
    returns: previous.returnsFils - current.returnsFils,
    expenses: previous.expensesFils - current.expensesFils,
  };
}

function isEmptyPeriod(p: ProfitExplanationPeriodFigures): boolean {
  return p.salesFils === 0 && p.returnsFils === 0 && p.expensesFils === 0;
}

/** ترتيب التعادل: المبيعات ثم المصاريف ثم المرتجعات. */
const FACTOR_ORDER: ReadonlyArray<ProfitFactorName> = ["sales", "expenses", "returns"];

type AmountFormatter = (fils: number) => string;
type Direction = 1 | -1;

function profitOf(p: ProfitExplanationPeriodFigures): number {
  return p.salesFils - p.returnsFils - p.expensesFils;
}

/** صاحب أكبر أثر (بالمقدار) في اتجاه معيّن من العوامل؛ null إن لم يوجد.
 *  المرور بترتيب التعادل مع مقارنة صارمة (>) يجعل الأول في الترتيب يفوز عند التعادل. */
function biggestInDirection(effects: ProfitFactorEffects, sign: Direction): ProfitFactorName | null {
  let best: ProfitFactorName | null = null;
  let bestMagnitude = 0;
  for (const factor of FACTOR_ORDER) {
    const effect = effects[factor];
    if (Math.sign(effect) !== sign) continue;
    const magnitude = Math.abs(effect);
    if (magnitude > bestMagnitude) {
      best = factor;
      bestMagnitude = magnitude;
    }
  }
  return best;
}

/** جملة عامل: «ارتفاع/انخفاض» بحركة العامل نفسه — زاد ← up، ونقص ← down؛
 *  أثر المرتجعات والمصاريف معكوس الإشارة فتُقلب لتصير الحركة. */
function factorSentence(
  prefix: "cause" | "despite",
  factor: ProfitFactorName,
  effectFils: number,
  amount: AmountFormatter,
): ProfitExplanationSentence {
  const moved = factor === "sales" ? effectFils : -effectFils;
  return {
    key: `px.${prefix}_${factor}_${moved > 0 ? "up" : "down"}`,
    params: { amount: amount(effectFils) },
  };
}

/** التصنيف الذي تحرك أكثر في اتجاه حركة المصاريف كلها — تعادل التصنيفات
 *  أبجديًا بمفتاح التصنيف (المجال لا يعرف أسماء العرض)؛ null إن لم يوجد. */
function topMovingCategory(
  current: ProfitExplanationPeriodFigures["expensesByCategory"],
  previous: ProfitExplanationPeriodFigures["expensesByCategory"],
  expensesMoved: number,
): string | null {
  const change = new Map<string, number>();
  for (const c of current) change.set(c.category, c.fils);
  for (const c of previous) change.set(c.category, (change.get(c.category) ?? 0) - c.fils);
  let top: string | null = null;
  let topMove = 0;
  for (const [category, delta] of change) {
    if (Math.sign(delta) !== Math.sign(expensesMoved)) continue;
    const magnitude = Math.abs(delta);
    if (magnitude > topMove || (magnitude === topMove && top !== null && category.localeCompare(top) < 0)) {
      top = category;
      topMove = magnitude;
    }
  }
  return top;
}

/** الجملة الأولى: النتيجة — دائمًا واحدة فقط. الصفر من جهة الربح. */
function resultSentence(
  curProfit: number,
  prevProfit: number,
  amount: AmountFormatter,
): ProfitExplanationSentence {
  if (curProfit === prevProfit) return { key: "px.unchanged", params: {} };
  if ((prevProfit < 0 && curProfit >= 0) || (prevProfit >= 0 && curProfit < 0)) {
    /* الانتقال بين الخسارة والربح: النتيجة الحالية بما هي، مقابل ما كانت. */
    return {
      key: curProfit >= 0 ? "px.to_profit" : "px.to_loss",
      params: { amount: amount(curProfit), pre: amount(prevProfit) },
    };
  }
  const change = Math.abs(curProfit - prevProfit);
  if (curProfit >= 0)
    return {
      key: curProfit > prevProfit ? "px.profit_up" : "px.profit_down",
      params: { amount: amount(change) },
    };
  return { key: curProfit < prevProfit ? "px.loss_up" : "px.loss_down", params: { amount: amount(change) } };
}

/** قائمة الجمل بالترتيب — أو null بقواعد الأمر. */
export function profitExplanationOf(input: {
  current: ProfitExplanationPeriodFigures;
  previous: ProfitExplanationPeriodFigures;
  /** إحدى الفترتين تتقاطع مع غياب غير مكتمل — لا شرح. */
  incompleteAbsence: boolean;
  /** منسّق نص المبلغ من الخادم — تنسيق قائمة الدخل («12.000 د»). */
  formatAmount: AmountFormatter;
}): ProfitExplanationSentence[] | null {
  const { current, previous } = input;
  if (input.incompleteAbsence || isEmptyPeriod(current) || isEmptyPeriod(previous)) return null;

  const curProfit = profitOf(current);
  const prevProfit = profitOf(previous);
  const amount: AmountFormatter = fils => input.formatAmount(Math.abs(fils));
  const first = resultSentence(curProfit, prevProfit, amount);
  if (curProfit === prevProfit) return [first];

  /* الجملة الثانية: أكبر سبب في اتجاه تغيّر الربح — والمصاريف تذكر أبرز تصنيف. */
  const effects = profitFactorEffects(current, previous);
  const direction: Direction = curProfit > prevProfit ? 1 : -1;
  const cause = biggestInDirection(effects, direction);
  /* لا يحدث: Σ الآثار = التغيّر ≠ 0 فلا بد من عامل في الاتجاه — والفشل المغلق أصلًا. */
  if (cause === null) return [first];
  const sentences: ProfitExplanationSentence[] = [first];
  if (cause === "expenses") {
    const moved = current.expensesFils - previous.expensesFils;
    const top = topMovingCategory(current.expensesByCategory, previous.expensesByCategory, moved);
    const kind = moved > 0 ? "up" : "down";
    sentences.push(
      top === null
        ? { key: `px.cause_expenses_${kind}`, params: { amount: amount(effects.expenses) } }
        : {
            key: `px.cause_expenses_${kind}_category`,
            params: { amount: amount(effects.expenses), category: top },
          },
    );
  } else {
    sentences.push(factorSentence("cause", cause, effects[cause], amount));
  }

  /* الجملة الثالثة: أكبر عامل معاكس إن وُجد — بلا تصنيف. */
  const opposing = biggestInDirection(effects, direction === 1 ? -1 : 1);
  if (opposing !== null) sentences.push(factorSentence("despite", opposing, effects[opposing], amount));
  return sentences;
}
