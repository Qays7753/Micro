/**
 * ش1 acceptance (أمر المالك 31/12/2026 — سبب تغيّر الربح، DOC-074): الدالة
 * النقية src/domain/manage/figures/profitExplanation.ts — حساب سبب تغيّر
 * صافي الربح بين الفترتين بالفلس الصحيح، بجمل كاملة بمفاتيحها ومعاملاتها
 * الجاهزة، لا كلمات تُركّب في الواجهة.
 *
 * التغطية (قبول البند حرفياً):
 *  1. اختبار لكل سطر في جدول الجملة الأولى (7 حالات).
 *  2. ولكل عامل في الاتجاهين: المبيعات والمرتجعات والخصومات والمصاريف
 *     كالسبب الأكبر، وكالعامل المعاكس في الجملة الثالثة.
 *  3. وللتعادل: المبيعات ثم المصاريف ثم المرتجعات، وبين التصنيفات أبجدياً.
 *  4. ولكل سبب null من الدالة (الفترة الفارغة؛ والغياب غير المكتمل —
 *     و«لا مقارنة» شرط الخادم في اختباره).
 *  5. مجموع آثار العوامل يساوي تغيّر الربح في مئة حالة مولّدة ببذرة ثابتة.
 *  6. عامل على مشروع حقيقي: ربح 50 صار 38، والمبيعات زادت 5، والمصاريف
 *     زادت 17 منها «مواد وتغليف» 12.
 *
 * المنسّق هنا نصّي بسيط (رقم الفلس كما هو: «12 د»)، وأرقام الفترات اختيرت
 * صغيرة ليبقى التوقع مقروءًا كنص الأمر (ربح 50 صار 38)؛ تنسيق قائمة الدخل
 * الفعلي (jodTextFromFils) في اختبار الخادم. كل فترة في الاختبارات
 * متسقة: مجموع تصنيفاتها = مصاريفها.
 */
import { describe, expect, it } from "vitest";
import {
  profitExplanationOf,
  profitFactorEffects,
  type ProfitExplanationKey,
  type ProfitExplanationPeriodFigures,
  type ProfitExplanationSentence,
} from "../../../../src/domain/manage/figures/profitExplanation.js";

const formatAmount = (fils: number): string => `${fils} د`;

/** فترة من مبيعاتها ومرتجعاتها ومصاريفها وتصنيفاتها — التصنيفات متوازنة مع المصاريف. */
function period(
  salesFils: number,
  returnsFils: number,
  expensesFils: number,
  expensesByCategory: Array<[string, number]> = [],
): ProfitExplanationPeriodFigures {
  const categories = expensesByCategory.map(([category, fils]) => ({ category, fils }));
  const listed = categories.reduce((sum, c) => sum + c.fils, 0);
  /* ما بقي من المصاريف بلا تصنيف مذكور يُكمّل في «أخرى» — فالمعطيات دائمًا متسقة. */
  if (listed < expensesFils) categories.push({ category: "other", fils: expensesFils - listed });
  return { salesFils, returnsFils, expensesFils, expensesByCategory: categories };
}

function explain(current: ProfitExplanationPeriodFigures, previous: ProfitExplanationPeriodFigures) {
  return profitExplanationOf({ current, previous, incompleteAbsence: false, formatAmount });
}

/** الجمل كنصوص مفاتيح ومعاملاتها للقراءة السريعة في التوقعات. */
function rendered(sentences: ProfitExplanationSentence[] | null): string {
  return (sentences ?? []).map(s => `${s.key} ${JSON.stringify(s.params)}`).join(" | ");
}

/** الجملة الأولى وحدها كنص — ترمي على null (الاختبارات هنا كلها لها شرح). */
function first(sentences: ProfitExplanationSentence[] | null): string {
  if (sentences === null) throw new Error("expected an explanation");
  return rendered([sentences[0]!]);
}

