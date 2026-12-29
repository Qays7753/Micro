/**
 * س1/س2/س5 (أمر المالك 29/12/2026 — customer-debt-name، قرار المالك
 * 28/12/2026): الحارس المشترك لدين الزبون والاسم.
 *
 * القاعدة: إن انتهت العملية وزاد بسببها دين مفتوح على بيع **مسلَّم بلا
 * اسم**، تُرفض بـ E-NAME-REQUIRED-FOR-DEBT (مع field: customerName) ما لم
 * يصل الاسم معها. الفحص بعد اكتمال كل أجزاء العملية ومنها العملية
 * المرافقة (التحصيل الفوري)، لا في وسطها: التسليم مع قبض كامل، أو مع
 * «لن يُحصَّل» للباقي، يمر بلا اسم — ما لم يبقَ دين.
 *
 * لماذا لقطة على مستوى المشروع كله لا «الأسطر التي لمستها العملية»
 * فقط: قفل صف المشروع (M-28) يُصفّ كل عمليات المشروع على معاملة واحدة
 * في كل لحظة، فلا كاتب سوى هذه العملية داخل معاملتها — أي زيادة في
 * متبقي أي طلب هي من فعلها حصراً. اللقطة تساوي فحص الأسطر الملموسة
 * تماماً وتغطي كل مسار (تسليم/تصحيح سعر/تصحيح/إلغاء، وعلى أي سطر هدف)
 * بلا عدّها يدوياً.
 *
 * الدين القديم بلا اسم (قبل القرار) باقٍ ومقبول: الحارس يمنع «الزيادة»
 * الجديدة فقط — التحصيل والشطب والمرتجع على الدين القديم بلا اسم تعمل
 * كما كانت (لا زيادة فيها). والمبلغ المستحق للزبون (رد عربون، سطر
 * customer_refund) خارج الأمر كله.
 *
 * الحارس كود مشترك بين المجال والعامل: كل الدوال هنا تُستدعى داخل
 * معاملة العملية نفسها (TxQuery — M1.6: لا تبعية postgres هنا)؛ رفضُه
 * يرجع كل شيء بما فيه حجز request_id، فالطلب نفسه مع الاسم ينجح بعده.
 */
import { reject, type TxQuery } from "./support.js";

/** رمز الرفض الموحّد (§11 — نص الكتالوج موجود أصلاً). */
export const DEBT_NAME_CODE = "E-NAME-REQUIRED-FOR-DEBT";

/** الاسم الاختياري مع العملية: undefined/null يعني «لم يُرسل»؛ النص
 * يُقصّ ويجب أن يكون غير فارغ (E-NAME-REQUIRED — الشاشة تتحقق قبله،
 * والخادم يرفض المرسل الفارغ صادقاً). لا يغيّر requireName المشتركة. */
export function optionalOperationCustomerName(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") reject("E-NAME-REQUIRED");
  const trimmed = value.trim();
  if (trimmed.length === 0) reject("E-NAME-REQUIRED");
  return trimmed;
}

/** يُحفظ على البيع في المعاملة نفسها — ولا يستبدل اسماً موجوداً: الشرط
 * customer_name IS NULL يبقي الاسم الأول. الدين والسجل يلتقطانه كما
 * تلتقطه إضافة الاسم اليوم: سطور البقية تقرأه من البيع (§3.6) وسجل
 * الحركات يفضّل اسم الطلب (operationDetails). */
export async function saveCustomerNameOnSale(
  tx: TxQuery,
  projectId: string,
  saleId: string,
  customerName: string,
): Promise<void> {
  await tx`
    UPDATE sale SET customer_name = ${customerName}, updated_at = now()
    WHERE id = ${saleId} AND project_id = ${projectId} AND customer_name IS NULL`;
}

/** متبقي الدين المفتوح لطلب واحد: مجموع ترحيلات AR على أسطر بقية
 * الطلب (سالب الصفر يعني لا دين مفتوح). */
export async function saleOpenRemainderFils(
  tx: TxQuery,
  projectId: string,
  saleId: string,
): Promise<number> {
  const rows = (await tx`
    SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS remainder
    FROM ledger_posting p
    JOIN balance_line l ON l.id = p.ref_id AND l.project_id = p.project_id
    WHERE p.project_id = ${projectId} AND p.account = 'AR'
      AND l.kind = 'sale_remainder' AND l.sale_id = ${saleId}`) as Array<{
    remainder: string | number;
  }>;
  return rows.length === 0 ? 0 : Number(rows[0]!.remainder);
}

/** لقطة متبقي كل طلب عليه سطر بقية (مشروعياً) — تُلتقط في المعاملة قبل
 * أي كتابة (loadState) وتُقارن بعد كل الكتابات. */
export async function captureRemainderBefore(
  tx: TxQuery,
  projectId: string,
): Promise<Map<string, number>> {
  const rows = (await tx`
    SELECT l.sale_id, COALESCE(SUM(p.delta_minor), 0)::bigint AS remainder
    FROM ledger_posting p
    JOIN balance_line l ON l.id = p.ref_id AND l.project_id = p.project_id
    WHERE p.project_id = ${projectId} AND p.account = 'AR'
      AND l.kind = 'sale_remainder' AND l.sale_id IS NOT NULL
    GROUP BY l.sale_id`) as Array<{ sale_id: string; remainder: string | number }>;
  const before = new Map<string, number>();
  for (const row of rows) {
    before.set(String(row.sale_id), Number(row.remainder));
  }
  return before;
}

/** الفحص الواحد المشترك بعد كل الكتابات: لكل طلب عليه سطر بقية الآن،
 * إن كان المتبقي أكبر مما كان قبل العملية (الافتراض 0 — طلب لم يكن له
 * سطر)، والبيع مسلَّم (Q5 فعّال) وبلا اسم (customer_name IS NULL) →
 * رفض. لا يُحفظ شيء: رفضُه يرجع المعاملة كلها. */
export async function assertNoNamelessDebtIncrease(
  tx: TxQuery,
  projectId: string,
  before: Map<string, number>,
): Promise<void> {
  const rows = (await tx`
    SELECT s.id AS sale_id, s.customer_name,
      EXISTS (
        SELECT 1 FROM ledger_entry e
        JOIN operation o ON o.id = e.operation_id
        WHERE o.project_id = ${projectId} AND o.sale_id = s.id AND e.entry_type = 'Q5'
          AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
      ) AS delivered,
      COALESCE((
        SELECT SUM(p.delta_minor) FROM ledger_posting p
        JOIN balance_line l ON l.id = p.ref_id AND l.project_id = p.project_id
        WHERE p.project_id = ${projectId} AND p.account = 'AR'
          AND l.kind = 'sale_remainder' AND l.sale_id = s.id
      ), 0)::bigint AS remainder
    FROM sale s
    WHERE s.project_id = ${projectId}
      AND EXISTS (
        SELECT 1 FROM balance_line l
        WHERE l.project_id = ${projectId} AND l.sale_id = s.id AND l.kind = 'sale_remainder'
      )`) as Array<{
    sale_id: string;
    customer_name: string | null;
    delivered: boolean;
    remainder: string | number;
  }>;
  for (const row of rows) {
    const beforeFils = before.get(String(row.sale_id)) ?? 0;
    const remainder = Number(row.remainder);
    if (remainder > beforeFils && row.delivered && row.customer_name === null) {
      reject(DEBT_NAME_CODE, { field: "customerName" });
    }
  }
}
