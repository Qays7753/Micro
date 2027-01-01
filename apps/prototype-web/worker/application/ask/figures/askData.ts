/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): قراءة واحدة للبيانات لكل
 * نداء `answerAskRequests` — لا لكل طلب. اللقطة (readModel.loadSnapshot)
 * بقيودها وصفوفها، وعمليات المشروع بأسمائها وملاحظاتها وحمولاتها ووقت
 * تسجيلها، وبيانات مواعيد الدفع (paymentDatesRead)، والمنتجات الفعّالة
 * بمكوناتها وتاريخ إضافتها، وآخر مطابقة وتاريخ إنشاء المشروع.
 *
 * قراءة فقط: لا كتابة ولا ساعة (اليوم يصل معلناً) ولا كائن Date في أي حساب.
 */
import type postgres from "postgres";
import { loadSnapshot, type SaleRow, type Snapshot } from "../../manage/readModel.js";
import { loadPaymentDatesData, type PaymentDatesData } from "../../manage/paymentDatesRead.js";
import { productUnitCostFils } from "../../../../../../src/domain/manage/products.js";

/** عملية المشروع كما يحتاجها السرد: الاسم والملاحظة والحمولة ووقت التسجيل. */
export interface AskOperationRow {
  id: string;
  kind: string;
  effective_on: string;
  counterparty_name: string | null;
  note: string | null;
  sale_id: string | null;
  balance_line_id: string | null;
  category: string | null;
  status: string;
  /** مبلغ العملية بالفلس كما خُزن (null لبلا مبلغ). */
  amount_minor: string | number | null;
  payload: unknown;
  /** وقت التسجيل بالملّي ثانية منذ الحقبة (دقة مايكروثانية القاعدة). */
  created_ms: string | number;
}

export interface AskComponentRow {
  name: string;
  costFils: number;
  quantityMilli: number | null;
  unitCostFils: number | null;
  /** اسم المكوّن المحفوظ المربوط (أو null لصف حر). */
  savedName: string | null;
}

export interface AskProductRow {
  id: string;
  name: string;
  unitLabel: string | null;
  unitPriceFils: number;
  /** Σ المكوّنات، أو null بلا مكوّنات (مجهول — لا صفر). */
  unitCostFils: number | null;
  archived: boolean;
  createdOn: string;
  components: AskComponentRow[];
}

export interface AskData {
  projectId: string;
  today: string;
  s: Snapshot;
  operations: AskOperationRow[];
  opById: Map<string, AskOperationRow>;
  /** العملية ← التي عكست قيودها (إلغاء أو تعديل): النسختان عملية واحدة في التقسيم. */
  reversedBy: Map<string, string>;
  paymentDates: PaymentDatesData;
  products: AskProductRow[];
  /** آخر مطابقة (يومها) أو null قبل أي مطابقة. */
  lastReconciliationOn: string | null;
  /** صناديق آخر مطابقة: نوعها والمسجَّل والمعدود بالفلس — فارغة قبل أي مطابقة. */
  lastReconciliationBoxes: Array<{ kind: "cash" | "account"; recordedFils: number; countedFils: number }>;
  /** لحظة آخر مطابقة أو لحظة إنشاء المشروع (ملّي ثانية منذ الحقبة) — مرساة R-8. */
  anchorMs: number;
  /** يوم إنشاء المشروع — مرساة R-8 قبل أول مطابقة. */
  projectCreatedOn: string;
}

/** أول يوم في المشروع: أقدم قيد (تاريخ فعاليته) أو اليوم قبل أي عملية. */
export function firstDateOf(d: AskData): string {
  return d.s.firstDate;
}

