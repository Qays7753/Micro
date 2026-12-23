/**
 * أمر منطق «الطلبات» 22/12/2026 — الجزء 2 (تقويم «الطلبات» الجزء ج1/ج3/ج4،
 * والأمر §3.2): وحدة الحالة النقية لتقويم الطلبات — **بلا UI**.
 *
 * ما هذه الوحدة (مواصفة MICRO-ORDERS-CALENDAR-1.0):
 *  - ج1: `selectedDate` وحده مصدر الحقيقة للشبكة وعنوان اليوم والقائمة
 *    وتاريخ «+»؛ و`today` يوم عمّان يأتي **مُمرَّراً** من ساعة التطبيق
 *    (R-4)، لا من `Date` هنا (م9: لا قراءة لساعة الجهاز في هذه الوحدة —
 *    يثبتها اختبار بتجميد الساعة). والطيّ مكان التمرير `scroll`: 0 شهر،
 *    و`D` أسبوع — لا متغير «مطوي» ولا `monthStartIso` ولا `monthCollapsed`
 *    ولا `collapseProgress` ولا مفتاح `micro-sim:orders-collapse`: هذه
 *    للمكوّن (مستودع المكونات) وحده، ولم توجد في Micro أصلاً فتُوثَّق هنا
 *    أنها خارج هذه الوحدة حصراً.
 *  - ج3: الجدول كاملاً — اختيار يوم في الشهر (التمرير لا يتغير) وفي
 *    الأسبوع (إلى `D` الجديدة)، الشهر التالي/السابق (1 من الشهر، أو اليوم
 *    إن كان الشهر الحالي)، الأسبوع ±7، «ارجع لليوم»، حفظ طلب من «+»،
 *    الضغط على تبويب «الطلبات» وهو مفتوح (إلى 0)، منتصف الليل («اليوم»
 *    المختار يتبع اليوم الجديد)، وفتح التطبيق من جديد (اليوم، 0).
 *  - ج4: مدى التحميل = الشهر المعروض مع أيام أسبوعَيه الأول والأخير من
 *    الشهرين المجاورين (حتى 42 يوماً)، وتحميل مسبق للشهرين السابق والتالي،
 *    ورمز طلب يمنع كتابة نتيجة قديمة فوق الحالي.
 *
 * الحدود:
 *  - دالة نقية فقط: كل التواريخ عبر نواة التاريخ المشتركة
 *    (`@micro-domain/shared` — ملكية حساب التاريخ R5)، ولا `Date` إطلاقاً.
 *  - «الوضع أسبوع» يُحدد **قبل** تغيير اليوم (ج3) — isWeekMode يقرأ الحالة
 *    الراهنة ثم يتغير اليوم.
 *  - أسبوع من الأحد إلى السبت (فهرس النواة 0 = الأحد).
 *  - `D = (weeks − 1) × rowHeight` (ب2) — rowHeight معامل (44 في المواصفة).
 *  - الدخول الشبكي عبر حقن الدالة (fetchRange) — لا استيراد شبكة هنا؛
 *    الدالة الشبكية نفسها في api/reads.ts (fetchOrdersCalendar).
 *  - المتتبّع الحالي (TrackerPage) لا يُمسّ (قرار المالك D-17 — الفرق
 *    الأول مقبول كما هو)؛ هذه الوحدة لشاشة التقويم القادمة من المكتبة.
 */
import {
  floorRatio,
  localDateMonthEnd,
  localDatePlusDays,
  localDateWeekdayIndex,
  daysInMonthOf,
} from "@micro-domain/shared/index.js";
import type { OrdersCalendarResponse } from "./api/shapes.js";

/** تخطيط الشبكة (ب2/أ2): ارتفاع صف الأسبوع بالبكسل — 44 في المواصفة. */
export interface OrdersCalendarLayout {
  rowHeight: number;
}

export const ORDERS_CALENDAR_LAYOUT: OrdersCalendarLayout = { rowHeight: 44 };

/** الحالة (ج1): اليوم المختار مصدراً واحداً، واليوم المُمرَّر من ساعة
 * التطبيق، والطيّ مكان التمرير (0 شهر، D أسبوع — قيم السكون حصراً). */
export interface OrdersCalendarState {
  selectedDate: string;
  today: string;
  scroll: number;
}

/** أحداث ج3 — كل ما يغيّر الحالة حدث صريح؛ الرجوع من تفاصيل طلب أو تبويب
 * آخر ثم الرجوع ليس حدثاً (الحالة نفسها تبقى مكاناً ويوماً — م8). */
export type OrdersCalendarEvent =
  | { type: "daySelected"; date: string }
  | { type: "monthNext" }
  | { type: "monthPrev" }
  | { type: "weekNext" }
  | { type: "weekPrev" }
  | { type: "returnToToday" }
  | { type: "orderSaved"; date: string }
  | { type: "tabPressed" }
  | { type: "todayChanged"; today: string };

