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
 *
 * ش1 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): المطابقة بقاعدة واحدة
 * بعد normalizeArabicText للطرفين (كل كلمة يجب أن توجد بأي ترتيب؛ النص
 * الفارغ يعيد كل الصفوف)، وتشمل الاسم والملاحظة وأسماء بنود الطلب ورقم
 * الطلب — بحسب ما يصل القراءة نفسها: رقم الطلب من موديول القراءة الواحد
 * (salesList)، وأسماء البنود بقراءة واحدة مجمّعة عند وجود نص بحث فقط، بلا
 * طلب منفصل لكل صف. الصف المجمّع يطابق إن طابق أي جزء منه.
 */
import type postgres from "postgres";
import { periodRangeOf, rangeOf } from "../../../../../src/domain/manage/figures/index.js";
import { matchesSearchText } from "../../domain/marketText.js";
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

/** ش1: أوصاف بنود كل طلب — قراءة واحدة مجمّعة لكل المشروع (لا طلب لكل صف). */
async function fetchSaleLineDescriptions(
  sql: postgres.Sql,
  projectId: string,
): Promise<Map<string, string[]>> {
  const lines = (await sql`
    SELECT sale_id, description FROM sale_line
    WHERE project_id = ${projectId}
    ORDER BY sale_id, position`) as Array<{ sale_id: string; description: string }>;
  const bySale = new Map<string, string[]>();
  for (const line of lines) {
    const key = String(line.sale_id);
    const descriptions = bySale.get(key) ?? [];
    descriptions.push(String(line.description));
    bySale.set(key, descriptions);
  }
  return bySale;
}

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

/** الفلاتر: البحث (الاسم والملاحظة وأسماء البنود ورقم الطلب — ش1) + النوع + الفترة (C-06). */
export interface ActivityLogFilters {
  search?: string;
  type?: ActivityTypeFilter;
  period?: "week" | "month" | "year" | "since_start";
  /** أ1 (أمر «اسأل مايكرو» 31/12/2026): فترة بتاريخين — تُقيّد السجل بمن
   * وإلى شاملة الطرفين، وتغلب `period` إن أُرسلت. */
  from?: string;
  to?: string;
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

  /* ش1: أسماء البنود تُقرأ فقط عند وجود نص بحث فعلي (قراءة واحدة مجمّعة). */
  const hasSearch = (filters.search ?? "").trim().length > 0;
  const [rows, marked, saleLines] = await Promise.all([
    fetchActivityOperations(sql, projectId),
    fetchWentNegativeMarks(sql, projectId),
    hasSearch ? fetchSaleLineDescriptions(sql, projectId) : Promise.resolve(new Map<string, string[]>()),
  ]);
  const list = buildActivityLogList(rows, { saleStatus, salePrice, marked });

  /* ش1: نصوص البحث لكل صف — الاسم، وملاحظة كل جزء منه، ورقم طلبه وأسماء
   * بنوده إن كان لطلبه (المجمّع: أجزاؤه كلها — يطابق إن طابق أي جزء). */
  const notesByOperation = new Map(rows.map(operation => [String(operation.id), operation.note]));
  const orderNoBySale = new Map(figures.salesList.map(sale => [sale.id, sale.orderNo] as const));
  function searchTextsOf(row: ActivityLogRow): Array<string | null | undefined> {
    const operationIds = row.compound ? row.members.map(member => member.operationId) : [row.operationId];
    const texts: Array<string | null | undefined> = [row.name];
    for (const operationId of operationIds) texts.push(notesByOperation.get(operationId));
    if (row.saleId !== null) {
      const orderNo = orderNoBySale.get(row.saleId);
      texts.push(orderNo === undefined || orderNo === null ? null : String(orderNo));
      texts.push(...(saleLines.get(row.saleId) ?? []));
    }
    return texts;
  }
  function matchesSearch(row: ActivityLogRow): boolean {
    return matchesSearchText(filters.search ?? "", searchTextsOf(row));
  }
  /* أ1: التاريخان أولاً وإلا فترة القائمة الأربع؛ تاريخان غير صالحين (29
   * شباط في سنة غير كبيسة، أو «من» بعد «إلى») يُغلقان السجل (لا صفوف) لا
   * يعرضانه كاملاً. null = بلا قيد فترة. */
  const twoDates =
    filters.from !== undefined && filters.to !== undefined ? rangeOf(filters.from, filters.to) : null;
  const invalidTwoDates = filters.from !== undefined && filters.to !== undefined && twoDates === null;
  const range = twoDates ?? (filters.period === undefined ? null : periodRangeOf(filters.period, today));

  /* الفلاتر (المجمّع يطابق فلتر أي جزء من أجزائه — R-28). */
  const filtered = list.filter(row => {
    if (invalidTwoDates) return false;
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
