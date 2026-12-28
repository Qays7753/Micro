/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 2:
 * قراءة تقويم «الطلبات» الخادمية (مواصفة MICRO-ORDERS-CALENDAR-1.0 الجزء
 * ج2/ج4، والأمر §3.1).
 *
 * ما هذه الوحدة:
 *  - نقطة القراءة الواحدة للتقويم: مدى حتى 42 يومًا، ولكل يوم في المدى
 *    { count, hasOverdue } وقائمة يومه (id، customerName،
 *    firstLineDescription، status، time) — العدد والنقطة من البيانات نفسها
 *    (مواصفة ج2: «العدد في العنوان والنقطة من الاستعلام نفسه دائمًا»).
 *  - overdueTotal: كل الطلبات المتأخرة في المشروع (لا المتأخرة في اليوم
 *    المختار ولا في المدى) — ج2: «N متأخرة» تعدّ الكل.
 *  - يوم الطلب (ج2 حرفيًا): الملغى والمجدول والمتأخر بتاريخ التسليم
 *    المخطط، والمسلَّم (بانتظار الدفع أو مكتملاً) بتاريخ التسليم الفعلي —
 *    deliveredOn من موديول القراءة الواحد نفسه (readModel.ts، القيد
 *    الفعّال Q5) عبر readSaleRows، لا تنفيذ ثانٍ للحالات.
 *  - الشرط: tracked = true وhidden_from_tracker = false (ج2)؛ طلب بلا يوم
 *    داخل المدى لا يظهر.
 *  - ترتيب القائمة (ج2): الوقت تصاعديًا ثم ما لا وقت له ثم رقم الطلب.
 *    لا وقت للطلب في Micro اليوم (لا في الجدول ولا صف العرض ولا النموذج —
 *    تقرير المقارنة §2 فرق 3) فtime = null دائمًا، ودالة الترتيب تبقى
 *    جاهزة لحقل وقت إن أُضيف لاحقًا (الأمر §3.1).
 *
 * ما ليست هذه الوحدة: لا UI ولا حالة عميل — وحدة الحالة النقية في
 * client/src/application/manage/ordersCalendarState.ts (ج1/ج3/ج4)، والشكل
 * والحركة في مستودع المكونات. المتتبّع الحالي (TrackerPage) لا يُمسّ
 * (قرار المالك D-17: الفرق الأول مقبول كما هو).
 */
import type postgres from "postgres";
import { localDatePlusDays } from "../../../../../src/domain/shared/numeric.js";
import { readSaleRows, type SaleRow } from "./saleRows.js";
import { isVisibleTrackerSale } from "../../../../../src/domain/manage/figures/index.js";

/** الحالات الخمس §6 (من موديول القراءة الواحد — لا تُخزَّن ولا تُعاد هنا). */
export type OrdersCalendarSaleStatus =
  "cancelled" | "scheduled" | "overdue" | "delivered_unpaid" | "completed";

/** صف الطلب في قائمة اليوم (ج2): حقول العرض وحدها — لا أرقام مالية. */
export interface OrdersCalendarOrder {
  id: string;
  /** نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب القصير. */
  orderNo: number | null;
  /** نق1 (أمر المالك 28/12/2026 — manage-batch-a): الوقت (دقائق من
   *  منتصف الليل) والمدة بالدقائق — null بلا قيمة. */
  time: number | null;
  durationMinutes: number | null;
  customerName: string | null;
  /** ق2 (27/12/2026): العنوان الجاهز للعرض من الخادم (حقل واحد). */
  title: string | null;
  titleText: string;
  firstLineDescription: string;
  status: OrdersCalendarSaleStatus;
}

/** يوم واحد في المدى: العدد والنقطة والقائمة من البيانات نفسها. */
export interface OrdersCalendarDay {
  date: string;
  count: number;
  hasOverdue: boolean;
  orders: OrdersCalendarOrder[];
}

/** جواب GET /api/manage-v2/orders-calendar?from=…&to=… */
export interface OrdersCalendarResponse {
  from: string;
  to: string;
  /** كل المتأخرات في المشروع (المتتبَّعة غير المخفية) — لا اليوم ولا المدى. */
  overdueTotal: number;
  /** يوم لكل تاريخ في المدى شاملًا الطرفين (مدى حتى 42 يومًا — الأمر §3.1). */
  days: OrdersCalendarDay[];
}