describe("ش1 — الجملة الأولى: النتيجة (كل سطر في الجدول)", () => {
  it("ربح ثم ربح أكبر: ارتفع صافي الربح {amount} عن الفترة السابقة", () => {
    /* 50 صار 62 والمبيعات وحدها زادت 12. */
    expect(rendered(explain(period(112, 0, 50), period(100, 0, 50)))).toBe(
      'px.profit_up {"amount":"12 د"} | px.cause_sales_up {"amount":"12 د"}',
    );
  });

  it("ربح ثم ربح أقل: انخفض صافي الربح {amount} عن الفترة السابقة", () => {
    /* 50 صار 38 والمصاريف وحدها زادت 12. */
    expect(rendered(explain(period(100, 0, 62), period(100, 0, 50)))).toBe(
      'px.profit_down {"amount":"12 د"} | px.cause_expenses_up_category {"amount":"12 د","category":"other"}',
    );
    /* وإلى صفر تماماً: انخفض صافي الربح 50. */
    expect(first(explain(period(50, 0, 50), period(100, 0, 50)))).toBe('px.profit_down {"amount":"50 د"}');
  });

  it("بلا تغيير: لم يتغيّر صافي الربح عن الفترة السابقة — الجملة الأولى وحدها", () => {
    const sentences = explain(period(120, 10, 60), period(100, 0, 50));
    expect(sentences).toEqual([{ key: "px.unchanged", params: {} }]);
    /* وخسارتان متعادلتان: الجملة الأولى وحدها كذلك. */
    expect(explain(period(20, 0, 45), period(20, 0, 45))).toEqual([{ key: "px.unchanged", params: {} }]);
  });

  it("خسارة ثم ربح أو صفر: صافي الربح {amount}، مقابل خسارة {pre} في الفترة السابقة", () => {
    /* −20 صار 5 والمصاريف وحدها نقصت 25. */
    expect(rendered(explain(period(60, 0, 55), period(60, 0, 80)))).toBe(
      'px.to_profit {"amount":"5 د","pre":"20 د"} | px.cause_expenses_down_category {"amount":"25 د","category":"other"}',
    );
    /* وإلى صفر تماماً: صافي الربح صفر. */
    expect(first(explain(period(60, 0, 60), period(60, 0, 80)))).toBe(
      'px.to_profit {"amount":"0 د","pre":"20 د"}',
    );
  });

  it("ربح أو صفر ثم خسارة: صافي الخسارة {amount}، مقابل ربح {pre} في الفترة السابقة", () => {
    /* 30 صار −20: المبيعات نقصت 60 والمصاريف نقصت 10. */
    expect(rendered(explain(period(40, 0, 60), period(100, 0, 70)))).toBe(
      'px.to_loss {"amount":"20 د","pre":"30 د"} | px.cause_sales_down {"amount":"60 د"} | px.despite_expenses_down {"amount":"10 د"}',
    );
    /* ومن صفر إلى خسارة: مقابل ربح 0. */
    expect(first(explain(period(0, 0, 7), period(50, 0, 50)))).toBe(
      'px.to_loss {"amount":"7 د","pre":"0 د"}',
    );
    /* ومن ربح إلى صفر: ضمن «ربح ثم ربح أقل» (الصفر من جهة الربح). */
    expect(first(explain(period(50, 0, 50), period(100, 0, 50)))).toBe('px.profit_down {"amount":"50 د"}');
  });

  it("خسارة ثم خسارة أكبر: ارتفع صافي الخسارة {amount} عن الفترة السابقة", () => {
    expect(rendered(explain(period(20, 0, 45), period(20, 0, 30)))).toBe(
      'px.loss_up {"amount":"15 د"} | px.cause_expenses_up_category {"amount":"15 د","category":"other"}',
    );
  });

  it("خسارة ثم خسارة أقل: انخفض صافي الخسارة {amount} عن الفترة السابقة", () => {
    expect(rendered(explain(period(20, 0, 30), period(20, 0, 45)))).toBe(
      'px.loss_down {"amount":"15 د"} | px.cause_expenses_down_category {"amount":"15 د","category":"other"}',
    );
  });
});

