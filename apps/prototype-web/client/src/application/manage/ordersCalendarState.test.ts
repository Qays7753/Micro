/**
 * أمر منطق «الطلبات» 22/12/2026 — الجزء 2 (مواصفة التقويم د3 م1–م4 وم8
 * وم9، وجدول ج3 كاملاً): اختبارات وحدة حالة تقويم الطلبات النقية.
 *
 * التغطية:
 *  - ج3: كل صف — اختيار يوم في الشهر (لا يطوي ولا يقفز) وفي الأسبوع (إلى
 *    D الجديدة)، الشهر التالي/السابق (1 من الشهر أو اليوم إن كان الشهر
 *    الحالي)، الأسبوع ±7، «ارجع لليوم» بوضعيه، حفظ طلب من «+»، ضغط التبويب
 *    المفتوح (إلى 0)، منتصف الليل (اليوم المختار يتبع)، وفتح التطبيق.
 *  - م1: بعد كل حدث، تاريخ النموذج «+» = selectedDate (المصدر الوحيد).
 *  - م2: 27/11 ثم «الشهر التالي» ← 1/12.
 *  - م3: في الأسبوع 29/12 ثم «التالي» ← 5/1 وتسمية «1/2027» وتبقى أسبوعاً
 *    بلا نصف طيّ (scroll = D لشهر 1/2027).
 *  - م4: 31/12 في الأسبوع — ضغط 1/2027 يعمل ويعيد حساب D للشهر الجديد.
 *  - م8: الحالة لا تُغيَّر في مكانها (reduce لا يمس مدخله)، ولا إرجاع
 *    تمرير ضمنياً — الصفر فقط من initialState وtabPressed.
 *  - م9: لا قراءة لساعة الجهاز — تجميد الساعة لا يغيّر أي ناتج.
 *  - ج4: مدى الشهر مع أسبوعَي الطرفين (≤ 42 يوماً)، والتحميل المسبق
 *    للشهرين المجاورين، ورمز الطلب يمنع كتابة نتيجة قديمة.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORDERS_CALENDAR_LAYOUT,
  collapseDistance,
  createOrdersCalendarLoader,
  initialState,
  isWeekMode,
  monthViewRange,
  newOrderFormDate,
  prefetchRanges,
  reduce,
  weeksInMonthOf,
  type OrdersCalendarEvent,
  type OrdersCalendarState,
} from "@/application/manage/ordersCalendarState";
import type { OrdersCalendarResponse } from "@/application/manage/api";
import { formatMonthR21 } from "@/application/manage/presentation";

/** اليوم المرجعي للاختبارات (مواصفة التقويم: فُحص على 23/12/2026). */
const TODAY = "2026-12-24";
const ROW = ORDERS_CALENDAR_LAYOUT.rowHeight;

function state(selectedDate: string, today: string = TODAY, scroll = 0): OrdersCalendarState {
  return { selectedDate, today, scroll };
}

describe("ج3 — اختيار يوم", () => {
  it("في الشهر: ذلك اليوم، والتمرير لا يتغير (لا يطوي ولا يقفز)", () => {
    const before = state("2026-12-24", TODAY, 0);
    const after = reduce({ type: "daySelected", date: "2026-12-10" }, before);
    expect(after.selectedDate).toBe("2026-12-10");
    expect(after.scroll).toBe(0);
    expect(after.today).toBe(TODAY);
  });

  it("في الأسبوع: ذلك اليوم، وإلى D الجديدة أول القائمة ويبقى أسبوعاً", () => {
    const weekState = state("2026-12-24", TODAY, collapseDistance("2026-12-24"));
    const after = reduce({ type: "daySelected", date: "2026-12-28" }, weekState);
    expect(after.selectedDate).toBe("2026-12-28");
    expect(after.scroll).toBe(collapseDistance("2026-12-28"));
    expect(isWeekMode(after)).toBe(true);
  });

  it("م4: 31/12 في الأسبوع — ضغط 1/2027 (رمادي لكن قابل للضغط) يعمل ويعيد حساب D", () => {
    const weekState = state("2026-12-31", TODAY, collapseDistance("2026-12-31"));
    const after = reduce({ type: "daySelected", date: "2027-01-01" }, weekState);
    expect(after.selectedDate).toBe("2027-01-01");
    /* 1/2027 ستة أسابيع (ب2) فD = 5 × 44 = 220 — لا نصف طيّ. */
    expect(after.scroll).toBe(5 * ROW);
    expect(isWeekMode(after)).toBe(true);
  });
});

