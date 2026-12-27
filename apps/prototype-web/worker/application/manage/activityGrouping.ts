/**
 * ق4/ر1 (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): تجميع R-28 المشترك
 * واتجاه الحركة — المصدر الوحيد للسجل الكامل (activityLog) وآخر الحركات
 * (activityRows/recent-activity) معاً.
 *
 * لماذا هذا الملف: التجميع (R-28) كان في activityLog وحده وrecent-activity
 * يعرض كل عملية صفاً فيبدو البيع الواحد مبلغين («صفّان 25 + 25 مع تحصيل
 * 5»); أمر المالك: «استعمل دالة التجميع نفسها في الاثنين». والاتجاه
 * (ر1) يُحسب من صافي أثر العملية على الصناديق (BOX) لا من اسم نوعها، ما
 * عدا التحويل والشطب:
 *   - OP-TRANSFER/OP-MERGE-BOXES/OP-SPLIT-BOXES → «تحويل»
 *   - OP-WRITE-OFF → «خسارة»
 *   - غيرها: صافي BOX موجب → «داخل»، سالب → «خارج»، صفر/بلا أثر → فارغ
 *     (بيع بلا تحصيل: لم يدخل الصندوق شيء).
 *
 * كل شيء هنا قراءة عرض خالصة فوق جدول operation — لا تغيير أي قاعدة
 * مالية؛ amountText يبقى كما هو وamountFils عدد صحيح يساويه.
 */
import type postgres from "postgres";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";
import { wentNegativeOperationIds } from "../../../../../src/domain/manage/figures/index.js";
import type { ActivityRow } from "./activityRows.js";

/** اتجاه الحركة (ر1) — قيم العرض العربية جاهزة من الخادم، أو فارغ. */
export type ActivityDirection = "داخل" | "خارج" | "تحويل" | "خسارة" | null;

/** ر2 (27/12/2026): العلامة على الحركة التي أنزلت صندوقها تحت الصفر —
 * تحسبها الدالة النقية wentNegativeOperationIds (figures) من قيود BOX
 * بترتيبها؛ نفس العلامة في السجل وآخر الحركات وتفاصيل العملية. */
export async function fetchWentNegativeMarks(sql: postgres.Sql, projectId: string): Promise<Set<string>> {
  const boxes = (await sql`
    SELECT id, opening_status FROM box WHERE project_id = ${projectId}`) as Array<{
    id: string;
    opening_status: string;
  }>;
  const postings = (await sql`
    SELECT p.ref_id AS box_id, e.operation_id::text AS operation_id, p.delta_minor,
           e.effective_on::text AS effective_on, e.created_at,
           NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id) AS is_active
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    WHERE p.project_id = ${projectId} AND p.account = 'BOX'`) as Array<{
    box_id: string;
    operation_id: string;
    delta_minor: string | number;
    effective_on: string;
    created_at: string | Date;
    is_active: boolean;
  }>;
  return wentNegativeOperationIds(
    boxes.map(box => ({ id: String(box.id), openingStatus: String(box.opening_status) })),
    postings.map(posting => ({
      boxId: String(posting.box_id),
      operationId: String(posting.operation_id),
      deltaFils: Number(posting.delta_minor),
      effectiveOn: String(posting.effective_on),
      createdAt: new Date(posting.created_at).getTime(),
      active: Boolean(posting.is_active),
    })),
  );
}

/** عمود التجميع R-28 — عرض فقط. */
export interface ActivityCompoundRow {
  compound: true;
  /** معرف المجمّع: saleId@day (فريد داخل البيع). */
  groupId: string;
  /** تسمية الصف: op.sale (مجموعتا البيع) أو op.deliver (تسليم مع تحصيل). */
  labelKey: "op.sale" | "op.deliver";
  effectiveOn: string;
  name: string | null;
  /** مبلغ R-28: السعر النهائي (أو null للمجموعة الثانية بلا سعر). */
  amountText: string | null;
  /** ر1: المبلغ رقماً — نفس مصدر amountText (السعر النهائي). */
  amountFils: number | null;
  /** ر1: اتجاه صافي أثر المجموعة على الصناديق — أقصار الأجزاء الفعّالة. */
  direction: ActivityDirection;
  /** ر2: العلامة على المجموعة — صحيح إن كان أي عضو منها معلّماً. */
  wentNegative: boolean;
  saleId: string;
  saleStatus: string | null;
  corrected: boolean;
  cancelled: boolean;
  /** أجزاء المجموعة — كبسة أي منها تفتح تفاصيلها P-42. */
  members: Array<
    Pick<
      ActivityRow,
      | "operationId"
      | "kind"
      | "amountText"
      | "amountFils"
      | "direction"
      | "wentNegative"
      | "corrected"
      | "cancelled"
    >
  >;
}