describe("ش1 — الجملة الثانية: أكبر سبب (كل عامل في الاتجاهين)", () => {
  it("الربح ارتفع: السبب الأكبر ارتفاع المبيعات {amount}", () => {
    expect(rendered(explain(period(130, 0, 50), period(100, 0, 50)))).toBe(
      'px.profit_up {"amount":"30 د"} | px.cause_sales_up {"amount":"30 د"}',
    );
  });

  it("الربح تراجع: السبب الأكبر انخفاض المبيعات {amount}", () => {
    expect(rendered(explain(period(70, 0, 50), period(100, 0, 50)))).toBe(
      'px.profit_down {"amount":"30 د"} | px.cause_sales_down {"amount":"30 د"}',
    );
  });

  it("الربح تراجع: السبب الأكبر ارتفاع المرتجعات والخصومات {amount}", () => {
    expect(rendered(explain(period(100, 20, 50), period(100, 0, 50)))).toBe(
      'px.profit_down {"amount":"20 د"} | px.cause_returns_up {"amount":"20 د"}',
    );
  });

  it("الربح ارتفع: السبب الأكبر انخفاض المرتجعات والخصومات {amount}", () => {
    expect(rendered(explain(period(100, 0, 50), period(100, 20, 50)))).toBe(
      'px.profit_up {"amount":"20 د"} | px.cause_returns_down {"amount":"20 د"}',
    );
  });

  it("الربح تراجع: السبب الأكبر ارتفاع المصاريف {amount}، وأبرزها: {category} — التصنيف الذي ارتفع أكثر", () => {
    /* المواد 45 → 30 (−15)، الغاز 2 → 20 (+18)، أخرى 3 → 17 (+14): المجموع +17 وأبرزها الغاز. */
    const s = explain(
      period(100, 0, 67, [
        ["materials_packaging", 30],
        ["gas", 20],
        ["other", 17],
      ]),
      period(100, 0, 50, [
        ["materials_packaging", 45],
        ["gas", 2],
        ["other", 3],
      ]),
    );
    expect(s![0]).toEqual({ key: "px.profit_down", params: { amount: "17 د" } });
    expect(s![1]).toEqual({
      key: "px.cause_expenses_up_category",
      params: { amount: "17 د", category: "gas" },
    });
    /* المصاريف عامل واحد (صافي حركتها +17): حركة تصنيف داخلها ليست عاملاً معاكساً. */
    expect(s).toHaveLength(2);
  });

  it("الربح ارتفع: السبب الأكبر انخفاض المصاريف {amount}، وأبرزها: {category} — التصنيف الذي انخفض أكثر", () => {
    /* المواد 40 → 20 (−20)، الغاز 12 → 12، أخرى 15 → 18 (+3): المجموع −17 وأبرزها المواد. */
    const s = explain(
      period(100, 0, 50, [
        ["materials_packaging", 20],
        ["gas", 12],
        ["other", 18],
      ]),
      period(100, 0, 67, [
        ["materials_packaging", 40],
        ["gas", 12],
        ["other", 15],
      ]),
    );
    expect(s![0]).toEqual({ key: "px.profit_up", params: { amount: "17 د" } });
    expect(s![1]).toEqual({
      key: "px.cause_expenses_down_category",
      params: { amount: "17 د", category: "materials_packaging" },
    });
    expect(s).toHaveLength(2);
  });
});

describe("ش1 — الجملة الثالثة: العامل المعاكس (كل عامل في الاتجاهين)", () => {
  it("الربح تحسّن: في المقابل، ارتفعت المصاريف {amount}", () => {
    expect(rendered(explain(period(130, 0, 60), period(100, 0, 50)))).toBe(
      'px.profit_up {"amount":"20 د"} | px.cause_sales_up {"amount":"30 د"} | px.despite_expenses_up {"amount":"10 د"}',
    );
  });

  it("الربح تحسّن: في المقابل، انخفضت المبيعات {amount}", () => {
    expect(rendered(explain(period(80, 0, 10), period(100, 0, 50)))).toBe(
      'px.profit_up {"amount":"20 د"} | px.cause_expenses_down_category {"amount":"40 د","category":"other"} | px.despite_sales_down {"amount":"20 د"}',
    );
  });

  it("الربح تحسّن: في المقابل، ارتفعت المرتجعات والخصومات {amount}", () => {
    expect(rendered(explain(period(130, 10, 50), period(100, 0, 50)))).toBe(
      'px.profit_up {"amount":"20 د"} | px.cause_sales_up {"amount":"30 د"} | px.despite_returns_up {"amount":"10 د"}',
    );
  });

  it("الربح تراجع: في المقابل، ارتفعت المبيعات {amount}", () => {
    expect(rendered(explain(period(105, 0, 67), period(100, 0, 50)))).toBe(
      'px.profit_down {"amount":"12 د"} | px.cause_expenses_up_category {"amount":"17 د","category":"other"} | px.despite_sales_up {"amount":"5 د"}',
    );
  });

  it("الربح تراجع: في المقابل، انخفضت المرتجعات والخصومات {amount}", () => {
    expect(rendered(explain(period(100, 5, 60), period(100, 10, 50)))).toBe(
      'px.profit_down {"amount":"5 د"} | px.cause_expenses_up_category {"amount":"10 د","category":"other"} | px.despite_returns_down {"amount":"5 د"}',
    );
  });

  it("الربح تراجع: في المقابل، انخفضت المصاريف {amount}", () => {
    expect(rendered(explain(period(70, 0, 45), period(100, 0, 50)))).toBe(
      'px.profit_down {"amount":"25 د"} | px.cause_sales_down {"amount":"30 د"} | px.despite_expenses_down {"amount":"5 د"}',
    );
  });

  it("العامل المعاكس الأكبر وحده يُذكر", () => {
    /* الربح +40: المبيعات +100 (السبب)، المصاريف +20 ومرتجعات +40 معاكسان — يُذكر الأكبر (المرتجعات 40) وحده. */
    const s = explain(period(200, 40, 60), period(100, 0, 40));
    expect(s).toHaveLength(3);
    expect(s![2]).toEqual({ key: "px.despite_returns_up", params: { amount: "40 د" } });
  });

  it("بلا عامل معاكس: الجملتان وحدهما", () => {
    expect(explain(period(130, 0, 50), period(100, 0, 50))).toHaveLength(2);
  });
});

