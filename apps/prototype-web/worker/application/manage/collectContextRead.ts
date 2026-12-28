/**
 * M5.8 (Manage v2 phase 5 — spec §5 OP-COLLECT/OP-PAY, UX P-63 «تحصيل أو
 * سداد»): the collect form's context — a READ with a body (the
 * reconcile-diff posture: no write, no idempotency reservation).
 *
 * The form needs two things the ONE read module does not expose as-is:
 *  - the per-name TOTALS of the open lines in ONE direction («بقي {amount}»
 *    — the SUM of a name's remaining lines is a server figure; the client
 *    never adds), with the suggestion ordering (most remaining first, then
 *    the name); and
 *  - the LOCKED line when the form opens on one (P-45/P-21/P-20) — its
 *    resolved name and remaining, ready-formatted.
 *
 * The per-sale lock itself (P-21's «تحصيل» → the sale's open line) is
 * resolved by the client from figures.balanceLines[].saleId — finding a
 * row is not a computation; THIS read stays the sums' single home.
 */
import type postgres from "postgres";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";
import { computeManageFigures } from "./readModel.js";

/** The locked line's display row (null when the form is not locked). */
export interface CollectContextLocked {
  lineId: string;
  name: string | null;
  remainingFils: number;
  remainingText: string;
}

/** The collect-context response — every money value as ready text. */
export interface CollectContextResponse {
  /** The names with open lines in the direction, most remaining first.
   *  M5.9 (P-71): linesCount — عدد خطوط الاسم المفتوحة (سؤال «لن يُحصَّل»
   *  يظهر فقط على خط واحد §5 OP-COLLECT). */
  names: Array<{
    name: string;
    remainingFils: number;
    remainingText: string;
    linesCount: number;
  }>;
  /** The locked line (P-63 opened on a specific line), if any. */
  locked: CollectContextLocked | null;
  /** ت2 (أمر المالك 28/12/2026 — live-trial-round1): السطور المفتوحة بلا
   *  اسم في الاتجاه نفسه — سطر لكل دين منفصل بلا جمع ولا مطابقة نص
   *  («بدون اسم» لا يُطابق في SQL): وصفها عنوان طلبها أو تاريخها إن لم
   *  يكن لها طلب، والمتحقق عليها يقفل النموذج على lineId. */
  unnamedLines: Array<{
    lineId: string;
    description: string;
    remainingFils: number;
    remainingText: string;
  }>;
  /** M5.9 (P-71 «بقي {amount}»): المتبقي بعد التحصيل المرشَّح على الخط
   *  المقفول — طرح خادمي؛ null بلا خط أو عند ≤ 0. */
  remainingAfterFils: number | null;
  remainingAfterText: string | null;
}

/** Read the collect form's context: the direction's per-name totals and
 *  the locked line. */