describe("ج3 — أسهم الشهر", () => {
  it("م2: 27/11 مختاراً ثم «الشهر التالي» ← 1/12 مختاراً", () => {
    const after = reduce({ type: "monthNext" }, state("2026-11-27", "2026-11-27", 0));
    expect(after.selectedDate).toBe("2026-12-01");
    expect(after.scroll).toBe(0);
  });

  it("الشهر الهدف هو شهر اليوم ← اليوم نفسه مختاراً", () => {
    const after = reduce({ type: "monthNext" }, state("2026-11-27", TODAY, 0));
    expect(after.selectedDate).toBe(TODAY);
  });

  it("السابق يعبر حدود السنة: 1/2027 ← 12/2026، و1 من الشهر (إلا شهر اليوم)", () => {
    const after = reduce({ type: "monthPrev" }, state("2027-01-15", "2027-03-10", 0));
    expect(after.selectedDate).toBe("2026-12-01");
  });
});

describe("ج3 — أسهم الأسبوع", () => {
  it("م3: في الأسبوع 29/12 ثم «التالي» ← 5/1، والتسمية شهر 1/2027، وتبقى أسبوعاً بلا نصف طيّ", () => {
    const weekState = state("2026-12-29", TODAY, collapseDistance("2026-12-29"));
    const after = reduce({ type: "weekNext" }, weekState);
    expect(after.selectedDate).toBe("2027-01-05");
    /* تسمية R-21 الحرفية المنفّذة تبقي الصفر البادئ للشهر — «1/2027» في
     * المواصفة تعني الشهر نفسه (المشتق من selectedDate لا مخزّن). */
    expect(formatMonthR21(after.selectedDate)).toBe("01/2027");
    expect(after.selectedDate.slice(0, 7)).toBe("2027-01");
    expect(after.scroll).toBe(collapseDistance("2027-01-05"));
    expect(after.scroll).toBe(5 * ROW);
    expect(isWeekMode(after)).toBe(true);
  });

  it("السابق: 3/1/2027 ← 27/12/2026 وD لشهر 12/2026", () => {
    const after = reduce({ type: "weekPrev" }, state("2027-01-03", TODAY, collapseDistance("2027-01-03")));
    expect(after.selectedDate).toBe("2026-12-27");
    expect(after.scroll).toBe(collapseDistance("2026-12-27"));
  });
});

describe("ج3 — «ارجع لليوم» وحفظ الطلب والتبويب والمنتصف", () => {
  it("«ارجع لليوم»: يبقى على وضعه — شهراً أو أسبوعاً", () => {
    const month = reduce({ type: "returnToToday" }, state("2026-11-05", TODAY, 0));
    expect(month.selectedDate).toBe(TODAY);
    expect(month.scroll).toBe(0);

    const week = reduce(
      { type: "returnToToday" },
      state("2026-11-05", TODAY, collapseDistance("2026-11-05")),
    );
    expect(week.selectedDate).toBe(TODAY);
    expect(week.scroll).toBe(collapseDistance(TODAY));
    expect(isWeekMode(week)).toBe(true);
  });

  it("حفظ طلب جديد من «+»: تاريخ الطلب المحفوظ، والوضع كما هو", () => {
    const month = reduce({ type: "orderSaved", date: "2026-12-30" }, state("2026-12-24", TODAY, 0));
    expect(month.selectedDate).toBe("2026-12-30");
    expect(month.scroll).toBe(0);

    const week = reduce(
      { type: "orderSaved", date: "2026-12-30" },
      state("2026-12-24", TODAY, collapseDistance("2026-12-24")),
    );
    expect(week.selectedDate).toBe("2026-12-30");
    expect(week.scroll).toBe(collapseDistance("2026-12-30"));
  });

  it("ضغط تبويب «الطلبات» وهو مفتوح: إلى 0 (الشهر مفتوحاً)", () => {
    const after = reduce({ type: "tabPressed" }, state("2026-12-24", TODAY, collapseDistance("2026-12-24")));
    expect(after.selectedDate).toBe("2026-12-24");
    expect(after.scroll).toBe(0);
  });

  it("منتصف الليل: لا يتغير إلا «اليوم» المختار فيتبع اليوم الجديد", () => {
    const notToday = reduce(
      { type: "todayChanged", today: "2026-12-25" },
      state("2026-12-20", "2026-12-24", 0),
    );
    expect(notToday.selectedDate).toBe("2026-12-20");
    expect(notToday.today).toBe("2026-12-25");
    expect(notToday.scroll).toBe(0);

    const follows = reduce(
      { type: "todayChanged", today: "2026-12-25" },
      state("2026-12-24", "2026-12-24", 0),
    );
    expect(follows.selectedDate).toBe("2026-12-25");
    expect(follows.scroll).toBe(0);

    /* عبور الشهر في وضع الأسبوع: D تُعاد للشهر الجديد في الإطار نفسه. */
    const crossing = reduce(
      { type: "todayChanged", today: "2027-01-01" },
      state("2026-12-31", "2026-12-31", collapseDistance("2026-12-31")),
    );
    expect(crossing.selectedDate).toBe("2027-01-01");
    expect(crossing.scroll).toBe(collapseDistance("2027-01-01"));
  });

  it("فتح التطبيق من جديد: اليوم مختاراً والشهر مفتوحاً (initialState)", () => {
    const fresh = initialState("2027-03-09");
    expect(fresh).toEqual({ selectedDate: "2027-03-09", today: "2027-03-09", scroll: 0 });
  });
});