describe("ش1 — التعادل: المبيعات ثم المصاريف ثم المرتجعات؛ وبين التصنيفات أبجدياً", () => {
  it("المبيعات والمصاريف تعادلان في اتجاه الربح: المبيعات", () => {
    /* الربح +60: المبيعات +30 والمصاريف نقصت 30 (+30) — المبيعات أولاً. */
    expect(explain(period(130, 0, 20), period(100, 0, 50))![1]!.key).toBe("px.cause_sales_up");
    /* المبيعات نقصت 30 والمصاريف زادت 30: المبيعات أولاً كذلك. */
    expect(explain(period(70, 0, 80), period(100, 0, 50))![1]!.key).toBe("px.cause_sales_down");
  });

  it("المصاريف والمرتجعات يتعادلان: المصاريف", () => {
    /* الربح +60: المرتجعات نقصت 30 (+30) والمصاريف نقصت 30 (+30) — المصاريف أولاً. */
    expect(explain(period(100, 0, 20), period(100, 30, 50))![1]!.key).toBe("px.cause_expenses_down_category");
    /* الربح −60: المرتجعات زادت 30 والمصاريف زادت 30 — المصاريف أولاً. */
    expect(explain(period(100, 30, 50), period(100, 0, 20))![1]!.key).toBe("px.cause_expenses_up_category");
  });

  it("العامل المعاكس المتعادل: المبيعات ثم المصاريف ثم المرتجعات", () => {
    /* الربح −15: المصاريف +55 (السبب)، المبيعات +20 والمرتجعات −20 (نقصت) معاكسان — المبيعات أولاً. */
    const s = explain(period(120, 10, 125), period(100, 30, 70));
    expect(s![1]!.key).toBe("px.cause_expenses_up_category");
    expect(s![2]!.key).toBe("px.despite_sales_up");
    /* الربح +10: المبيعات +30 (السبب)، المرتجعات +10 والمصاريف +10 معاكسان — المصاريف أولاً. */
    expect(explain(period(130, 20, 60), period(100, 10, 50))![2]!.key).toBe("px.despite_expenses_up");
  });

  it("التصنيفان المتهاديان: أبجدياً", () => {
    /* ارتفع المصاريف 20 من تصنيفين ارتفع كل منهما 10: gas قبل materials_packaging أبجدياً. */
    const s = explain(
      period(100, 0, 70, [
        ["gas", 10],
        ["materials_packaging", 10],
        ["other", 50],
      ]),
      period(100, 0, 50, [["other", 50]]),
    );
    expect(s![1]).toEqual({
      key: "px.cause_expenses_up_category",
      params: { amount: "20 د", category: "gas" },
    });
    expect(s).toHaveLength(2);
  });

  it("التصنيف الذي تحرك في الاتجاه المعاكس لا يُذكر", () => {
    /* ارتفعت المصاريف 17: gas ارتفع 20 وother نقص 3 — يُذكر gas وحده، وother عامل معاكس. */
    const s = explain(
      period(100, 0, 67, [
        ["gas", 20],
        ["other", 47],
      ]),
      period(100, 0, 50, [
        ["gas", 0],
        ["other", 50],
      ]),
    );
    expect(s![1]).toEqual({
      key: "px.cause_expenses_up_category",
      params: { amount: "17 د", category: "gas" },
    });
  });
});

describe("ش1 — أسباب null من الدالة النقية", () => {
  it("الفترة السابقة بلا مبيعات ولا مصاريف ولا مرتجعات: null", () => {
    expect(explain(period(100, 0, 50), period(0, 0, 0))).toBeNull();
  });

  it("الفترة الحالية بلا مبيعات ولا مصاريف ولا مرتجعات: null", () => {
    expect(explain(period(0, 0, 0), period(100, 0, 50))).toBeNull();
  });

  it("إحدى الفترتين تتقاطع مع غياب غير مكتمل: null", () => {
    expect(
      profitExplanationOf({
        current: period(100, 0, 50),
        previous: period(80, 0, 50),
        incompleteAbsence: true,
        formatAmount,
      }),
    ).toBeNull();
  });

  it("مرتجعات وحدها أو مصاريف وحدها فترة غير فارغة: شرح وليس null", () => {
    /* الفترة السابقة خسارة (−30 ثم −60) والنتيجة ربح 30: «خسارة ثم ربح». */
    expect(explain(period(100, 20, 50), period(0, 30, 0))![0]).toEqual({
      key: "px.to_profit",
      params: { amount: "30 د", pre: "30 د" },
    });
    expect(explain(period(100, 20, 50), period(0, 0, 60))![0]).toEqual({
      key: "px.to_profit",
      params: { amount: "30 د", pre: "60 د" },
    });
  });
});