/** تحميل كل ما تحتاجه الأرقام — نداء واحد، استعلامات متتالية على اتصال واحد. */
export async function loadAskData(sql: postgres.Sql, projectId: string, today: string): Promise<AskData> {
  const s = await loadSnapshot(sql, projectId, today);
  const operations = (await sql`
    SELECT o.id::text AS id, o.kind, o.effective_on::text AS effective_on, o.counterparty_name, o.note,
           o.sale_id::text AS sale_id, o.balance_line_id::text AS balance_line_id, o.category, o.status,
           o.amount_minor, o.payload, (EXTRACT(EPOCH FROM o.created_at) * 1000)::bigint AS created_ms
    FROM operation o WHERE o.project_id = ${projectId}
    ORDER BY o.created_at, o.id`) as unknown as AskOperationRow[];
  const opById = new Map(operations.map(o => [String(o.id), o]));
  const reversals = (await sql`
    SELECT DISTINCT original.operation_id::text AS id, reversal.operation_id::text AS by_id
    FROM ledger_entry reversal
    JOIN ledger_entry original ON original.id = reversal.reverses_entry_id AND original.project_id = reversal.project_id
    WHERE reversal.project_id = ${projectId} AND reversal.operation_id <> original.operation_id
    ORDER BY 1, 2`) as unknown as Array<{ id: string; by_id: string }>;
  const reversedBy = new Map(reversals.map(r => [r.id, r.by_id]));
  const paymentDates = await loadPaymentDatesData(sql, projectId);
  const productRows = (await sql`
    SELECT p.id::text AS id, p.name, p.unit_label, p.unit_price_minor, p.archived,
           to_char(p.created_at AT TIME ZONE 'Asia/Amman', 'YYYY-MM-DD') AS created_on
    FROM product p WHERE p.project_id = ${projectId} ORDER BY p.created_at, p.id`) as Array<{
    id: string;
    name: string;
    unit_label: string | null;
    unit_price_minor: string | number;
    archived: boolean;
    created_on: string;
  }>;
  const componentRows = (await sql`
    SELECT pc.product_id::text AS product_id, pc.name, pc.cost_minor, pc.quantity_milli, pc.unit_cost_minor,
           sc.name AS saved_name
    FROM product_component pc
    LEFT JOIN saved_component sc ON sc.id = pc.saved_component_id AND sc.project_id = pc.project_id
    WHERE pc.project_id = ${projectId} ORDER BY pc.product_id, pc.position, pc.id`) as Array<{
    product_id: string;
    name: string;
    cost_minor: string | number;
    quantity_milli: number | null;
    unit_cost_minor: string | number | null;
    saved_name: string | null;
  }>;
  const componentsBy = new Map<string, AskComponentRow[]>();
  for (const row of componentRows) {
    const list = componentsBy.get(row.product_id) ?? [];
    list.push({
      name: String(row.name),
      costFils: Number(row.cost_minor),
      quantityMilli: row.quantity_milli === null ? null : Number(row.quantity_milli),
      unitCostFils: row.unit_cost_minor === null ? null : Number(row.unit_cost_minor),
      savedName: row.saved_name === null ? null : String(row.saved_name),
    });
    componentsBy.set(row.product_id, list);
  }
  const products: AskProductRow[] = productRows.map(p => {
    const components = componentsBy.get(p.id) ?? [];
    return {
      id: p.id,
      name: String(p.name),
      unitLabel: p.unit_label === null ? null : String(p.unit_label),
      unitPriceFils: Number(p.unit_price_minor),
      unitCostFils: productUnitCostFils(components.map(c => ({ name: c.name, costFils: c.costFils }))),
      archived: Boolean(p.archived),
      createdOn: String(p.created_on),
      components,
    };
  });
  const anchored = (await sql`
    SELECT r.performed_on::text AS performed_on, (EXTRACT(EPOCH FROM r.created_at) * 1000)::bigint AS created_ms
    FROM reconciliation r WHERE r.project_id = ${projectId}
    ORDER BY r.performed_on DESC, r.created_at DESC LIMIT 1`) as Array<{
    performed_on: string;
    created_ms: string | number;
  }>;
  const lastBoxes = (await sql`
    SELECT b.recorded_minor, b.counted_minor, k.kind
    FROM reconciliation_box b
    JOIN box k ON k.id = b.box_id AND k.project_id = b.project_id
    WHERE b.project_id = ${projectId} AND b.reconciliation_id = (
      SELECT r.id FROM reconciliation r WHERE r.project_id = ${projectId}
      ORDER BY r.performed_on DESC, r.created_at DESC LIMIT 1)`) as Array<{
    recorded_minor: string | number;
    counted_minor: string | number;
    kind: string;
  }>;
  const project =
    (await sql`SELECT created_at::text AS created_at FROM project WHERE id = ${projectId}`) as Array<{
      created_at: string;
    }>;
  const projectCreatedAt = project[0] === undefined ? "" : String(project[0].created_at);
  /* لحظة الإنشاء كرقم: نص القاعدة قد لا يُقرأ فتُهمل (0). */
  const projectCreatedMs = projectCreatedAt === "" ? 0 : Date.parse(projectCreatedAt) || 0;
  return {
    projectId,
    today,
    s,
    operations,
    opById,
    reversedBy,
    paymentDates,
    products,
    lastReconciliationOn: anchored[0] === undefined ? null : String(anchored[0].performed_on),
    lastReconciliationBoxes: lastBoxes.map(b => ({
      kind: b.kind === "account" ? "account" : "cash",
      recordedFils: Number(b.recorded_minor),
      countedFils: Number(b.counted_minor),
    })),
    anchorMs: anchored[0] === undefined ? projectCreatedMs : Number(anchored[0].created_ms),
    projectCreatedOn: projectCreatedAt.slice(0, 10),
  };
}

export function saleOf(d: AskData, saleId: string | null): SaleRow | undefined {
  if (saleId === null) return undefined;
  for (const sale of d.s.sales) if (sale.id === saleId) return sale;
  return undefined;
}
