/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): نموذج «الوحدات» — كل مقياس
 * يُحلّل إلى وحدات، كل واحدة مساهمة بإشارها في الرقم (فلس)، فمجموع الوحدات
 * يساوي الرقم بالإشارة بالبناء، والعمليات المسرودة هي الوحدات ذات معرف
 * عملية مجمّعة بالعملية، والتقسيم تجميع للوحدات بمفتاح.
 *
 * الأسماء تُجمَّع بعد normalizeArabicText (توحيد المسافات والهمزات — الدالة
 * الموجودة في المستودع)؛ اسمان مختلفان مفتاحان مختلفان فلا يُدمجان،
 * ويُعرض آخر شكل مكتوب (أحدث وقت تسجيل). نقي: لا قاعدة ولا ساعة.
 */
import type {
  AskBox,
  AskFilter,
  AskGap,
  AskOperationRef,
  AskRow,
  AskUnit,
  AskValue,
} from "../../../../../../src/domain/ask/index.js";
import { localDateDayNumber } from "../../../../../../src/domain/shared/index.js";
import { normalizeArabicText } from "../../../domain/marketText.js";
import type { AskData, AskOperationRow } from "./askData.js";
import type { LineRow, SaleRow } from "../../manage/readModel.js";

export type SumBy = "fils" | "count" | "milli";

export interface Unit {
  /** المساهمة في الرقم بالإشارة (في صافي الربح: البيع موجب والمصروف سالب). */
  fils: number;
  /** للمقاييس العددية: 1 لكل وحدة معدودة. */
  count: number;
  /** الكمية بالألف (وحدات المنتج). */
  milli: number;
  on: string | null;
  person: string | null;
  box: AskBox | null;
  category: string | null;
  productId: string | null;
  scheduleId: string | null;
  lineId: string | null;
  saleId: string | null;
  operationId: string | null;
  title: string | null;
  /** وقت تسجيل العملية (ملّي ثانية منذ الحقبة) — «آخر شكل مكتوب». */
  writtenAt: number;
}

export function unit(partial: Partial<Unit> = {}): Unit {
  return {
    fils: 0,
    count: 1,
    milli: 0,
    on: null,
    person: null,
    box: null,
    category: null,
    productId: null,
    scheduleId: null,
    lineId: null,
    saleId: null,
    operationId: null,
    title: null,
    writtenAt: 0,
    ...partial,
  };
}

/** نتيجة مقياس قبل التقسيم والترتيب والحد: المبلغ والوحدات وما ينقص. */
export interface Outcome {
  unit: AskUnit;
  /** null = غير معروف (لصندوق مجهول الافتتاح أو نسبة بلا مقام). */
  amount: number | null;
  units: Unit[];
  itemsCount: number;
  status?: "no_data" | "unknown" | "not_found" | "needs_input";
  gaps: AskGap[];
  missing?: string[];
}

/** مفتاح الاسم بعد توحيد المسافات والهمزات — اسمان مختلفان مفتاحان مختلفان. */
export function nameKey(name: string | null | undefined): string | null {
  if (name === undefined || name === null) return null;
  const key = normalizeArabicText(name);
  return key.length === 0 ? null : key;
}

export function lineOf(d: AskData, lineId: string | null): LineRow | undefined {
  if (lineId === null) return undefined;
  return d.s.lines.find(l => l.id === lineId);
}

export function saleOfId(d: AskData, saleId: string | null): SaleRow | undefined {
  if (saleId === null) return undefined;
  return d.s.sales.find(s => s.id === saleId);
}

export function opOf(d: AskData, operationId: string | null): AskOperationRow | undefined {
  if (operationId === null) return undefined;
  return d.opById.get(operationId);
}

/** اسم الشخص لعملية: عميل الطلب، ثم اسم الطرف في العملية، ثم اسم سطر
 * الرصيد (أو طلبه) — كما في سجل الحركات؛ الملاحظة ليست اسماً. */
export function personOfOperation(d: AskData, op: AskOperationRow | undefined): string | null {
  if (op === undefined) return null;
  const sale = saleOfId(d, op.sale_id);
  if (sale !== undefined && sale.customer_name !== null && sale.customer_name.length > 0) {
    return sale.customer_name;
  }
  if (op.counterparty_name !== null && op.counterparty_name.length > 0) return op.counterparty_name;
  const line = lineOf(d, op.balance_line_id);
  if (line !== undefined && line.resolved_name !== null && line.resolved_name.length > 0) {
    return line.resolved_name;
  }
  return null;
}

/** عنوان العملية في السرد: ملاحظتها، وإلا اسم صاحبها، وإلا null. */
export function titleOfOperation(d: AskData, op: AskOperationRow | undefined): string | null {
  if (op === undefined) return null;
  if (op.note !== null && op.note.length > 0) return op.note;
  return personOfOperation(d, op);
}

/** وقت التسجيل كرقم للترتيب (0 قبل أي عملية). */
export function writtenAtOf(op: AskOperationRow | undefined): number {
  return op === undefined ? 0 : Number(op.created_ms);
}