describe("ش1 — مجموع آثار العوامل يساوي تغيّر الربح (مئة حالة مولّدة ببذرة ثابتة)", () => {
  it("بذرة 20261231: 100 حالة", () => {
    /* مولّد LCG صغير بلا Math.random — حتمي. */
    let seed = 20261231;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    let explained = 0;
    for (let i = 0; i < 100; i += 1) {
      const sales = next() % 200000;
      const returns = next() % 20000;
      const expenses = next() % 150000;
      const prevSales = next() % 200000;
      const prevReturns = next() % 20000;
      const prevExpenses = next() % 150000;
      const current = period(sales, returns, expenses);
      const previous = period(prevSales, prevReturns, prevExpenses);
      const effects = profitFactorEffects(current, previous);
      const profitChange = sales - returns - expenses - (prevSales - prevReturns - prevExpenses);
      expect(effects.sales + effects.returns + effects.expenses).toBe(profitChange);
      /* الآثار بإشارتها: زيادة المبيعات موجبة وزيادة المرتجعات أو المصاريف سالبة. */
      expect(effects.sales).toBe(sales - prevSales);
      expect(effects.returns).toBe(prevReturns - returns);
      expect(effects.expenses).toBe(prevExpenses - expenses);
      const empty = (p: ProfitExplanationPeriodFigures): boolean =>
        p.salesFils === 0 && p.returnsFils === 0 && p.expensesFils === 0;
      const sentences = explain(current, previous);
      if (empty(current) || empty(previous)) {
        expect(sentences).toBeNull();
        continue;
      }
      explained += 1;
      expect(sentences).not.toBeNull();
      const first = sentences![0]!;
      if (profitChange === 0) {
        expect(first.key).toBe("px.unchanged");
        expect(sentences).toHaveLength(1);
        continue;
      }
      expect(first.key).not.toBe("px.unchanged");
      expect(sentences!.length).toBeGreaterThanOrEqual(2);
      const direction = profitChange > 0 ? 1 : -1;
      const factorOf = (key: ProfitExplanationKey): "sales" | "returns" | "expenses" =>
        key.includes("sales") ? "sales" : key.includes("returns") ? "returns" : "expenses";
      const directionOf = (key: ProfitExplanationKey): number =>
        key.endsWith("_up") || key.endsWith("_up_category") ? 1 : -1;
      /* السبب الأكبر: أثره في اتجاه تغيّر الربح نفسه، ولقبه يطابق حركة العامل. */
      const cause = sentences![1]!;
      const effect = effects[factorOf(cause.key)];
      expect(Math.sign(effect)).toBe(direction);
      expect(directionOf(cause.key)).toBe(
        factorOf(cause.key) === "sales" ? Math.sign(effect) : -Math.sign(effect),
      );
      if (sentences!.length === 3) {
        const despite = sentences![2]!;
        const opposing = effects[factorOf(despite.key)];
        expect(Math.sign(opposing)).toBe(-direction);
        expect(directionOf(despite.key)).toBe(
          factorOf(despite.key) === "sales" ? Math.sign(opposing) : -Math.sign(opposing),
        );
      }
    }
    expect(explained).toBeGreaterThan(90);
  });
});

describe("ش1 — عامل على مشروع حقيقي: ربح 50 صار 38", () => {
  it("المبيعات زادت 5، والمصاريف زادت 17 منها «مواد وتغليف» 12", () => {
    const s = explain(
      period(105, 0, 67, [
        ["materials_packaging", 62],
        ["gas", 5],
      ]),
      period(100, 0, 50, [
        ["materials_packaging", 50],
        ["gas", 0],
      ]),
    );
    expect(s).toEqual([
      { key: "px.profit_down", params: { amount: "12 د" } },
      { key: "px.cause_expenses_up_category", params: { amount: "17 د", category: "materials_packaging" } },
      { key: "px.despite_sales_up", params: { amount: "5 د" } },
    ]);
  });
});
