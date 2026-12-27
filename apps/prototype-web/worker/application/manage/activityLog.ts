/**
 * M5.6 (Manage v2 phase 5 — UX P-41 «الحركات» + §8/§3.10 + R-28): السجل
 * الكامل — كل العمليات صفوف C-10 جاهزة، مجمّعة عرضيًا حسب R-28 (بيع
 * اليوم نفسه · طلب جديد بدفعة · تسليم مع تحصيل)، مع البحث بالاسم وفلتر
 * النوع (مجموعات جدول ج-١) وفلترة الفترة — كلها في الخادم (العميل يعرض
 * الاستجابة كما هي).
 *
 * التجميع عرضي صرف (R-28: "display only") — لا يمس الدومين: البنود
 * الحالية تشارك (النسخ المستبدلة تظهر نسختها الحالية، والملغاة تبقى
 * بوسمها)، والمجمَّع يطابق فلتر أي جزء من أجزائه ومبلغه حسب R-28.
 *
 * ق4 (أمر المرحلة 3 المالية 27/12/2026): التجميع والاتجاه وamountFils
 * صاروا في activityGrouping — المصدر المشترك مع recent-activity (كان
 * التجميع هنا وحده فيبدو البيع الواحد مبلغين في آخر الحركات).
 */
import type postgres from "postgres";
import { periodRangeOf } from "../../../../../src/domain/manage/figures/index.js";
import { computeManageFigures } from "./readModel.js";
import {
  buildActivityLogList,
  fetchActivityOperations,
  fetchWentNegativeMarks,
  type ActivityCompoundRow,
  type ActivityLogRow,
} from "./activityGrouping.js";

/* إعادة تصدير الأنواع المشتركة — مستوردو activityLog كما كانوا. */
export type { ActivityCompoundRow, ActivityLogRow, ActivityDirection } from "./activityGrouping.js";

/** فلتر النوع: «الكل» أو مجموعة جدول ج-١ (مفاتيح الكتالوج). */
export type ActivityTypeFilter =
  | "all"
  | "rep.opening"
  | "op.sale"
  | "op.collect"
  | "op.pay"
  | "op.expense"
  | "op.deposit"
  | "op.withdraw"
  | "op.transfer"
  | "op.reconcile";

/** خريطة ج-١: النوع ← مجموعة الفلتر (بما فيها الشرطية). */
const KIND_GROUPS: Readonly<Record<string, ActivityTypeFilter>> = {
  "OP-SETUP": "rep.opening",
  "OP-ADD-BOX": "rep.opening",
  "OP-ADD-PRIOR-BALANCE": "rep.opening",
  "OP-SALE-CREATE": "op.sale",
  "OP-PREPAYMENT": "op.sale",
  "OP-DELIVER": "op.sale",
  "OP-CANCEL-SALE": "op.sale",
  "OP-RETURN": "op.sale",
  "OP-PRICE-CORRECTION": "op.sale",
  "OP-UNDO-DELIVERY": "op.sale",
  "OP-COLLECT": "op.collect",
  "OP-WRITE-OFF": "op.collect",
  "OP-PAY": "op.pay",
  "OP-EXPENSE": "op.expense",
  "OP-SALE-DELIVERY-COST": "op.expense",
  "OP-OWNER-DEPOSIT": "op.deposit",
  "OP-OWNER-WITHDRAWAL": "op.withdraw",
  "OP-TRANSFER": "op.transfer",
  "OP-MERGE-BOXES": "op.transfer",
  "OP-SPLIT-BOXES": "op.transfer",
  "OP-RECONCILE": "op.reconcile",
};

/** الفلاتر: بحث بالاسم + النوع + الفترة (C-06). */
export interface ActivityLogFilters {
  search?: string;
  type?: ActivityTypeFilter;
  period?: "week" | "month" | "year" | "since_start";
}

/** السجل الكامل بعد التجميع والفلاتر — الأحدث أولًا. */
export async function readActivityLog(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  filters: ActivityLogFilters = {},
): Promise<{ rows: ActivityLogRow[] }> {
  /* حالة الطلب §6 والسعر النهائي من موديول القراءة الواحد (مصدرهما الوحيد). */
  const figures = await computeManageFigures(sql, projectId, today, "month");
  const saleStatus = new Map(figures.salesList.map(sale => [sale.id, sale.status]));
  const salePrice = new Map(figures.salesList.map(sale => [sale.id, sale.finalPriceFils]));

  const [rows, marked] = await Promise.all([
    fetchActivityOperations(sql, projectId),
    fetchWentNegativeMarks(sql, projectId),
  ]);
  const list = buildActivityLogList(rows, { saleStatus, salePrice, marked });

  function matchesSearch(row: ActivityLogRow): boolean {
    const search = filters.search?.trim();
    if (search === undefined || search.length === 0) return true;
    return (row.name ?? "").includes(search);
  }
  const range = filters.period === undefined ? null : periodRangeOf(filters.period, today);

  /* الفلاتر (المجمّع يطابق فلتر أي جزء من أجزائه — R-28). */
  const filtered = list.filter(row => {
    if (!matchesSearch(row)) return false;
    if (filters.type !== undefined && filters.type !== "all") {
      const groups = row.compound
        ? row.members.map(member => KIND_GROUPS[member.kind] ?? "all")
        : [KIND_GROUPS[row.kind] ?? "all"];
      if (!groups.includes(filters.type)) return false;
    }
    if (range !== null) {
      if (row.effectiveOn < range.from || row.effectiveOn > range.to) return false;
    }
    return true;
  });
  return { rows: filtered };
}