/** صف السجل: مفرد أو مجمّع (R-28). */
export type ActivityLogRow = (ActivityRow & { compound: false }) | ActivityCompoundRow;

/** العملية الخام كما تقرأها القاعدة — مع صافي أثرها على الصناديق. */
export interface RawOperation {
  id: string;
  kind: string;
  effective_on: string;
  counterparty_name: string | null;
  note: string | null;
  amount_minor: string | number | null;
  delivery_cost_minor: string | number | null;
  category: string | null;
  payload: unknown;
  corrected: boolean;
  status: string;
  sale_id: string | null;
  box_kind: string | null;
  sale_customer_name: string | null;
  /* #14 (المرحلة 2-ج): اسم سطر الرصيد (أو طلبه) لتحصيل/سداد/شطب بلا
   * اسم — قراءة فقط عبر balance_line_id. */
  line_name: string | null;
  /* #53 (المرحلة 2-ج): وقت التسجيل — ترتيب اليوم الواحد داخل السجل. */
  created_at: string | Date;
  /* ق4/ر1: صافي أثر العملية على الصناديق (Σ BOX) — مصدر الاتجاه. */
  box_net_minor: string | number | null;
}

/** قراءة عمليات المشروع كلها بترتيب السجل — الاستعلام الواحد المشترك. */
export async function fetchActivityOperations(sql: postgres.Sql, projectId: string): Promise<RawOperation[]> {
  const rows = (await sql`
    SELECT o.id, o.kind, o.effective_on::text AS effective_on, o.counterparty_name, o.note,
           o.amount_minor, o.delivery_cost_minor, o.category, o.payload,
           o.corrects_operation_id IS NOT NULL AS corrected, o.status, o.sale_id, o.created_at,
           (SELECT k.kind FROM ledger_entry e
            JOIN ledger_posting p ON p.entry_id = e.id
            JOIN box k ON k.id = p.ref_id AND k.project_id = e.project_id
            WHERE e.operation_id = o.id AND p.account = 'BOX' LIMIT 1) AS box_kind,
           (SELECT COALESCE(SUM(p.delta_minor), 0) FROM ledger_entry e
            JOIN ledger_posting p ON p.entry_id = e.id
            WHERE e.operation_id = o.id AND p.account = 'BOX') AS box_net_minor,
           s.customer_name AS sale_customer_name,
           (SELECT COALESCE(l.counterparty_name, ls.customer_name) FROM balance_line l
            LEFT JOIN sale ls ON ls.id = l.sale_id AND ls.project_id = l.project_id
            WHERE l.id = o.balance_line_id AND l.project_id = o.project_id LIMIT 1) AS line_name
    FROM operation o
    LEFT JOIN sale s ON s.id = o.sale_id AND s.project_id = o.project_id
    WHERE o.project_id = ${projectId}
    ORDER BY o.effective_on DESC, o.created_at DESC`) as unknown as RawOperation[];
  return rows;
}

function money(fils: number): string {
  return `${jodTextFromFils(fils)} د`;
}

/** ر1: الاتجاه من صافي الصناديق — ما عدا التحويل والشطب من النوع. */
export function directionOf(kind: string, boxNetFils: number): ActivityDirection {
  if (kind === "OP-WRITE-OFF") return "خسارة";
  if (kind === "OP-TRANSFER" || kind === "OP-MERGE-BOXES" || kind === "OP-SPLIT-BOXES") {
    return "تحويل";
  }
  if (boxNetFils === 0) return null;
  return boxNetFils > 0 ? "داخل" : "خارج";
}

/** بناء قائمة السجل المجمّعة (R-28) من العمليات الخام — الأحدث أولاً.
 * لا فلاتر هنا: الفلاتر مسألة السجل الكامل وحده (activityLog). */
