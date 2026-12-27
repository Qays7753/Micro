/**
 * M5.4 (Manage v2 phase 5 — UX P-30 §10 «قسم الحركات»): آخر 5 حركات —
 * صفوف C-10 كما يحتاجها P-30 (السجل الكامل بفلاتره P-41 مهمة M5.6).
 *
 * ق4 (أمر المرحلة 3 المالية 27/12/2026): آخر الحركات صار يجمع بدالة
 * R-28 نفسها التي يجمع بها السجل الكامل (activityGrouping) — البيع
 * المسلَّم بم تحصيله في اليوم نفسه صف واحد بمبلغ البيع لا مبلغين،
 * وamountFils رقماً وdirection اتجاهه (ر1) في كل صف وكل جزء.
 *
 * الأرقام منسّقة هنا بثلاث منازل (R-1a/R-20) — العميل يعرض كما ورد؛ لا
 * معادلة ولا تحويل في الواجهة. حالة الطلب §6 من موديول القراءة الواحد
 * نفسه (لا تنفيذ ثانٍ — جدول الطلب لا يحملها أصلًا)؛ الأسماء: الطرف
 * المخزن على العملية، وإلا اسم عميل الطلب المرتبط، وإلا الملاحظة.
 */
import type postgres from "postgres";
import { computeManageFigures } from "./readModel.js";
import {
  buildActivityLogList,
  fetchActivityOperations,
  fetchWentNegativeMarks,
  type ActivityDirection,
  type ActivityLogRow,
} from "./activityGrouping.js";

/* إعادة تصدير النوع المشترك — مستوردو activityRows كما كانوا. */
export type { ActivityCompoundRow, ActivityLogRow } from "./activityGrouping.js";

/** صف الحركة (C-10) كما يعرضه P-30. */
export interface ActivityRow {
  operationId: string;
  kind: string;
  effectiveOn: string;
  /** الاسم أو الوصف: الطرف المخزن، وإلا عميل الطلب، وإلا الملاحظة. */
  name: string | null;
  /** §3.7 amount_minor منسّقًا — null بلا مبلغ عرض. */
  amountText: string | null;
  /** ر1 (27/12/2026): المبلغ رقماً بالفلس — عدد صحيح يساوي amountText. */
  amountFils: number | null;
  /** ر1: اتجاه الحركة — داخل/خارج/تحويل/خسارة أو فارغ (بلا أثر صندوق). */
  direction: ActivityDirection;
  /** ر2 (27/12/2026): صحّيح — هذه الحركة أنزلت صندوقها تحت الصفر. */
  wentNegative: boolean;
  /** «منها توصيل {amount}» N-16 — لمصروف فيه توصيل فقط. */
  deliveryCostText: string | null;
  boxKind: string | null;
  /** صحيح: نسخة استبدال (تعديل — OP-CORRECT). */
  corrected: boolean;
  /** صحيح: العملية ملغاة (معكوسة). */
  cancelled: boolean;
  /** معرف الطلب المرتبط (كبسة صف البيع ← P-21) — غيرها null. */
  saleId: string | null;
  /** حالة الطلب §6 لصفوف البيع (C-10: صف البيع يعرضها) — غيرها null. */
  saleStatus: string | null;
  /** تسمية جدول ج-١ الشرطية: اتجاه السابق/مصدر الإيداع/نوع السحب/
   *  تصنيف المصروف — من payload العملية (لا تخمين في العميل). */
  variant: string | null;
  category: string | null;
}

/** آخر حركات المشروع (الأحدث أولًا) — P-30 §10: حد 5 ثابت بعد التجميع
 * (ق4: دالة R-28 المشتركة — البيع الواحد صف واحد في «آخر الحركات» كما
 * في السجل). */
export async function readRecentActivity(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  limit = 5,
): Promise<ActivityLogRow[]> {
  /* حالة الطلب §6 والسعر النهائي من موديول القراءة الواحد (مصدرهما الوحيد). */
  const figures = await computeManageFigures(sql, projectId, today, "month");
  const saleStatus = new Map(figures.salesList.map(sale => [sale.id, sale.status]));
  const salePrice = new Map(figures.salesList.map(sale => [sale.id, sale.finalPriceFils]));

  const [rows, marked] = await Promise.all([
    fetchActivityOperations(sql, projectId),
    fetchWentNegativeMarks(sql, projectId),
  ]);
  const list = buildActivityLogList(rows, { saleStatus, salePrice, marked });
  return list.slice(0, limit);
}