describe("م1 — المصدر الوحيد: تاريخ نموذج «+» = selectedDate بعد كل حدث", () => {
  it("لكل أحداث ج3: newOrderFormDate يقرأ selectedDate وحده", () => {
    const events: Array<[string, OrdersCalendarEvent]> = [
      ["يوم في الشهر", { type: "daySelected", date: "2026-12-10" }],
      ["الشهر التالي", { type: "monthNext" }],
      ["الشهر السابق", { type: "monthPrev" }],
      ["الأسبوع التالي", { type: "weekNext" }],
      ["الأسبوع السابق", { type: "weekPrev" }],
      ["ارجع لليوم", { type: "returnToToday" }],
      ["حفظ طلب", { type: "orderSaved", date: "2026-12-30" }],
      ["ضغط التبويب المفتوح", { type: "tabPressed" }],
      ["منتصف الليل", { type: "todayChanged", today: "2026-12-25" }],
    ];
    for (const [label, event] of events) {
      const after = reduce(event, state("2026-12-24", TODAY, 0));
      expect(newOrderFormDate(after), label).toBe(after.selectedDate);
    }
  });
});

describe("م8 — الرجوع يعيد المكان: الحالة قيمة لا تُمسّ", () => {
  it("reduce لا يغيّر الحالة المدخلة في أي حدث (نسخ جديدة دائماً)", () => {
    const original = state("2026-12-24", TODAY, collapseDistance("2026-12-24"));
    const frozen = JSON.parse(JSON.stringify(original)) as OrdersCalendarState;
    const events: OrdersCalendarEvent[] = [
      { type: "daySelected", date: "2027-01-02" },
      { type: "monthNext" },
      { type: "monthPrev" },
      { type: "weekNext" },
      { type: "weekPrev" },
      { type: "returnToToday" },
      { type: "orderSaved", date: "2026-12-30" },
      { type: "tabPressed" },
      { type: "todayChanged", today: "2026-12-25" },
    ];
    for (const event of events) {
      reduce(event, original);
      expect(original, event.type).toEqual(frozen);
    }
  });

  it("لا إرجاع تمرير ضمنياً: الصفر فقط من initialState وtabPressed — الرجوع من تفاصيل طلب يقرأ الحالة نفسها", () => {
    const place = reduce(
      { type: "daySelected", date: "2026-12-28" },
      state("2026-12-24", TODAY, collapseDistance("2026-12-24")),
    );
    /* الرجوع من التفاصيل ليس حدثاً: الحالة باقية مكاناً ويوماً كما هي. */
    expect(place.selectedDate).toBe("2026-12-28");
    expect(place.scroll).toBe(collapseDistance("2026-12-28"));
    expect(isWeekMode(place)).toBe(true);
  });
});

describe("م9 — لا قراءة لساعة الجهاز داخل الوحدة", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("تجميد ساعة الجهاز على تاريخ آخر لا يغيّر أي ناتج — اليوم مُمرَّر فقط", () => {
    const events: OrdersCalendarEvent[] = [
      { type: "daySelected", date: "2026-12-10" },
      { type: "monthNext" },
      { type: "weekNext" },
      { type: "returnToToday" },
      { type: "orderSaved", date: "2026-12-30" },
      { type: "todayChanged", today: "2026-12-25" },
    ];
    const runAll = () => {
      let s = initialState("2026-12-24");
      return events.map(event => (s = reduce(event, s)));
    };
    const realRun = runAll();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-07-07T23:45:00Z"));
    const frozenRun = runAll();
    expect(frozenRun).toEqual(realRun);
  });
});