/** فتح التطبيق من جديد (ج3): اليوم مختاراً والشهر مفتوحاً. */
export function initialState(today: string): OrdersCalendarState {
  return { selectedDate: today, today, scroll: 0 };
}

function monthKeyOf(date: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : null;
}

/** إزاحة شهر تقويمي على مفتاح `YYYY-MM` — null للمدخل غير الصالح. */
function monthPlus(monthKey: string, months: number): string | null {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  if (month < 1 || month > 12) return null;
  const total = year * 12 + (month - 1) + months;
  if (!Number.isSafeInteger(total)) return null;
  /* القسمة الصحيحة بالنواة المشتركة (D-02: لا Math.floor خام في التطبيق). */
  const targetYear = floorRatio(total, 12);
  if (targetYear === null) return null;
  const targetMonth = total - targetYear * 12 + 1;
  if (targetYear < 0 || targetYear > 9999) return null;
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}`;
}

/** عدد أسابيع الشهر (صفوف الأحد أولاً) — أساس D (ب2: 12/2026 = 5، و1/2027 = 6). */
export function weeksInMonthOf(date: string): number | null {
  const monthKey = monthKeyOf(date);
  if (monthKey === null) return null;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  const firstOfMonth = `${monthKey}-01`;
  const firstWeekday = localDateWeekdayIndex(firstOfMonth);
  if (firstWeekday === null) return null;
  return Math.ceil((firstWeekday + daysInMonthOf(year, month)) / 7);
}

/** D (ب2): مسافة الطيّ = (عدد أسابيع الشهر − 1) × ارتفاع الصف. */
export function collapseDistance(date: string, rowHeight = ORDERS_CALENDAR_LAYOUT.rowHeight): number {
  const weeks = weeksInMonthOf(date);
  return weeks === null ? 0 : (weeks - 1) * rowHeight;
}

/** «الوضع أسبوع» (ج3): يُحدد من الحالة الراهنة **قبل** تغيير اليوم —
 * التمرير عند D الجديدة كاملاً (قيم السكون 0 أو D حصراً؛ ب4 بلا عتبة نصف). */
export function isWeekMode(
  state: OrdersCalendarState,
  layout: OrdersCalendarLayout = ORDERS_CALENDAR_LAYOUT,
): boolean {
  return state.scroll > 0 && state.scroll >= collapseDistance(state.selectedDate, layout.rowHeight);
}

/** دالة الاختزال النقية (ج3 كاملاً) — لا تغيّر الحالة المدخلة أبداً (م8). */
export function reduce(
  event: OrdersCalendarEvent,
  state: OrdersCalendarState,
  layout: OrdersCalendarLayout = ORDERS_CALENDAR_LAYOUT,
): OrdersCalendarState {
  switch (event.type) {
    /* ضغط يوم: في الشهر لا يطوي ولا يقفز؛ في الأسبوع إلى D الجديدة
     * (أول القائمة، ويبقى أسبوعاً — وإن عبر الشهر يُعاد حساب D للشهر الجديد
     * في الإطار نفسه: ج3/م4). */
    case "daySelected": {
      const weekMode = isWeekMode(state, layout);
      return {
        ...state,
        selectedDate: event.date,
        scroll: weekMode ? collapseDistance(event.date, layout.rowHeight) : state.scroll,
      };
    }
    /* أسهم الشهر (وضع الشهر): 1 من الشهر الهدف؛ وإن كان شهر اليوم: اليوم.
     * التمرير يبقى كما هو (0 في وضع الشهر — السهمان يتغير اسمهما بالوضع ج5). */
    case "monthNext":
    case "monthPrev": {
      const displayed = monthKeyOf(state.selectedDate);
      if (displayed === null) return state;
      const target = monthPlus(displayed, event.type === "monthNext" ? 1 : -1);
      if (target === null) return state;
      const selectedDate = target === monthKeyOf(state.today) ? state.today : `${target}-01`;
      return { ...state, selectedDate, scroll: state.scroll };
    }
    /* أسهم الأسبوع (وضع الأسبوع): ±7 يوماً، وإلى D الجديدة للشهر الذي
     * يقع فيه اليوم الجديد (م3: 29/12 ← 5/1 وتبقى أسبوعاً بلا نصف طيّ). */
    case "weekNext":
    case "weekPrev": {
      const shifted = localDatePlusDays(state.selectedDate, event.type === "weekNext" ? 7 : -7);
      if (shifted === null) return state;
      return { ...state, selectedDate: shifted, scroll: collapseDistance(shifted, layout.rowHeight) };
    }
    /* «ارجع لليوم»: يبقى على وضعه — شهراً أو أسبوعاً (بأسبوع اليوم الجديد). */
    case "returnToToday": {
      const weekMode = isWeekMode(state, layout);
      return {
        ...state,
        selectedDate: state.today,
        scroll: weekMode ? collapseDistance(state.today, layout.rowHeight) : state.scroll,
      };
    }
    /* حفظ طلب جديد من «+»: تاريخ الطلب المحفوظ، والوضع كما هو. */
    case "orderSaved": {
      const weekMode = isWeekMode(state, layout);
      return {
        ...state,
        selectedDate: event.date,
        scroll: weekMode ? collapseDistance(event.date, layout.rowHeight) : state.scroll,
      };
    }
    /* ضغط تبويب «الطلبات» وهو مفتوح: إلى أعلى — الشهر مفتوحاً (ج3). */
    case "tabPressed": {
      return { ...state, scroll: 0 };
    }
    /* منتصف الليل: لا يتغير إلا «اليوم» المختار فيتبع اليوم الجديد؛
     * وD تُعاد للشهر الجديد في وضع الأسبوع في الإطار نفسه (ج3). */
    case "todayChanged": {
      const weekMode = isWeekMode(state, layout);
      const selectedDate = state.selectedDate === state.today ? event.today : state.selectedDate;
      return {
        ...state,
        today: event.today,
        selectedDate,
        scroll: weekMode ? collapseDistance(selectedDate, layout.rowHeight) : state.scroll,
      };
    }
  }
}

/** م1: تاريخ نموذج «+» — من `selectedDate` وحده (الشبكة والعنوان والقائمة
 * والنموذج يقرؤون المصدر الواحد نفسه). */
export function newOrderFormDate(state: OrdersCalendarState): string {
  return state.selectedDate;
}

/** مدى عرض شهر (ج4): الشهر مع أيام أسبوعَيه الأول والأخير من الشهرين
 * المجاورين — من أحد أسبوع أول الشهر إلى سبت أسبوع آخره (≤ 42 يوماً). */
export function monthViewRange(date: string): { from: string; to: string } | null {
  const monthKey = monthKeyOf(date);
  if (monthKey === null) return null;
  const firstOfMonth = `${monthKey}-01`;
  const firstWeekday = localDateWeekdayIndex(firstOfMonth);
  const lastOfMonth = localDateMonthEnd(monthKey);
  if (firstWeekday === null || lastOfMonth === null) return null;
  const from = localDatePlusDays(firstOfMonth, -firstWeekday);
  const lastWeekday = localDateWeekdayIndex(lastOfMonth);
  if (from === null || lastWeekday === null) return null;
  const to = localDatePlusDays(lastOfMonth, 6 - lastWeekday);
  if (to === null) return null;
  return { from, to };
}

function monthViewRangeOfKey(monthKey: string): { from: string; to: string } | null {
  return monthViewRange(`${monthKey}-01`);
}

/** ج4: مدايات التحميل المسبق — الشهر السابق والحالي والتالي. */
export function prefetchRanges(date: string): Array<{ from: string; to: string }> {
  const monthKey = monthKeyOf(date);
  if (monthKey === null) return [];
  const ranges: Array<{ from: string; to: string }> = [];
  for (const target of [monthPlus(monthKey, -1), monthKey, monthPlus(monthKey, 1)]) {
    if (target === null) continue;
    const range = monthViewRangeOfKey(target);
    if (range !== null) ranges.push(range);
  }
  return ranges;
}

/** ج4: المُحمِّل برمز طلب يمنع كتابة نتيجة قديمة — نتيجة مدى غادره
 * المستخدم تُرجَع null ولا تُكتب فوق الحالي؛ والتحميل المسبق يملأ الكاش
 * وحده ولا يزحزح رمز العرض. الدالة الشبكية مُمرَّرة (لا شبكة هنا). */
export interface OrdersCalendarLoader {
  load(from: string, to: string): Promise<OrdersCalendarResponse | null>;
  prefetchAround(selectedDate: string): void;
}

export function createOrdersCalendarLoader(
  fetchRange: (from: string, to: string) => Promise<OrdersCalendarResponse>,
): OrdersCalendarLoader {
  const cache = new Map<string, OrdersCalendarResponse>();
  let displayToken = 0;

  async function fetchAndCache(from: string, to: string): Promise<OrdersCalendarResponse> {
    const key = `${from}|${to}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const response = await fetchRange(from, to);
    cache.set(key, response);
    return response;
  }

  return {
    async load(from, to) {
      const token = ++displayToken;
      const response = await fetchAndCache(from, to);
      /* رمز الطلب: هذا الطلب لم يعد الأحدث — النتيجة القديمة لا تُكتب. */
      return token === displayToken ? response : null;
    },
    prefetchAround(selectedDate) {
      for (const range of prefetchRanges(selectedDate)) {
        void fetchAndCache(range.from, range.to).catch(() => {
          /* التحميل المسبق أفضل-جهد: فشله لا يُسقط شيئاً — يُعاد عند الطلب. */
        });
      }
    },
  };
}