export function buildActivityLogList(
  rows: RawOperation[],
  ctx: {
    saleStatus: Map<string, string>;
    salePrice: Map<string, number | null>;
    marked: Set<string>;
  },
): ActivityLogRow[] {
  function payloadOf(raw: unknown): Record<string, unknown> | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "string") {
      try {
        const parsed: unknown = JSON.parse(raw);
        return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  }
  function variantOf(kind: string, rawPayload: unknown): string | null {
    const payload = payloadOf(rawPayload);
    if (payload === null) return null;
    if (kind === "OP-ADD-PRIOR-BALANCE") {
      const direction = payload.direction;
      return direction === "to_me" || direction === "by_me" ? direction : null;
    }
    if (kind === "OP-OWNER-DEPOSIT") {
      const source = payload.source as { type?: unknown } | undefined;
      return source?.type === "borrowed" ? "borrowed" : "personal";
    }
    if (kind === "OP-OWNER-WITHDRAWAL") {
      const type = payload.type as { type?: unknown } | string | undefined;
      const kindOf = typeof type === "object" && type !== null ? type.type : type;
      return kindOf === "loan_given" ? "loan_given" : "personal";
    }
    return null;
  }
  function nameOf(o: RawOperation): string | null {
    /* #32 (المرحلة 2-ج): اسم الطلب الحالي أولاً للحركات المرتبطة بطلب. */
    if (o.sale_customer_name !== null && o.sale_customer_name.length > 0) {
      return String(o.sale_customer_name);
    }
    if (o.counterparty_name !== null && o.counterparty_name.length > 0) return String(o.counterparty_name);
    /* #14 (المرحلة 2-ج): تحصيل/سداد/شطب بلا اسم — اسم سطر الرصيد. */
    if (o.line_name !== null && o.line_name.length > 0) return String(o.line_name);
    if (o.note !== null && o.note.length > 0) return String(o.note);
    return null;
  }
  const singles = new Map<string, ActivityRow & { compound: false }>();
  for (const o of rows) {
    singles.set(String(o.id), {
      compound: false,
      operationId: String(o.id),
      kind: String(o.kind),
      effectiveOn: String(o.effective_on),
      name: nameOf(o),
      amountText: o.amount_minor === null ? null : money(Number(o.amount_minor)),
      amountFils: o.amount_minor === null ? null : Number(o.amount_minor),
      direction: directionOf(String(o.kind), Number(o.box_net_minor ?? 0)),
      wentNegative: ctx.marked.has(String(o.id)),
      deliveryCostText:
        o.delivery_cost_minor === null || Number(o.delivery_cost_minor) === 0
          ? null
          : money(Number(o.delivery_cost_minor)),
      boxKind: o.box_kind === null ? null : String(o.box_kind),
      corrected: Boolean(o.corrected),
      cancelled: String(o.status) === "reversed",
      saleId: o.sale_id === null ? null : String(o.sale_id),
      saleStatus: o.sale_id === null ? null : (ctx.saleStatus.get(String(o.sale_id)) ?? null),
      variant: variantOf(String(o.kind), o.payload),
      category: o.category === null ? null : String(o.category),
    });
  }

  /* ── تجميع R-28 (عرض فقط): لكل طلب، بحسب اليوم ──────────────────────── */
  const groupedIds = new Set<string>();
  const compounds: ActivityCompoundRow[] = [];
  const bySale = new Map<string, RawOperation[]>();
  for (const o of rows) {
    if (o.sale_id === null) continue;
    const key = String(o.sale_id);
    const bucket = bySale.get(key) ?? [];
    bucket.push(o);
    bySale.set(key, bucket);
  }
  function memberOf(o: RawOperation): ActivityCompoundRow["members"][number] {
    const row = singles.get(String(o.id))!;
    return {
      operationId: row.operationId,
      kind: row.kind,
      amountText: row.amountText,
      amountFils: row.amountFils,
      direction: row.direction,
      wentNegative: row.wentNegative,
      corrected: row.corrected,
      cancelled: row.cancelled,
    };
  }
  /** ر1: اتجاه المجموعة — مجموع صافي BOX لأعضائها غير الملغين، إلا لو
   * كان كل أثرها صفراً فيكون فارغاً (بيع بلا تحصيل). */
  function compoundDirection(members: RawOperation[]): ActivityDirection {
    let net = 0;
    let anyBox = false;
    for (const o of members) {
      if (String(o.status) !== "active") continue;
      const boxNet = Number((o as RawOperation).box_net_minor ?? 0);
      if (boxNet !== 0) anyBox = true;
      net += boxNet;
    }
    if (!anyBox) return null;
    return net > 0 ? "داخل" : net < 0 ? "خارج" : null;
  }
  for (const [saleId, ops] of bySale) {
    const create = ops.find(o => o.kind === "OP-SALE-CREATE");
    const delivers = ops.filter(o => o.kind === "OP-DELIVER" && o.status === "active");
    if (create === undefined) continue;
    const createDay = String(create.effective_on);
    /* المجموعة ١: بيع اليوم نفسه (CREATE+DELIVER بنفس اليوم + تحصيلات
     * اليوم + توصيل + شطب/زيادة) — أو المجموعة ٢: طلب جديد بدفعة. */
    const sameDayDeliver = delivers.find(o => String(o.effective_on) === createDay);
    const dayOps = (day: string) =>
      ops.filter(
        o =>
          String(o.effective_on) === day &&
          o.kind !== "OP-SALE-CREATE" &&
          o.kind !== "OP-DELIVER" &&
          ["OP-PREPAYMENT", "OP-COLLECT", "OP-SALE-DELIVERY-COST", "OP-WRITE-OFF", "OP-RETURN"].includes(
            o.kind,
          ),
      );
    if (sameDayDeliver !== undefined || dayOps(createDay).some(o => o.kind === "OP-PREPAYMENT")) {
      const members =
        sameDayDeliver !== undefined
          ? [create, sameDayDeliver, ...dayOps(createDay)]
          : [create, ...dayOps(createDay)];
      members.map(o => String(o.id)).forEach(id => groupedIds.add(id));
      compounds.push({
        compound: true,
        groupId: `${saleId}@${createDay}`,
        labelKey: "op.sale",
        effectiveOn: createDay,
        name: nameOf(create),
        amountText: (() => {
          const price = ctx.salePrice.get(saleId) ?? null;
          return price === null ? null : money(price);
        })(),
        amountFils: ctx.salePrice.get(saleId) ?? null,
        direction: compoundDirection(members),
        wentNegative: members.some(o => ctx.marked.has(String(o.id))),
        saleId,
        saleStatus: ctx.saleStatus.get(saleId) ?? null,
        corrected: members.some(o => Boolean(o.corrected)),
        cancelled: false,
        members: members.map(memberOf),
      });
    }
    /* المجموعة ٣: تسليم مع تحصيل في يوم لاحق (DELIVER + تحصيلات اليوم +
     * شطب/زيادة) — بلا CREATE. */
    for (const deliver of delivers) {
      const day = String(deliver.effective_on);
      if (day === createDay) continue; // عالجتها المجموعة ١
      const riders = dayOps(day);
      if (riders.length === 0) continue;
      const members = [deliver, ...riders];
      members.map(o => String(o.id)).forEach(id => groupedIds.add(id));
      compounds.push({
        compound: true,
        groupId: `${saleId}@${day}`,
        labelKey: "op.deliver",
        effectiveOn: day,
        name: nameOf(deliver),
        amountText: (() => {
          const price = ctx.salePrice.get(saleId) ?? null;
          return price === null ? null : money(price);
        })(),
        amountFils: ctx.salePrice.get(saleId) ?? null,
        direction: compoundDirection(members),
        wentNegative: members.some(o => ctx.marked.has(String(o.id))),
        saleId,
        saleStatus: ctx.saleStatus.get(saleId) ?? null,
        corrected: members.some(o => Boolean(o.corrected)),
        cancelled: false,
        members: members.map(memberOf),
      });
    }
  }

  /* القائمة النهائية: المفردة غير المجمّعة + المجمّعات، الأحدث أولًا. */
  const list: ActivityLogRow[] = [];
  for (const row of singles.values()) {
    if (groupedIds.has(row.operationId)) continue;
    list.push(row);
  }
  list.push(...compounds);
  /* #53 (المرحلة 2-ج): الترتيب — effectiveOn تنازلياً ثم وقت التسجيل
   * تنازلياً (المجموعة: أحدث وقت بين أعضائها) ثم المعرّف لكسر التعادل. */
  const registeredAt = new Map<string, number>();
  for (const o of rows) {
    registeredAt.set(String(o.id), new Date(o.created_at).getTime());
  }
  const timeOf = (row: ActivityLogRow): number =>
    row.compound
      ? Math.max(...row.members.map(member => registeredAt.get(member.operationId) ?? 0))
      : (registeredAt.get(row.operationId) ?? 0);
  list.sort(
    (a, b) =>
      b.effectiveOn.localeCompare(a.effectiveOn) ||
      timeOf(b) - timeOf(a) ||
      (b.compound ? b.groupId : b.operationId).localeCompare(a.compound ? a.groupId : a.operationId),
  );
  return list;
}
