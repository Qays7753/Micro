/**
 * جدول حالات الأسئلة الـ92: لكل حالة شرطها على جواب الخادم، ومصادر مواضع نصها بالترتيب.
 *
 * الترتيب هو ترتيب ملف النصوص المعتمد، والشرط الأول المتحقق يفوز، وآخر شرط `else` دائماً.
 * الشرط لغة صغيرة تُقرأ في `compose.ts`؛ والمصادر تُقرأ في `sources.ts`.
 * مواضع بحاجة إلى كلمة لا يحملها جواب الخادم مربوطة بـ`opt:` وتُذكر في تقرير الوكيل.
 */
export interface StateRule {
  state: string;
  when: string;
  slots: readonly string[];
}

type Rules = readonly [state: string, when: string, slots: string];

const rules = (entries: readonly Rules[]): readonly StateRule[] =>
  entries.map(([state, when, slots]) => ({ state, when, slots: slots === "" ? [] : slots.split(" ") }));

export const ANSWER_STATES: Readonly<Record<number, readonly StateRule[]>> = {
  1: rules([
    ["سالب", "v<0", "v"],
    ["صندوق واحد", "rl#=1", "v rl"],
    ["عادي", "else", "v rl"],
  ]),
  2: rules([["عادي", "else", "r0 r1"]]),
  3: rules([
    ["لا دفعات", "f:dueFils=0", "f:balanceFils"],
    ["لا يكفي", "f:remainingFils<0", "f:remainingFils"],
    ["يكفي", "else", "f:remainingFils"],
  ]),
  4: rules([["عادي", "else", "0.v 1.v"]]),
  5: rules([
    ["لا يوجد ربح", "f:netProfitFils<=0", "f:netProfitFils"],
    ["عادي", "else", "f:netProfitFils rl r"],
  ]),
  6: rules([["عادي", "else", "rl r v"]]),
  7: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v rt"],
  ]),
  8: rules([
    ["لم تحدث", "f:reconciledOn=null", ""],
    ["فيه فرق", "f:differenceFils!=0", "f:reconciledOn f:differenceFils"],
    ["مطابق", "else", "f:reconciledOn"],
  ]),
  9: rules([
    ["لا يوجد", "f:differenceFils=0", "f:reconciledOn"],
    ["يوجد", "f:differenceFils>0", "f:differenceFils"],
    ["زيادة", "else", "f:differenceFils"],
  ]),
  10: rules([
    ["لا يوجد", "f:movesCount=0", ""],
    ["يوجد", "else", "f:movesCount rb op:title op:signedFils"],
  ]),
  11: rules([
    ["خسارة", "v<0", "v"],
    ["صفر", "v=0", ""],
    ["ربح", "else", "v"],
  ]),
  12: rules([
    ["لا شهر سابق", "cmp=null", ""],
    ["انخفض", "cmp<0", "d c v"],
    ["ارتفع", "else", "d c v"],
  ]),
  13: rules([
    ["ارتفع", "f:changeFils>0", "rl f:changeFils"],
    ["انخفض", "f:changeFils<0", "rl f:changeFils"],
    ["لم يتغير", "else", "f:changeFils"],
  ]),
  14: rules([
    ["ربح", "f:keptFils>0", "f:keptFils"],
    ["خسارة", "else", "f:keptFils"],
  ]),
  15: rules([["عادي", "else", "rl r"]]),
  16: rules([
    ["لا يوجد", "r>=0", ""],
    ["أكثر من شهر", "neg#>1", "neg# rl r"],
    ["يوجد", "else", "rl r"],
  ]),
  17: rules([
    ["ربح", "v>0", "v opt:firstOn"],
    ["خسارة", "else", "v opt:firstOn"],
  ]),
  18: rules([["عادي", "else", "ro opt:rangeTo r"]]),
  19: rules([
    ["لا يوجد", "rows=0", ""],
    ["يوجد", "else", "rl r opt:profitWithout"],
  ]),
  20: rules([
    ["لا ربح في السعر", "f:marginCenti<=0", ""],
    ["ناقص", "f:salesNeededFils=null", "gapc:products_without_cost"],
    [
      "تجاوزها",
      "f:salesSoFarFils>f:salesNeededFils",
      "f:salesNeededFils diff:f:salesSoFarFils:f:salesNeededFils",
    ],
    ["عادي", "else", "f:salesNeededFils"],
  ]),
  21: rules([
    ["لا شيء اليوم", "v=0", "c"],
    ["أعلى", "cmp>0", "v d"],
    ["أقل", "else", "v c"],
  ]),
  22: rules([["عادي", "else", "v"]]),
  23: rules([
    ["ثبات", "cmp=0", "d"],
    ["انخفاض", "cmp<0", "d"],
    ["ارتفاع", "else", "d"],
  ]),
  24: rules([
    ["بيانات قليلة", "gap:too_few_days", ""],
    ["عادي", "else", "rl r"],
  ]),
  25: rules([["عادي", "else", "v n"]]),
  26: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  27: rules([
    ["لا يوجد", "0.v=0&1.v=0", ""],
    ["يوجد", "else", "add:0.v:1.v opt:bigger"],
  ]),
  28: rules([["عادي", "else", "rl r ro"]]),
  29: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v opt:topCategory"],
  ]),
  30: rules([["عادي", "else", "rl r"]]),
  31: rules([
    ["لا يوجد", "up#=0", ""],
    ["يوجد", "else", "upl upd"],
  ]),
  32: rules([["عادي", "else", "v"]]),
  33: rules([
    ["لا يوجد", "v=0", "flt:category"],
    ["عادي", "else", "v flt:category"],
  ]),
  34: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  35: rules([["عادي", "else", "rl r ro"]]),
  36: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  37: rules([
    ["لا إعلانات", "f:adsFils=0", ""],
    ["لم ترتفع", "f:salesFils<=f:previousSalesFils", "diff:f:adsFils:f:previousAdsFils"],
    ["ارتفعا", "else", "diff:f:adsFils:f:previousAdsFils diff:f:salesFils:f:previousSalesFils"],
  ]),
  38: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v n"],
  ]),
  39: rules([
    ["لا يوجد", "v=0", ""],
    ["واحد", "rt=1", "rl r"],
    ["يوجد", "else", "v rt rl r"],
  ]),
  40: rules([
    ["لا يوجد", "v=0", ""],
    ["الأقدم", "else", "rl r age:ro"],
  ]),
  41: rules([
    ["لا يوجد", "v=0", ""],
    ["واحد", "rt=1", "rl r age:ro"],
    ["يوجد", "else", "rt rl r age:ro"],
  ]),
  42: rules([
    ["لا يوجد", "v=0", "opt:person"],
    ["يوجد", "else", "opt:person v n"],
  ]),
  43: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  44: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v rt"],
  ]),
  45: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v rt rl r"],
  ]),
  46: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rt v rl ro"],
  ]),
  47: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rt rl r age:ro"],
  ]),
  48: rules([
    ["لا دفعات", "f:dueFils=0", ""],
    ["لا", "f:remainingFils<0", "f:remainingFils"],
    ["نعم", "else", "f:remainingFils"],
  ]),
  49: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rt v rl"],
  ]),
  50: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  51: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rl r"],
  ]),
  52: rules([
    ["لا يوجد", "f:ordersCount=0&f:paymentsCount=0", ""],
    ["يوجد", "else", "f:ordersCount f:paymentsCount rl opt:firstTime"],
  ]),
  53: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v rl ro"],
  ]),
  54: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rt rl ro"],
  ]),
  55: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "rt v rl r"],
  ]),
  56: rules([
    ["لا يوجد", "status=not_found", ""],
    ["ملغى", "f:cancelled!=null", "opt:person f:orderNumber"],
    ["مكتمل", "f:deliveredOn!=null", "opt:person f:orderNumber f:deliveredOn"],
    ["متأخر", "f:plannedOn<today", "opt:person f:orderNumber f:plannedOn f:leftFils"],
    ["قادم", "else", "opt:person f:orderNumber f:plannedOn f:paidFils f:leftFils"],
  ]),
  57: rules([
    ["ناقص", "gap:orders_without_price", "v gapc:orders_without_price"],
    ["عادي", "else", "v n"],
  ]),
  58: rules([
    ["كلها", "v=n", ""],
    ["عادي", "else", "v n"],
  ]),
  59: rules([
    ["لا يوجد", "0.v=0", ""],
    ["يوجد", "else", "0.v 1.v"],
  ]),
  60: rules([
    ["لا يوجد", "v=0", ""],
    ["خاسر", "rmin<0", "rl rmin"],
    ["يوجد", "else", "v rl rmin"],
  ]),
  61: rules([["عادي", "else", "rl r opt:sales"]]),
  62: rules([["عادي", "else", "rl r"]]),
  63: rules([
    ["لا يوجد", "rows=0", ""],
    ["يوجد", "else", "rl rc r"],
  ]),
  64: rules([
    ["بلا تكلفة", "v=null", "opt:product"],
    ["عادي", "else", "v opt:price opt:cost"],
  ]),
  65: rules([
    ["لا يوجد", "f:productsCount=0", ""],
    ["يوجد", "else", "f:productsCount rl"],
  ]),
  66: rules([["عادي", "else", "rl r v"]]),
  67: rules([
    ["ناقص", "status=needs_input", "opt:component"],
    ["يخسر", "f:newProfitFils<0", "f:newProfitFils"],
    ["عادي", "else", "f:currentProfitFils f:newProfitFils"],
  ]),
  68: rules([["عادي", "else", "f:priceFils f:markupCenti f:costFils"]]),
  69: rules([
    ["لا يوجد", "f:productsCount=0", ""],
    ["يوجد", "else", "f:productsCount rl"],
  ]),
  70: rules([["عادي", "else", "rl r rc"]]),
  71: rules([["عادي", "else", "rl r"]]),
  72: rules([
    ["لا يوجد", "f:customersCount=0", ""],
    ["يوجد", "else", "f:customersCount rl age:ro"],
  ]),
  73: rules([["عادي", "else", "f:repeatCount f:allCount"]]),
  74: rules([["عادي", "else", "rl r"]]),
  75: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  76: rules([
    ["خسارة", "f:netProfitFils<0", "f:withdrawalsFils"],
    ["نعم", "f:withdrawalsFils>f:netProfitFils", "diff:f:withdrawalsFils:f:netProfitFils"],
    ["لا", "else", "f:withdrawalsFils f:netProfitFils"],
  ]),
  77: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  78: rules([["عادي", "else", "v"]]),
  79: rules([["عادي", "else", "rk r"]]),
  80: rules([
    ["صعب", "verdict=hard", "f:balanceFils opt:gap opt:step"],
    ["خسارة", "verdict=loss", "f:netProfitFils opt:reason"],
    ["يحتاج متابعة", "verdict=attention", "f:balanceFils opt:attention"],
    ["جيد", "else", "f:balanceFils f:netProfitFils"],
  ]),
  81: rules([
    ["لا يوجد", "f:itemsCount=0", ""],
    ["يوجد", "else", "rk opt:reason"],
  ]),
  82: rules([
    ["لا يوجد", "f:itemsCount=0", ""],
    ["يوجد", "else", "f:itemsCount rk"],
  ]),
  83: rules([["عادي", "else", "f:netSalesFils f:expensesFils f:netProfitFils dir cp:from d"]]),
  84: rules([
    ["ناقص", "f:gapsCount>0", "f:gapsCount rk"],
    ["كاملة", "else", "opt:lastOn"],
  ]),
  85: rules([
    ["لا يوجد", "v=0", ""],
    ["عادي", "else", "v"],
  ]),
  86: rules([["عادي", "else", "v"]]),
  87: rules([
    ["لا يوجد", "0.v=0", "opt:product"],
    ["عادي", "else", "0.v opt:product 1.v"],
  ]),
  88: rules([
    ["لا يوجد", "v=0", "opt:person"],
    ["يوجد", "else", "opt:person rl r ro v"],
  ]),
  89: rules([
    ["لا يوجد", "f:customersCount=0", ""],
    ["عادي", "else", "f:customersCount"],
  ]),
  90: rules([
    ["لا يوجد", "f:productsCount=0", "opt:component"],
    ["عادي", "else", "f:productsCount opt:component rlist"],
  ]),
  91: rules([
    ["لا يوجد", "v=0", ""],
    ["يوجد", "else", "v rt rl"],
  ]),
  92: rules([["عادي", "else", "opt:description f:amountFils f:recordedAt f:recordedAt"]]),
};