/** يوم الطلب في التقويم (ج2): الملغى/المجدول/المتأخر بالمخطط، والمسلَّم
 * بالفعلي (deliveredOn من الدفتر — نفس مصدر readModel). دالة نقية. */
export function calendarDayOf(
  row: Pick<SaleRow, "status" | "plannedDeliveryOn" | "deliveredOn">,
): string | null {
  switch (row.status) {
    case "cancelled":
    case "scheduled":
    case "overdue":
      return row.plannedDeliveryOn;
    case "delivered_unpaid":
    case "completed":
      return row.deliveredOn;
    default:
      return null;
  }
}

/** ترتيب قائمة اليوم (ج2 + نق1 أمر manage-batch-a 28/12/2026): صاحب
 * الوقت أولاً تصاعدياً، ثم بلا وقت بالترتيب الحالي (المعرّف). */
export function compareCalendarOrders(
  a: Pick<OrdersCalendarOrder, "time" | "id">,
  b: Pick<OrdersCalendarOrder, "time" | "id">,
): number {
  if (a.time !== null && b.time !== null) {
    return a.time - b.time || a.id.localeCompare(b.id);
  }
  if (a.time !== null) return -1;
  if (b.time !== null) return 1;
  return a.id.localeCompare(b.id);
}

/** من يظهر (ج2): المتتبَّع غير المخفي — أيًا كانت حالته. ر7 (أمر المالك
 * 27/12/2026): الشرط دالة المجال المشتركة isVisibleTrackerSale نفسها
 * التي تعدّ حالات اللوحة — فلا يفترق عدد المتأخرة في الموضعين. */
function visibleTrackerRows(rows: SaleRow[]): SaleRow[] {
  return rows.filter(isVisibleTrackerSale);
}

/** قراءة تقويم الطلبات لمدى [from, to] شاملًا الطرفين.
 * الشرط المسبق الموثق: المدى صالح (from ≤ to وبحجم ≤ 42 يومًا) — التحقق
 * ورفض 400 في المسار (worker/api)، وهنا يوثَّق الشرط ويُحرس باختبار. */
export async function readOrdersCalendar(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  from: string,
  to: string,
): Promise<OrdersCalendarResponse> {
  const rows = visibleTrackerRows(await readSaleRows(sql, projectId, today));

  // يوم كل طلب — طلب بلا يوم (حالة غير معروفة) أو بيوم خارج المدى لا يظهر.
  const byDay = new Map<string, OrdersCalendarOrder[]>();
  for (const row of rows) {
    const day = calendarDayOf(row);
    if (day === null || day < from || day > to) continue;
    const orders = byDay.get(day) ?? [];
    orders.push({
      id: row.id,
      orderNo: row.orderNo,
      time: row.plannedTimeMinutes,
      durationMinutes: row.plannedDurationMinutes,
      customerName: row.customerName,
      title: row.title,
      titleText: row.titleText,
      firstLineDescription: row.firstLineDescription,
      status: row.status as OrdersCalendarSaleStatus,
    });
    byDay.set(day, orders);
  }

  // يوم لكل تاريخ في المدى — البيانات نفسها للعدد والنقطة والقائمة.
  const days: OrdersCalendarDay[] = [];
  for (let date = from; date <= to;) {
    const orders = (byDay.get(date) ?? []).sort(compareCalendarOrders);
    days.push({
      date,
      count: orders.length,
      hasOverdue: orders.some(order => order.status === "overdue"),
      orders,
    });
    const next = localDatePlusDays(date, 1);
    if (next === null || next <= date) break;
    date = next;
  }

  // «N متأخرة» (ج2): كل متأخرة في المشروع — من المجموعة الظاهرة نفسها
  // (م7: المخفي من المتتبّع لا نقطة ولا صف ولا عدد).
  const overdueTotal = rows.filter(row => row.status === "overdue").length;

  return { from, to, overdueTotal, days };
}