describe("ب2 — D وعدد الأسابيع", () => {
  it("الأمثلة الحرفية للمواصفة: 4 أسابيع 132، و5 أسابيع 176، و6 أسابيع 220", () => {
    expect(weeksInMonthOf("2026-02-10")).toBe(4); // 2/2026
    expect(collapseDistance("2026-02-10")).toBe(3 * ROW);
    expect(weeksInMonthOf("2026-12-10")).toBe(5); // 12/2026
    expect(collapseDistance("2026-12-10")).toBe(4 * ROW);
    expect(weeksInMonthOf("2027-01-10")).toBe(6); // 1/2027
    expect(collapseDistance("2027-01-10")).toBe(5 * ROW);
  });
});

describe("ج4 — مدى التحميل والتحميل المسبق ورمز الطلب", () => {
  it("monthViewRange: الشهر مع أسبوعَي طرفيه من الشهرين المجاورين (≤ 42 يوماً)", () => {
    /* 12/2026: أول الشهر ثلاثاء — الأسبوع يبدأ أحد 29/11، وآخره خميس 31/12
     * فيتم إلى سبت 2/1/2027 (5 أسابيع = 35 يوماً). */
    expect(monthViewRange("2026-12-15")).toEqual({ from: "2026-11-29", to: "2027-01-02" });
    /* 1/2027: ستة أسابيع — من أحد 27/12/2026 إلى سبت 6/2/2027 (42 يوماً). */
    expect(monthViewRange("2027-01-15")).toEqual({ from: "2026-12-27", to: "2027-02-06" });
    /* 2/2026: أربعة أسابيع تامة — 1/2/2026 أحد و28/2/2026 سبت. */
    expect(monthViewRange("2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthViewRange("ليس تاريخاً")).toBeNull();
  });

  it("prefetchRanges: الشهر السابق والحالي والتالي", () => {
    const ranges = prefetchRanges("2026-12-15");
    expect(ranges).toEqual([
      { from: "2026-11-01", to: "2026-12-05" }, // 11/2026: من أحد 1/11 إلى سبت 5/12
      { from: "2026-11-29", to: "2027-01-02" }, // 12/2026
      { from: "2026-12-27", to: "2027-02-06" }, // 1/2027
    ]);
  });

  it("رمز الطلب: نتيجة المدى الذي غادره المستخدم تُرجَع null ولا تُكتب فوق الحالي", async () => {
    const responses = new Map<string, OrdersCalendarResponse>();
    const pending = new Map<string, Array<(value: OrdersCalendarResponse) => void>>();
    const loader = createOrdersCalendarLoader((from, to) => {
      const key = `${from}|${to}`;
      return new Promise(resolve => {
        const waiting = pending.get(key) ?? [];
        waiting.push(resolve);
        pending.set(key, waiting);
      });
    });
    const responseOf = (from: string): OrdersCalendarResponse =>
      ({ from, to: from, overdueTotal: 0, days: [] }) as unknown as OrdersCalendarResponse;

    const oldRequest = loader.load("2026-11-29", "2027-01-02");
    const newRequest = loader.load("2026-12-27", "2027-02-06");
    /* الجديد ينجز أولاً والقديم بعده — القديم لا يُكتب فوق الحالي. */
    pending.get("2026-12-27|2027-02-06")![0]!(responseOf("new"));
    pending.get("2026-11-29|2027-01-02")![0]!(responseOf("old"));
    await expect(newRequest).resolves.toEqual(responseOf("new"));
    await expect(oldRequest).resolves.toBeNull();
  });

  it("التحميل المسبق يملأ الكاش ولا يعيد الطلب، ورمز العرض لا يُزحزح", async () => {
    let calls = 0;
    const loader = createOrdersCalendarLoader(async (from, to) => {
      calls += 1;
      return { from, to, overdueTotal: 0, days: [] } as OrdersCalendarResponse;
    });
    loader.prefetchAround("2026-12-15");
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(3); // السابق والحالي والتالي — مرة لكل مدى
    const current = await loader.load("2026-11-29", "2027-01-02");
    expect(current).toEqual({ from: "2026-11-29", to: "2027-01-02", overdueTotal: 0, days: [] });
    expect(calls).toBe(3); // من الكاش — لا طلب جديد
  });
});
