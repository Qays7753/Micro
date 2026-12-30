/**
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت3): المشترك بين فعلَي العكس —
 * «تراجع» جواب المراجعة (reviewAnswerUndo.ts) و«تراجع» حفظ البيع
 * (saleSaveUndo.ts). نص الأمر: «استخرج المشترك مع reviewAnswerUndo.ts إلى
 * دالة واحدة، ولا تنسخه» — فالفحصان الواحدان هنا:
 *
 *  ١. operationIdsOfStoredResponse: معرّفات العمليات التي خزّنها طلب واحد في
 *     حجز idempotency نفسه (عملية مفردة، أو رفيق تسليم، أو فعل مركّب) — من
 *     جسم الرد المخزون، لا مصدر آخر للهوية.
 *  ٢. laterToucherExists + activeRefsOfOperations: فحص التماس — لا عملية
 *     فعّالة أخرى أحدث من العمليات المعكوسة لمست بيعها أو دينها أو دفعتها
 *     (البيع والسطر وترحيلات AR/AP/REV/PRE لأثرها).
 *
 * لا مال ولا قرار هنا: هاتان الدالتان تقرآن فقط، والقرار (رفض أو عكس)
 * لكل فعل في ملفه.
 */
import type postgres from "postgres";

/** معرّفات العمليات التي خزّنها طلب واحد — من جسم الرد المخزون في حجز
 *  idempotency نفسه (عملية مفردة، أو رفيق تسليم، أو فعل مركّب). */
export function operationIdsOfStoredResponse(body: unknown): string[] {
  if (typeof body !== "string" || body.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  if (parsed === null || typeof parsed !== "object") return [];
  const record = parsed as {
    operationId?: unknown;
    operations?: unknown;
    data?: { companion?: { operationId?: unknown } };
  };
  const ids: string[] = [];
  if (typeof record.operationId === "string") ids.push(record.operationId);
  const companion = record.data?.companion?.operationId;
  if (typeof companion === "string") ids.push(companion);
  if (Array.isArray(record.operations)) {
    for (const op of record.operations) {
      const id = (op as { operationId?: unknown }).operationId;
      if (typeof id === "string") ids.push(id);
    }
  }
  return ids;
}

/** ترحيلات AR/AP/REV/PRE الفعّالة (غير المعكوسة) التي كتبتها العمليات —
 *  مرجع فحص التماس بالأثر (لا بالصف وحده). */
export async function activeRefsOfOperations(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  projectId: string,
  operationIds: string[],
): Promise<string[]> {
  const refsRows = (await tx`
    SELECT DISTINCT p.ref_id AS ref
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    WHERE e.project_id = ${projectId} AND e.operation_id IN ${tx(operationIds)}
      AND p.account IN ('AR', 'AP', 'REV', 'PRE') AND p.ref_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
    ref: string;
  }>;
  return [...new Set(refsRows.map(row => String(row.ref)))];
}

/** فحص التماس (شرط الأمر): لا عملية فعّالة أخرى أحدث من العمليات المعكوسة
 *  لمست بيعها أو دينها أو دفعتها — البيع والسطر وترحيلات AR/AP/REV/PRE. */
export async function laterToucherExists(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  input: {
    projectId: string;
    operationIds: string[];
    maxCreatedAtMs: number;
    saleIds: string[];
    lineIds: string[];
    refs: string[];
  },
): Promise<boolean> {
  const { projectId, operationIds, maxCreatedAtMs, saleIds, lineIds, refs } = input;
  const after = new Date(maxCreatedAtMs);
  if (saleIds.length > 0) {
    const bySale = await tx`
      SELECT o.id FROM operation o
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND o.sale_id IN ${tx(saleIds)}
      LIMIT 1`;
    if (bySale.length > 0) return true;
  }
  if (lineIds.length > 0) {
    const byLine = await tx`
      SELECT o.id FROM operation o
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND o.balance_line_id IN ${tx(lineIds)}
      LIMIT 1`;
    if (byLine.length > 0) return true;
  }
  if (refs.length > 0) {
    const byRef = await tx`
      SELECT o.id FROM operation o
      JOIN ledger_entry e ON e.operation_id = o.id
      JOIN ledger_posting p ON p.entry_id = e.id
      WHERE o.project_id = ${projectId} AND o.status = 'active'
        AND o.id NOT IN ${tx(operationIds)} AND o.created_at > ${after}
        AND p.ref_id IN ${tx(refs)}
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)
      LIMIT 1`;
    if (byRef.length > 0) return true;
  }
  return false;
}