export async function readCollectContext(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  body: Record<string, unknown>,
): Promise<CollectContextResponse> {
  const direction = body.direction;
  if (direction !== "to_me" && direction !== "by_me") throw new OperationRejected("E-AMOUNT");

  const figures = await computeManageFigures(sql, projectId, today, "month");
  /* #39 (المرحلة 2-ج): وضع التعديل — استثناء الحركة الأصلية من متبقي
   * سطرها: يعاد إلى المتبقي ما أنقصته هذه العملية من السطر (التحصيل
   * والشطب معاً — كل ترحيلات AR السالبة الفعّالة لها)، ويبقى السطر
   * مقروءاً (مقفولاً) في الرد حتى لو كان متبقيه الحالي صفراً. */
  let excludeOperationId: string | null = null;
  let excludedLineId: string | null = null;
  let excludedFils = 0;
  if (typeof body.excludeOperationId === "string" && body.excludeOperationId.length > 0) {
    excludeOperationId = body.excludeOperationId;
    const op = (await sql`
      SELECT balance_line_id FROM operation
      WHERE project_id = ${projectId} AND id = ${excludeOperationId} LIMIT 1`) as Array<{
      balance_line_id: string | null;
    }>;
    excludedLineId = op[0]?.balance_line_id ?? null;
    if (excludedLineId !== null) {
      const taken = (await sql`
        SELECT COALESCE(SUM(-p.delta_minor), 0) AS fils
        FROM ledger_entry e
        JOIN ledger_posting p ON p.entry_id = e.id
        WHERE e.project_id = ${projectId} AND e.operation_id = ${excludeOperationId}
          AND e.entry_type <> 'Q20' AND p.account = 'AR' AND p.ref_id = ${excludedLineId}
          AND p.delta_minor < 0
          AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)`) as Array<{
        fils: string | number;
      }>;
      excludedFils = Number(taken[0]?.fils ?? 0);
    }
  }
  const totals = new Map<string, number>();
  /* M6.1 (تصحيح جذر موثق لفجوة M5.9): linesCount كان معرّفًا في العقد ولا
   * يُحسب — سؤال P-71 «لن يُحصّل» لا يظهر أبدًا لأن الشرط دائمًا undefined؛
   * العدّ هنا (خطوط الاسم المفتوحة في الاتجاه) هو التعريف نفسه §5 OP-COLLECT. */
  const lineCounts = new Map<string, number>();
  /* ت2: السطور المفتوحة بلا اسم — كل دين سطر منفصل (لا جمع بين أشخاص
   * بلا اسم في رقم واحد)؛ الوصف عنوان الطلب أو تاريخه بلا طلب. */
  const unnamed: Array<{ lineId: string; description: string; remainingFils: number }> = [];
  for (const line of figures.balanceLines) {
    if (line.direction !== direction || line.outstandingFils <= 0) continue;
    if (line.counterpartyName === null || line.counterpartyName.trim().length === 0) {
      const saleTitle =
        line.saleId === null
          ? null
          : (figures.salesList.find(sale => sale.id === line.saleId)?.titleText ?? null);
      unnamed.push({
        lineId: line.id,
        description: saleTitle ?? line.originOn,
        remainingFils: line.outstandingFils,
      });
      continue;
    }
    totals.set(line.counterpartyName, (totals.get(line.counterpartyName) ?? 0) + line.outstandingFils);
    lineCounts.set(line.counterpartyName, (lineCounts.get(line.counterpartyName) ?? 0) + 1);
  }
  const names = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([name, fils]) => ({
      name,
      remainingFils: fils,
      remainingText: `${jodTextFromFils(fils)} د`,
      linesCount: lineCounts.get(name) ?? 0,
    }));

  let locked: CollectContextLocked | null = null;
  /* #39 (المرحلة 2-ج): سطر الحركة المستثناة أولاً — بمتبقيه بعد الاستثناء
   * (يُعاد إليه ما أنقصته العملية؛ ويبقى مقروءاً حتى لو كان متبقيه
   * الحالي صفراً). */
  const lockedLineId =
    excludedLineId ?? (typeof body.lineId === "string" && body.lineId.length > 0 ? body.lineId : null);
  if (lockedLineId !== null) {
    const line = figures.balanceLines.find(l => l.id === lockedLineId);
    if (line !== undefined) {
      const remaining = line.outstandingFils + (excludedLineId === lockedLineId ? excludedFils : 0);
      locked = {
        lineId: line.id,
        name: line.counterpartyName,
        remainingFils: remaining,
        remainingText: `${jodTextFromFils(Math.max(remaining, 0))} د`,
      };
    }
  }
  /* P-71: المتبقي بعد التحصيل المرشَّح على الخط المقفول (إن أُرسل). */
  let remainingAfterFils: number | null = null;
  if (
    locked !== null &&
    typeof body.collectFils === "number" &&
    Number.isSafeInteger(body.collectFils) &&
    body.collectFils > 0
  ) {
    const left = locked.remainingFils - body.collectFils;
    remainingAfterFils = left > 0 ? left : null;
  } else if (locked !== null && body.collectFils === undefined) {
    remainingAfterFils = locked.remainingFils > 0 ? locked.remainingFils : null;
  }
  const unnamedLines = [...unnamed]
    .sort((a, b) => b.remainingFils - a.remainingFils || a.lineId.localeCompare(b.lineId))
    .map(row => ({
      lineId: row.lineId,
      description: row.description,
      remainingFils: row.remainingFils,
      remainingText: `${jodTextFromFils(row.remainingFils)} د`,
    }));
  return {
    names,
    locked,
    unnamedLines,
    remainingAfterFils,
    remainingAfterText: remainingAfterFils === null ? null : `${jodTextFromFils(remainingAfterFils)} د`,
  };
}