/** مجموع الوحدات بالوحدة المطلوبة. */
export function sumUnits(units: readonly Unit[], by: SumBy): number {
  let total = 0;
  for (const u of units) total += by === "fils" ? u.fils : by === "count" ? u.count : u.milli;
  return total;
}

/** تصفية الوحدات بالاسم: على مفتاح الاسم الموحّد. */
export function personMatches(filter: AskFilter, person: string | null): boolean {
  return filter.personName === undefined || nameKey(person) === nameKey(filter.personName);
}

export interface Group {
  key: string;
  label: string | null;
  box: AskBox | null;
  units: Unit[];
  /** أحدث تاريخ فعالية في المجموعة. */
  on: string | null;
  writtenAt: number;
}

/** تجميع الوحدات بمفتاح: الوحدة بلا مفتاح (اسم مجهول) تُعدّ ولا تُعرض. */
export function groupUnits(
  units: readonly Unit[],
  keyOf: (u: Unit, index: number) => string | null,
  labelOf: (u: Unit, index: number) => string | null,
): { groups: Group[]; unkeyed: number } {
  const byKey = new Map<string, Group>();
  let unkeyed = 0;
  for (const [index, u] of units.entries()) {
    const key = keyOf(u, index);
    if (key === null) {
      unkeyed += 1;
      continue;
    }
    const g = byKey.get(key);
    if (g === undefined) {
      byKey.set(key, {
        key,
        label: labelOf(u, index),
        box: u.box,
        units: [u],
        on: u.on,
        writtenAt: u.writtenAt,
      });
      continue;
    }
    g.units.push(u);
    /* آخر شكل مكتوب: أحدث وقت تسجيل، وعند التعادل آخر وحدة في ترتيب القراءة. */
    const label = labelOf(u, index);
    if (label !== null && (g.label === null || u.writtenAt >= g.writtenAt)) {
      g.label = label;
      g.writtenAt = u.writtenAt;
    }
    if (u.on !== null && (g.on === null || u.on > g.on)) g.on = u.on;
  }
  return { groups: [...byKey.values()], unkeyed };
}

/** سرد العمليات: الوحدات ذات معرف عملية مجمّعة بالعملية (مجموعها بالإشارة
 * يساوي مساهمتها)، الأحدث أولاً حتى 50 مع العدد الكامل. */
export function operationsOf(
  units: readonly Unit[],
  d: AskData,
): {
  operations: AskOperationRef[];
  operationsTotal: number;
} {
  const byOp = new Map<string, { fils: number; on: string; opId: string; first: number }>();
  for (const u of units) {
    if (u.operationId === null) continue;
    const g = byOp.get(u.operationId);
    if (g === undefined)
      byOp.set(u.operationId, { fils: u.fils, on: u.on ?? "", opId: u.operationId, first: u.writtenAt });
    else {
      g.fils += u.fils;
      if (u.on !== null && u.on > g.on) g.on = u.on;
      if (u.writtenAt < g.first) g.first = u.writtenAt;
    }
  }
  const operations: AskOperationRef[] = [...byOp.values()]
    .sort((a, b) => b.on.localeCompare(a.on) || b.first - a.first || a.opId.localeCompare(b.opId))
    .map(g => {
      const op = opOf(d, g.opId);
      return {
        operationId: g.opId,
        kind: op?.kind ?? "",
        effectiveOn: g.on,
        title: titleOfOperation(d, op),
        personName: personOfOperation(d, op),
        signedFils: g.fils,
      };
    });
  return { operations: operations.slice(0, 50), operationsTotal: operations.length };
}

/** صف من مجموعة أو وحدة: قيمته بالوحدة المطلوبة وتاريخه وما يفتحه. */
export function rowOf(
  key: string,
  label: string | null,
  amount: number,
  by: SumBy,
  extra: { on?: string | null; count?: number; box?: AskBox | null; open?: AskRow["open"] },
): AskRow {
  return {
    key,
    label,
    value: { unit: by, amount },
    ...(extra.on === undefined || extra.on === null ? {} : { on: extra.on }),
    ...(extra.count === undefined ? {} : { count: extra.count }),
    ...(extra.box === undefined || extra.box === null ? {} : { box: extra.box }),
    ...(extra.open === undefined ? {} : { open: extra.open }),
  };
}

export function groupRow(g: Group, by: SumBy, open?: AskRow["open"]): AskRow {
  return rowOf(g.key, g.label, sumUnits(g.units, by), by, {
    on: g.on,
    count: g.units.length,
    box: g.box,
    open,
  });
}

export function valueOf(u: AskUnit, amount: number | null): AskValue | null {
  return amount === null ? null : { unit: u, amount };
}

/** رقم الأسبوع (يبدأ الأحد) لفاصل التاريخ في مفتاح المجموعات الزمنية —
 * من نواة التاريخ (1970-01-01 خميس). */
export function weekIndexOf(date: string): number {
  const day = localDateDayNumber(date);
  return Math.floor(((day ?? 0) + 4) / 7);
}
