/**
 * M2.11 (Manage v2 phase 2, wave I — spec §8, §8.2, §14.2, R-20–R-23; tests
 * S1, S7, S9, T14, T54): THE one server read module — every §8 figure and
 * the §8.2 entity-level derived values computable in phase 2, over the §3
 * tables, in ONE response ready to display.
 *
 * THE SINGLE IMPLEMENTATION (§14.2): the §8/§8.2 formulas live HERE (with
 * their pure helpers in src/domain/manage/figures/) and nowhere else — the
 * acceptance test source-scans the new Manage surfaces for a second
 * implementation (a fils→JOD division or a REV/EXP figure computation
 * outside this module). The client only renders (R-23): it receives raw
 * fils AND the formatted text (T54: report «1,250.000 د», dashboard
 * «1,250 د», dates dd/mm/yyyy — R-20/R-21/R-22) plus catalog KEYS for
 * labels (S-LOSS, c.withdrawals_only, l.unknown_balance) — no Arabic UI
 * literal is produced here beyond R-22's currency symbol «د» that is part
 * of every formatted amount.
 *
 * Posture: pure SQL reads (one snapshot per request — INV-3: no cache), all
 * sums over ledger_posting with integer fils; "active entries and their
 * reversals both count" (§8) — an entry reversed by a Q20 drops out and
 * the Q20 itself stays, so they net to zero (the binding interpretation 2).
 * The per-entry equation, invariants and every write stay where they are;
 * this module only READS.
 */
import type postgres from "postgres";
import {
  daysInclusive,
  displayDate,
  expectedProfitFils,
  isVisibleTrackerSale,
  perTenRatio,
  periodLabel,
  periodOverlapsIncompleteAbsence,
  periodRangeOf,
  previousRangeOf,
  profitBarsOf,
  profitExplanationOf,
  type FigurePeriodKind,
  type FigureRangeKind,
  type PerTenRatio,
  type PeriodRange,
  type ProfitExplanationSentence,
} from "../../../../../src/domain/manage/figures/index.js";
import { localDateMonthEnd, localDatePlusDays } from "../../../../../src/domain/shared/index.js";
import {
  divFils,
  jodTextFromFils,
  mulFilsByQuantityMilli,
} from "../../../../../src/domain/manage/money/index.js";
/* F3 (§14.2): قيم القواعد R-3/R-7 من ملف الإعدادات الوحيد لمجال مانج. */
import {
  MANAGE_OVERDUE_RECEIVABLE_DAYS,
  MANAGE_QUANTITY_MILLI_PER_UNIT,
} from "../../../../../src/domain/manage/config.js";

/** A money figure: raw fils + the formatted texts (T54/R-20/R-22). */
export interface MoneyFigure {
  fils: number;
  /** Report style: always 3 decimals («75.000 د»). */
  text: string;
  /** Dashboard style: whole amounts without decimals, fractional with 3. */
  textDashboard: string;
}

/** An unknown figure (an active box has an unknown opening — §8). */
export interface UnknownFigure {
  fils: null;
  labelKey: "l.unknown_balance";
}

export type Figure = MoneyFigure | UnknownFigure;

/** «د» — R-22's currency symbol, part of every formatted amount. */
const CURRENCY = "\u062f";

/** T54: three decimals everywhere — report and dashboard alike.
 * F5 (قرار المالك AQ-1): صار يُصدَّر ليقرأه صفّ الطلب (saleRows — نصا
 * «المدفوع…» بالصيغتين) — موديول القراءة الواحد يبقى المنسّق الوحيد (§14.2).
 * ق6 (أمر المالك 27/12/2026 — القرار 15): الصيغتان واحدة — ثلاث منازل
 * دائماً — فلا يظهر «316 د» و«280.500 د» في سطر واحد؛ R-20 مؤرخة عليها. */
export function moneyFigure(fils: number): MoneyFigure {
  const text = `${jodTextFromFils(fils)} ${CURRENCY}`;
  return { fils, text, textDashboard: text };
}

function unknown(): UnknownFigure {
  return { fils: null, labelKey: "l.unknown_balance" };
}

/** A quantity in milli: whole units, or 3 decimals (R-20's number shape). */
function quantityText(quantityMilli: number): string {
  return quantityMilli % MANAGE_QUANTITY_MILLI_PER_UNIT === 0
    ? String(quantityMilli / MANAGE_QUANTITY_MILLI_PER_UNIT)
    : jodTextFromFils(quantityMilli);
}

/** ق2 (27/12/2026): العنوان الجاهز للعرض في حقل واحد — الحقل الوحيد الذي
 * تركّبه كل شاشة منه، فلا تركيب في الواجهة: العنوان الحر إن وُجد، وإلا
 * «الكمية × أول منتج» ومع أكثر من بند يُذكر عدد الباقي («3 × كيك + بندان
 * آخران»). «بدون اسم» لا يدخل هنا إطلاقاً (اسم العميل سطر ثانوي دائماً). */
function saleTitleText(
  title: string | null,
  lines: Array<{ description: string; quantityMilli: number }>,
): string {
  if (title !== null && title.trim().length > 0) return title;
  const first = lines[0];
  if (first === undefined) return "";
  const rest = lines.length - 1;
  const base = `${quantityText(first.quantityMilli)} × ${first.description}`;
  if (rest === 0) return base;
  const restText =
    rest === 1
      ? "بند آخر"
      : rest === 2
        ? "بندان آخران"
        : rest <= 10
          ? `${rest} بنود أخرى`
          : `${rest} بنداً آخر`;
  return `${base} + ${restText}`;
}

/** round_half_up(a × MANAGE_QUANTITY_MILLI_PER_UNIT / b) in BigInt — a
 * per-unit fils value (R-3). */
function perUnitFils(totalFils: number, quantityMilli: number): number {
  const numerator = BigInt(totalFils) * BigInt(MANAGE_QUANTITY_MILLI_PER_UNIT);
  const denominator = BigInt(quantityMilli);
  return Number((2n * numerator + denominator) / (2n * denominator));
}

/* ── The loaded snapshot (one query round per request — INV-3) ─────────── */

export interface PostingRow {
  /** Whether the entry is ACTIVE (not reversed) — the entry-level activity
   * checks (delivered, active return) filter on this; the §8 sums do not. */
  is_active: boolean;
  account: string;
  ref_id: string | null;
  category: string | null;
  rev_kind: string | null;
  delta_minor: string | number;
  effective_on: string;
  entry_type: string;
  /** The owning operation's kind and sale (§3.7): EXP postings carry no
   * ref_id, so a sale_delivery expense links to its sale through the
   * OP-SALE-DELIVERY-COST operation. */
  operation_kind: string;
  operation_sale_id: string | null;
  /** أ1 (أمر «اسأل مايكرو»): معرّف العملية — تربط القيد بعمليته لسرد
   * «العمليات التي كوّنت الرقم» في قراءة واحدة (لا استعلام لكل عملية). */
  operation_id: string;
}

export interface BoxRow {
  id: string;
  kind: string;
  status: string;
  opening_status: string;
}

export interface LineRow {
  id: string;
  direction: string;
  kind: string;
  counterparty_name: string | null;
  /** §3.6/T44 (M3.2): the display name — the line's own, or the SALE's
   * customer name for sale_remainder/customer_refund lines (they take the
   * name from the sale, so a rename carries them). */
  resolved_name: string | null;
  origin_on: string;
  sale_id: string | null;
}

export interface SaleRow {
  id: string;
  /** نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم الطلب القصير —
   *  NULL للطلبات القديمة بلا رقم (القراءة لا تنهار إن وجده فارغاً). */
  order_no: number | null;
  customer_name: string | null;
  /** ق2 (27/12/2026): العنوان الحر الاختياري — NULL بلا عنوان (العرض
   * المركّب «الكمية × أول منتج» يُحسب عند القراءة، لا يُخزن). */
  title: string | null;
  registered_on: string;
  planned_delivery_on: string;
  final_price_minor: string | number | null;
  cancelled_on: string | null;
  tracked: boolean;
  hidden_from_tracker: boolean;
  /** نق1 (أمر المالك 28/12/2026 — manage-batch-a): الوقت والمدة بالدقائق
   *  — NULL بلا قيمة (القديم بلا حقول يعمل). */
  planned_time_minutes: number | null;
  planned_duration_minutes: number | null;
}

export interface SaleLineRow {
  id: string;
  sale_id: string;
  product_id: string | null;
  description: string;
  quantity_milli: number;
  unit_price_minor: number | null;
  unit_cost_minor: number | null;
  /** M5.4 (P-30 الأعلى مبيعاً «({qty} {unit})»): وحدة عرض المنتج الحالية —
   * خارج اللقطة §3.5 (لا تحملها)، كسابقة P-21 (سطر واحد للوحدة الحالية). */
  unit_label: string | null;
}

/** أ1 (أمر «اسأل مايكرو» 31/12/2026): اللقطة تُصدَّر لقراءة أرقام «اسأل
 * مايكرو» — قراءة واحدة للبيانات لكل نداء، ثم كل الطلبات منها. */
export interface Snapshot {
  /** كل قيود المشروع — محمّلة كاملة في مسار «اسأل مايكرو» فقط (أ1)؛ ومسار
   * الأرقام (البند 3 من أمر حدود الخطة المجانية) يتركها فارغة ويحمل
   * `aggregates` المجمعّة في SQL بدلًا منها. */
  postings: PostingRow[];
  /** المجاميع المسبقة (اختيارية): إن غابت تُبنى بمرور واحد على `postings`
   * فتبقى الصيغ نفسها تعمل على المسارين بنتيجة واحدة. */
  aggregates?: PostingAggregates;
  boxes: BoxRow[];
  lines: LineRow[];
  sales: SaleRow[];
  saleLines: SaleLineRow[];
  absences: Array<{ startedOn: string; endedOn: string; complete: boolean | null }>;
  hasNonSetupOperation: boolean;
  firstDate: string;
  /** M5.8 (C-02/C-03): آخر صندوق استُخدم — نوعه، أو null قبل أي استخدام. */
  lastBoxKind: "cash" | "account" | null;
  /** M-21 (أمر المالك 27/12/2026): فهارس بمرور واحد بعد اللقطة — تخدم
   * الاستعلامات الفردية (صندوق/سطر/بيع) التي كانت تفحص كل القيود لكل
   * طلب؛ بلا أي تغيير في قاعدة حساب. */
  indexes: SnapshotIndexes;
}

/** M-21: فهارس اللقطة — تُبنى بمرور واحد (لا حلقات داخل حلقات):
 *  - مجموع كل (حساب + مرجع) — يخدم boxBalanceFils وlineOutstandingFils
 *    ومجموعات PRE/REV للطلب الواحد.
 *  - تاريخ التسليم (أول Q5 تسليم فعّال بترتيب الصفوف — كfind تماماً)
 *    والمرتجع النشط وتكلفة التوصيل لكل بيع.
 *  - بنود كل بيع بترتيبها. */
interface SnapshotIndexes {
  accountRefSum: Map<string, number>;
  deliveredOn: Map<string, string>;
  saleDeliveryCost: Map<string, number>;
  saleLinesBySale: Map<string, SaleLineRow[]>;
}

/* ── المجاميع المسبقة (أمر حدود الخطة المجانية، البند 3) ──────────────────
 * كل رقم في هذا الموديول هو مجموع صحيح لدلتا القيود على مجموعة تحددها
 * أعمدة القيد نفسها (الحساب، نوع الإيراد، التصنيف، اليوم، المرجع، نوع
 * العملية، فعّال أم لا). لذا يجوز جمع القيود مسبقًا — مرة واحدة في SQL
 * (GROUP BY) أو بمرور واحد على القيود المحمّلة — ثم قراءة المجاميع، بدل
 * تمرير كل القيود في كل مجموع. المجموع الصحيح واحد في الحالتين بالفلس.
 *
 *  - `cube`: Σ دلتا لكل (حساب، نوع إيراد، تصنيف، يوم) — يخدم مجموعات
 *    الفترات والمخططات اليومية وتصنيفات المصاريف.
 *  - `liveBox`: Σ دلتا BOX لكل (نوع عملية، يوم) للقيود الفعّالة غير المعكوسة
 *    وغير مرايا Q20 (ر8) — الشرط نفسه الذي كان يُفحص لكل قيد.
 *  - `accountRefSum`: Σ لكل (حساب، مرجع) — أرصدة الصناديق ومتبقي الذمم
 *    وصافي إيراد الطلب.
 *  - `deliveredOn`: أول قيد تسليم فعّال لكل بيع (تاريخه).
 *  - `saleDeliveryCost`: Σ تكلفة توصيل البيع (المعيار نفسه كما كان).
 *  - `firstDate`: أقدم تاريخ فعالية — أو اليوم حين لا قيود. */
export interface CubeEntry {
  revKind: string;
  category: string;
  /** تاريخ الفعالية — بالاسم نفسه الذي يقرأه inPeriod. */
  effective_on: string;
  delta: number;
}

export interface PostingAggregates {
  /** لكل حساب: مدخلات Σ (نوع إيراد، تصنيف، يوم). */
  cube: Map<string, CubeEntry[]>;
  liveBox: Map<string, number>;
  accountRefSum: Map<string, number>;
  deliveredOn: Map<string, string>;
  saleDeliveryCost: Map<string, number>;
  firstDate: string;
}

const liveBoxKey = (kind: string, day: string): string => `${kind}|${day}`;

/** بمرور واحد على القيود المحمّلة — المسار الذي يملأ اللقطة كاملة (اسأل). */
function aggregatePostings(postings: PostingRow[], today: string): PostingAggregates {
  const cube = new Map<string, CubeEntry[]>();
  const liveBox = new Map<string, number>();
  const accountRefSum = new Map<string, number>();
  const deliveredOn = new Map<string, string>();
  const saleDeliveryCost = new Map<string, number>();
  let firstDate = today;
  for (let index = 0; index < postings.length; index += 1) {
    const p = postings[index]!;
    const delta = Number(p.delta_minor);
    let bucket = cube.get(p.account);
    if (bucket === undefined) {
      bucket = [];
      cube.set(p.account, bucket);
    }
    bucket.push({
      revKind: p.rev_kind ?? "",
      category: p.category ?? "",
      effective_on: p.effective_on,
      delta,
    });
    if (p.ref_id !== null) {
      const refKey = `${p.account}|${p.ref_id}`;
      accountRefSum.set(refKey, (accountRefSum.get(refKey) ?? 0) + delta);
    }
    if (isLiveBoxPosting(p)) {
      const boxKey = liveBoxKey(p.operation_kind, p.effective_on);
      liveBox.set(boxKey, (liveBox.get(boxKey) ?? 0) + delta);
    }
    /* تاريخ التسليم: أول قيد فعّال مطابق بترتيب الصفوف — كما كان find. */
    if (
      p.is_active &&
      p.entry_type === "Q5" &&
      p.account === "REV" &&
      p.ref_id !== null &&
      p.rev_kind === "delivery" &&
      !deliveredOn.has(p.ref_id)
    ) {
      deliveredOn.set(p.ref_id, p.effective_on);
    }
    if (
      p.is_active &&
      p.entry_type !== "Q20" &&
      p.operation_kind === "OP-SALE-DELIVERY-COST" &&
      p.operation_sale_id !== null &&
      p.account === "EXP" &&
      p.category === "sale_delivery"
    ) {
      saleDeliveryCost.set(p.operation_sale_id, (saleDeliveryCost.get(p.operation_sale_id) ?? 0) + delta);
    }
    if (p.effective_on < firstDate) firstDate = p.effective_on;
  }
  return { cube, liveBox, accountRefSum, deliveredOn, saleDeliveryCost, firstDate };
}

/** في SQL — مسار الأرقام: عبارة واحدة (UNION ALL) تُعيد المجاميع الستة في
 * ذهاب واحد، بصفوف بعدد المجموعات لا بعدد القيود. `kind` يميّز الفرع،
 * وأعمدته الأربعة مفاتيحه بحسب الفرع (انظر كل SELECT). */
async function loadPostingAggregates(
  sql: postgres.Sql,
  projectId: string,
  today: string,
): Promise<PostingAggregates> {
  const active = "NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id)";
  const rows = (await sql`
    SELECT 1 AS kind, p.account AS k1, p.rev_kind AS k2, p.category AS k3,
           e.effective_on::text AS k4, SUM(p.delta_minor)::bigint AS delta
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    WHERE p.project_id = ${projectId}
    GROUP BY p.account, p.rev_kind, p.category, e.effective_on
    UNION ALL
    SELECT 2, o.kind, NULL, NULL, e.effective_on::text, SUM(p.delta_minor)::bigint
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    JOIN operation o ON o.id = e.operation_id
    WHERE p.project_id = ${projectId} AND p.account = 'BOX' AND e.entry_type <> 'Q20' AND ${sql.unsafe(active)}
    GROUP BY o.kind, e.effective_on
    UNION ALL
    SELECT 3, p.account, p.ref_id::text, NULL, NULL, SUM(p.delta_minor)::bigint
    FROM ledger_posting p
    WHERE p.project_id = ${projectId} AND p.ref_id IS NOT NULL
    GROUP BY p.account, p.ref_id
    UNION ALL
    SELECT 4, p.ref_id::text, NULL, NULL, MIN(e.effective_on)::text, 0::bigint
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    WHERE p.project_id = ${projectId} AND p.account = 'REV' AND p.rev_kind = 'delivery'
      AND e.entry_type = 'Q5' AND p.ref_id IS NOT NULL AND ${sql.unsafe(active)}
    GROUP BY p.ref_id
    UNION ALL
    SELECT 5, o.sale_id::text, NULL, NULL, NULL, SUM(p.delta_minor)::bigint
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    JOIN operation o ON o.id = e.operation_id
    WHERE p.project_id = ${projectId} AND p.account = 'EXP' AND p.category = 'sale_delivery'
      AND o.kind = 'OP-SALE-DELIVERY-COST' AND o.sale_id IS NOT NULL AND e.entry_type <> 'Q20'
      AND ${sql.unsafe(active)}
    GROUP BY o.sale_id
    UNION ALL
    SELECT 6, NULL, NULL, NULL, MIN(e.effective_on)::text, 0::bigint
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    WHERE p.project_id = ${projectId}`) as unknown as Array<{
    kind: number;
    k1: string | null;
    k2: string | null;
    k3: string | null;
    k4: string | null;
    delta: string | number;
  }>;

  const cube = new Map<string, CubeEntry[]>();
  const liveBox = new Map<string, number>();
  const accountRefSum = new Map<string, number>();
  const deliveredOn = new Map<string, string>();
  const saleDeliveryCost = new Map<string, number>();
  let firstDate = today;
  for (const row of rows) {
    switch (row.kind) {
      case 1: {
        const account = String(row.k1);
        let bucket = cube.get(account);
        if (bucket === undefined) {
          bucket = [];
          cube.set(account, bucket);
        }
        bucket.push({
          revKind: row.k2 ?? "",
          category: row.k3 ?? "",
          effective_on: String(row.k4),
          delta: Number(row.delta),
        });
        break;
      }
      case 2:
        liveBox.set(liveBoxKey(String(row.k1), String(row.k4)), Number(row.delta));
        break;
      case 3:
        accountRefSum.set(`${row.k1}|${row.k2}`, Number(row.delta));
        break;
      case 4:
        deliveredOn.set(String(row.k1), String(row.k4));
        break;
      case 5:
        saleDeliveryCost.set(String(row.k1), Number(row.delta));
        break;
      default:
        if (row.k4 !== null) firstDate = String(row.k4);
    }
  }
  return { cube, liveBox, accountRefSum, deliveredOn, saleDeliveryCost, firstDate };
}

/** مجاميع اللقطة: المحمّلة مسبقًا (مسار الأرقام) أو بمرور واحد على القيود. */
/** مجاميع اللقطة: المحمّلة من SQL، أو — في مسار «اسأل مايكرو» الذي يحمل
 * القيود كاملة — مبنية بمرور واحد ثم محفوظة على اللقطة نفسها؛ بلا حفظها
 * أعاد كل سؤال رقم بناءها من جديد (عمل مكرر أبطأ المسار 38 مرة). */
function aggregatesOf(s: Snapshot): PostingAggregates {
  if (s.aggregates === undefined) s.aggregates = aggregatePostings(s.postings, s.firstDate);
  return s.aggregates;
}

function buildSnapshotIndexes(postings: PostingRow[], saleLines: SaleLineRow[]): SnapshotIndexes {
  const accountRefSum = new Map<string, number>();
  const deliveredOn = new Map<string, string>();
  const saleDeliveryCost = new Map<string, number>();
  for (const p of postings) {
    const delta = Number(p.delta_minor);
    if (p.ref_id !== null) {
      const key = `${p.account}|${p.ref_id}`;
      accountRefSum.set(key, (accountRefSum.get(key) ?? 0) + delta);
    }
    /* تاريخ التسليم: أول قيد فعّال مطابق بترتيب الصفوف — كما كان find. */
    if (
      p.is_active &&
      p.entry_type === "Q5" &&
      p.account === "REV" &&
      p.ref_id !== null &&
      p.rev_kind === "delivery" &&
      !deliveredOn.has(p.ref_id)
    ) {
      deliveredOn.set(p.ref_id, p.effective_on);
    }
    /* مع3 (27/12/2026): فهرس المرتجع النشط حُذف — صافي إيراد الطلب
     * (accountRefSum للمجموعة) يحرسه بنفسه، والطلب ذو المرتجع يدخل
     * بصافي إيراده بعد المرتجع. */
    if (
      p.is_active &&
      p.entry_type !== "Q20" &&
      p.operation_kind === "OP-SALE-DELIVERY-COST" &&
      p.operation_sale_id !== null &&
      p.account === "EXP" &&
      p.category === "sale_delivery"
    ) {
      const saleId = p.operation_sale_id;
      saleDeliveryCost.set(saleId, (saleDeliveryCost.get(saleId) ?? 0) + delta);
    }
  }
  const saleLinesBySale = new Map<string, SaleLineRow[]>();
  for (const line of saleLines) {
    const bucket = saleLinesBySale.get(line.sale_id);
    if (bucket === undefined) saleLinesBySale.set(line.sale_id, [line]);
    else bucket.push(line);
  }
  return { accountRefSum, deliveredOn, saleDeliveryCost, saleLinesBySale };
}

/** The rows every snapshot carries besides the postings (boxes, lines,
 * sales, sale lines, absences, the first-operation flag, the last box). */
async function loadSnapshotRows(
  sql: postgres.Sql,
  projectId: string,
  today: string,
): Promise<{
  boxes: BoxRow[];
  lines: LineRow[];
  sales: SaleRow[];
  saleLines: SaleLineRow[];
  absences: Array<{ startedOn: string; endedOn: string; complete: boolean | null }>;
  hasNonSetupOperation: boolean;
  lastBoxKind: "cash" | "account" | null;
}> {
  const boxes = (await sql`
    SELECT id, kind, status, opening_status FROM box WHERE project_id = ${projectId}`) as unknown as BoxRow[];
  const lines = (await sql`
    SELECT l.id, l.direction, l.kind, l.counterparty_name, l.origin_on::text AS origin_on, l.sale_id,
           COALESCE(l.counterparty_name, s.customer_name) AS resolved_name
    FROM balance_line l
    LEFT JOIN sale s ON s.id = l.sale_id AND s.project_id = l.project_id
    WHERE l.project_id = ${projectId}`) as unknown as LineRow[];
  const sales = (await sql`
    SELECT id, order_no, customer_name, title, registered_on::text AS registered_on,
           planned_delivery_on::text AS planned_delivery_on, final_price_minor,
           cancelled_on::text AS cancelled_on, tracked, hidden_from_tracker,
           planned_time_minutes, planned_duration_minutes
    FROM sale WHERE project_id = ${projectId}`) as unknown as SaleRow[];
  const saleLineRows = (await sql`
    SELECT l.id, l.sale_id, l.product_id, l.description, l.quantity_milli, l.unit_price_minor,
           l.unit_cost_minor, p.unit_label
    FROM sale_line l
    LEFT JOIN product p ON p.id = l.product_id AND p.project_id = l.project_id
    WHERE l.project_id = ${projectId}`) as Array<{
    id: string;
    sale_id: string;
    product_id: string | null;
    description: string;
    quantity_milli: number;
    unit_price_minor: string | number | null;
    unit_cost_minor: string | number | null;
    unit_label: string | null;
  }>;
  const saleLines: SaleLineRow[] = saleLineRows.map(l => ({
    id: l.id,
    sale_id: l.sale_id,
    product_id: l.product_id,
    description: l.description,
    quantity_milli: Number(l.quantity_milli),
    unit_price_minor: l.unit_price_minor === null ? null : Number(l.unit_price_minor),
    unit_cost_minor: l.unit_cost_minor === null ? null : Number(l.unit_cost_minor),
    unit_label: l.unit_label === null ? null : String(l.unit_label),
  }));
  const absenceRows = (await sql`
    SELECT started_on::text AS started_on, ended_on::text AS ended_on, complete
    FROM absence_event WHERE project_id = ${projectId}`) as Array<{
    started_on: string;
    ended_on: string;
    complete: boolean | null;
  }>;
  const absences = absenceRows.map(a => ({
    startedOn: a.started_on,
    endedOn: a.ended_on,
    complete: a.complete,
  }));
  const nonSetup = await sql`
    SELECT 1 FROM operation WHERE project_id = ${projectId}
      AND kind NOT IN ('OP-SETUP', 'OP-ADD-BOX') LIMIT 1`;
  /* M5.8 (C-02/C-03): آخر صندوق استُخدم — آخر عملية فعلية لها صندوق
   * (بترتيب الإنشاء؛ عمليات ما قبل اليوم تنتمي للماضي لا للنموذج). */
  const lastBox = (await sql`
    SELECT b.kind FROM operation o
    JOIN box b ON b.id = o.box_id AND b.project_id = o.project_id
    WHERE o.project_id = ${projectId} AND o.box_id IS NOT NULL
    ORDER BY o.created_at DESC LIMIT 1`) as Array<{ kind: string }>;
  return {
    boxes,
    lines,
    sales,
    saleLines,
    absences,
    hasNonSetupOperation: nonSetup.length > 0,
    lastBoxKind: lastBox[0] === undefined ? null : lastBox[0].kind === "account" ? "account" : "cash",
  };
}

export async function loadSnapshot(sql: postgres.Sql, projectId: string, today: string): Promise<Snapshot> {
  // M3.8's §8 fix (a latent M2.11 gap, exposed by the price correction):
  // "Only active entries AND THEIR REVERSALS both count — a reversal nets
  // its original to zero" — the sums must see EVERY posting (the original
  // and its Q20 cancel naturally); excluding reversed ENTRIES loses the
  // original's contribution and keeps only the mirror. The entry-level
  // activity checks (delivered, has-active-return) filter the flag below.
  const postings = (await sql`
    SELECT p.account, p.ref_id, p.category, p.rev_kind, p.delta_minor, e.effective_on::text AS effective_on,
           e.entry_type, o.kind AS operation_kind, o.sale_id AS operation_sale_id, o.id::text AS operation_id,
           NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.id) AS is_active
    FROM ledger_posting p
    JOIN ledger_entry e ON e.id = p.entry_id
    JOIN operation o ON o.id = e.operation_id
    WHERE p.project_id = ${projectId}`) as unknown as PostingRow[];
  const rows = await loadSnapshotRows(sql, projectId, today);
  const dates = postings.map(p => p.effective_on).sort();
  return {
    postings,
    boxes: rows.boxes,
    lines: rows.lines,
    sales: rows.sales,
    saleLines: rows.saleLines,
    absences: rows.absences,
    hasNonSetupOperation: rows.hasNonSetupOperation,
    firstDate: dates[0] ?? today,
    lastBoxKind: rows.lastBoxKind,
    /* M-21: الفهارس بمرور واحد — لا قاعدة حساب واحدة تتغير. */
    indexes: buildSnapshotIndexes(postings, rows.saleLines),
  };
}

/** أمر حدود الخطة المجانية (البند 3): لقطة الأرقام — الصفوف نفسها، لكن
 * القيود لا تُحمَّل؛ تُستبدل بمجاميعها في SQL (loadPostingAggregates)، فلا
 * يمرّ على السلك ولا في المعالج إلا صفوف بعدد المجموعات لا بعدد القيود.
 * `figuresOfSnapshot` يعمل على اللقطتين بالنتيجة نفسها (اختبار التطابق). */
async function loadFiguresSnapshot(sql: postgres.Sql, projectId: string, today: string): Promise<Snapshot> {
  const aggregates = await loadPostingAggregates(sql, projectId, today);
  const rows = await loadSnapshotRows(sql, projectId, today);
  return {
    postings: [],
    aggregates,
    boxes: rows.boxes,
    lines: rows.lines,
    sales: rows.sales,
    saleLines: rows.saleLines,
    absences: rows.absences,
    hasNonSetupOperation: rows.hasNonSetupOperation,
    firstDate: aggregates.firstDate,
    lastBoxKind: rows.lastBoxKind,
    indexes: {
      accountRefSum: aggregates.accountRefSum,
      deliveredOn: aggregates.deliveredOn,
      saleDeliveryCost: aggregates.saleDeliveryCost,
      saleLinesBySale: buildSnapshotIndexes([], rows.saleLines).saleLinesBySale,
    },
  };
}

/* ── The sums (§8: integer fils over the posting snapshot) ─────────────── */

/** ر3/ر8 (أمر المالك 27/12/2026): نسبة بالمئة ×100 عدد صحيح — تقريب نصف
 * أعلى بلا عائمة (نمط perTenRatio)؛ المقام صفر أو سالب: فارغة null.
 * البسط سالب هنا (نسبة التغير في ر3 قد تنقص): قسمة BigInt تقطع نحو
 * الصفر لا نحو سالب ما لا نهاية، فصيغة (2س+ع)/2ع تكسر عند السوالب —
 * نجعلها floor صريحة فيبقى «نصف أعلى» معناه واحد للطرفين
 * (‎-3000/10000 = ‎-3000 بالضبط، و‎-29995/100000 = ‎-2999.5 → ‎-2999 لا ‎-3000). */
export function percentCentiOf(numerator: number, denominator: number): number | null {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    return null;
  }
  const scaled = BigInt(numerator) * 10_000n;
  const d = BigInt(denominator);
  const q = (2n * scaled + d) / (2n * d);
  const r = (2n * scaled + d) % (2n * d);
  return Number(r !== 0n && 2n * scaled + d < 0n ? q - 1n : q);
}

/** أ1 (أمر «اسأل مايكرو»): تعريف المبيعات والمرتجعات والحركة المالية في
 * مكان واحد — الحساب الأساسي وقراءة أرقام «اسأل مايكرو» يستعملانها معاً
 * (لا صيغة ثانية للمبيعات ولا للقيود التي تُحسب حركة مال). */
export function isSalesRev(p: Pick<PostingRow, "account" | "rev_kind">): boolean {
  return (
    p.account === "REV" &&
    (p.rev_kind === "delivery" || p.rev_kind === "kept_prepayment" || p.rev_kind === "overpayment")
  );
}
export function isReturnRev(p: Pick<PostingRow, "account" | "rev_kind">): boolean {
  return p.account === "REV" && (p.rev_kind === "return" || p.rev_kind === "write_off");
}
/** قيد فعّال غير معكوس وليس مرآة عكس Q20 — حركة مال حقيقية (ر8). */
export function isLiveBoxPosting(p: Pick<PostingRow, "account" | "is_active" | "entry_type">): boolean {
  return p.account === "BOX" && p.is_active && p.entry_type !== "Q20";
}

function inPeriod(row: { effective_on: string }, range: PeriodRange): boolean {
  return row.effective_on >= range.from && row.effective_on <= range.to;
}

function sumAccount(s: Snapshot, account: string, range?: PeriodRange): number {
  return sumCube(s, account, range === undefined ? {} : { range });
}

/** Σ of an account over its aggregate entries matching a predicate on the
 * entry's own columns (rev kind / category) and an optional period. */
function sumWhere(
  s: Snapshot,
  account: string,
  predicate: (entry: Pick<CubeEntry, "revKind" | "category">) => boolean,
  range?: PeriodRange,
): number {
  let sum = 0;
  for (const entry of aggregatesOf(s).cube.get(account) ?? []) {
    if (!predicate(entry)) continue;
    if (range !== undefined && !inPeriod(entry, range)) continue;
    sum += entry.delta;
  }
  return sum;
}

function sumCube(
  s: Snapshot,
  account: string,
  match: { revKinds?: ReadonlySet<string>; category?: string; range?: PeriodRange },
): number {
  let sum = 0;
  for (const entry of aggregatesOf(s).cube.get(account) ?? []) {
    if (match.revKinds !== undefined && !match.revKinds.has(entry.revKind)) continue;
    if (match.category !== undefined && entry.category !== match.category) continue;
    if (match.range !== undefined && !inPeriod(entry, match.range)) continue;
    sum += entry.delta;
  }
  return sum;
}

/* أنواع الإيراد للمبيعات والمرتجعات — تعريف isSalesRev/isReturnRev نفسه،
 * على مدخل المجموع المسبق (revKind بدل rev_kind). */
const SALES_REV_KINDS: ReadonlySet<string> = new Set(["delivery", "kept_prepayment", "overpayment"]);
const RETURN_REV_KINDS: ReadonlySet<string> = new Set(["return", "write_off"]);
function isSalesEntry(entry: Pick<CubeEntry, "revKind">): boolean {
  return SALES_REV_KINDS.has(entry.revKind);
}
function isReturnEntry(entry: Pick<CubeEntry, "revKind">): boolean {
  return RETURN_REV_KINDS.has(entry.revKind);
}

function boxBalanceFils(s: Snapshot, boxId: string): number {
  /* M-21: فهرس (حساب + مرجع) — كان فحص كل القيود لكل صندوق. */
  return aggregatesOf(s).accountRefSum.get(`BOX|${boxId}`) ?? 0;
}

function lineOutstandingFils(s: Snapshot, lineId: string, direction: "to_me" | "by_me"): number {
  /* M-21: الفهرس نفسه — كان فحص كل القيود لكل سطر. */
  const account = direction === "to_me" ? "AR" : "AP";
  return aggregatesOf(s).accountRefSum.get(`${account}|${lineId}`) ?? 0;
}

/** The sale's delivered_on: the effective date of its active Q5 (§3.4). */
function deliveredOn(s: Snapshot, saleId: string): string | null {
  /* M-21: فهرس أول قيد فعّال بترتيب الصفوف — كما كان find تماماً. */
  return aggregatesOf(s).deliveredOn.get(saleId) ?? null;
}

/** Σ EXP[sale_delivery] linked to the sale (the §8 expected-profit term).
 * #11 (المرحلة 2-ج): القيود الفعّالة فقط (غير المعكوسة وليست Q20) — قيد
 * الإلغاء نوع عمليته مختلف (OP-CANCEL-OPERATION) فكانت التكلفة الملغاة
 * تبقى محسوبة في الربح المتوقع. دالة طلب واحد — ليست من مجاميع
 * التقارير. */
function saleDeliveryCostFils(s: Snapshot, saleId: string): number {
  /* M-21: فهرس تكلفة التوصيل لكل بيع — كان فحص كل القيود لكل طلب. */
  return aggregatesOf(s).saleDeliveryCost.get(saleId) ?? 0;
}

/** §6 sale status, derived from the ledger state. */
function saleStatus(
  s: Snapshot,
  sale: SaleRow,
  delivered: string | null,
  remainderOutstanding: number,
  today: string,
): "cancelled" | "scheduled" | "overdue" | "delivered_unpaid" | "completed" {
  if (sale.cancelled_on !== null) return "cancelled";
  if (delivered === null) return sale.planned_delivery_on >= today ? "scheduled" : "overdue";
  return remainderOutstanding > 0 ? "delivered_unpaid" : "completed";
}

/* ── The response ──────────────────────────────────────────────────────── */

export interface ManageFiguresResponse {
  period: { kind: FigureRangeKind; from: string; to: string; label: string; labelText: string };
  boxes: Array<{
    id: string;
    kind: string;
    status: string;
    openingStatus: string;
    balanceFils: number | null;
    balanceLabelKey?: "l.unknown_balance";
    text?: string;
    textDashboard?: string;
  }>;
  totalBalance: Figure;
  receivables: Figure;
  payables: Figure;
  payablesPrepayments: Figure;
  whatYouHave: Figure;
  whatYouOwe: Figure;
  whatYouOweBreakdown: Array<{ kind: string; fils: number; text: string }>;
  sales: Figure;
  returnsAndDiscounts: Figure;
  netSales: Figure;
  netProfit: Figure;
  expenses: Figure;
  equipment: Figure;
  personalWithdrawals: Figure;
  ownerDeposits: Figure;
  perTenRatio: PerTenRatio;
  biggestExpense: { category: string; fils: number; text: string } | null;
  expensesByCategory: Array<{ category: string; fils: number; text: string }>;
  materialsAlert: boolean;
  unexplained: { fils: number; shown: boolean; text: string };
  netWorth: Figure;
  netWorthSources: {
    /** الافتتاح مجهول مع صندوق مجهول (§8.2) — null، وباقي المصادر معروفة. */
    openingFils: number | null;
    openingText: string | null;
    ownerDepositsFils: number;
    ownerDepositsText: string;
    ownerWithdrawalsFils: number;
    ownerWithdrawalsText: string;
    netProfitSinceStartFils: number;
    netProfitSinceStartText: string;
    unexplainedFils: number;
    unexplainedText: string;
    totalFils: number | null;
    totalText: string | null;
  };
  overdueReceivables: Array<{
    lineId: string;
    counterpartyName: string | null;
    outstandingFils: number;
    originOn: string;
    text: string;
  }>;
  balanceLines: Array<{
    id: string;
    direction: string;
    kind: string;
    counterpartyName: string | null;
    originOn: string;
    outstandingFils: number;
    overdue: boolean;
    text: string;
    /** M5.8 (P-63): خط الطلب الذي فتح هذا الخط — قفل «تحصيل على الصف»
     *  يُحل من هذا الحقل (إيجاد صف ليس حسابًا؛ المجاميع في قراءتها). */
    saleId: string | null;
  }>;
  salesList: Array<{
    id: string;
    /** نق12: رقم الطلب القصير (null للقديم بلا رقم). */
    orderNo: number | null;
    /** نق1: وقت التسليم المخطط بالدقائق من منتصف الليل والمدة بالدقائق. */
    plannedTimeMinutes: number | null;
    plannedDurationMinutes: number | null;
    status: string;
    customerName: string | null;
    /** ق2: العنوان الحر كما خُزن (للتحرير) والجاهز للعرض (الحقل الوحيد
     *  الذي تعرضه الشاشات — لا تركيب في الواجهة). */
    title: string | null;
    titleText: string;
    registeredOn: string;
    plannedDeliveryOn: string;
    deliveredOn: string | null;
    tracked: boolean;
    hiddenFromTracker: boolean;
    finalPriceFils: number | null;
    prepaymentFils: number;
    netSaleRevenueFils: number;
    expectedProfitFils: number | null;
    fullAmountFils: number | null;
    paid: { paidFils: number; ofFils: number | null };
  }>;
  /** §8.2 (M3.2, T48): «مشروعي الآن» — every sale not delivered and not
   * cancelled, by planned date, REGARDLESS of tracker flags. */
  openSales: Array<{
    id: string;
    status: string;
    customerName: string | null;
    title: string | null;
    titleText: string;
    plannedDeliveryOn: string;
    tracked: boolean;
    hiddenFromTracker: boolean;
    finalPriceFils: number | null;
    prepaymentFils: number;
    fullAmountFils: number | null;
  }>;
  topSellers: Array<{
    productId: string;
    name: string;
    valueFils: number;
    quantityText: string;
    unitLabel: string | null;
  }>;
  topProfit: Array<{ productId: string; name: string; profitFils: number; perUnitText: string }>;
  bars: Array<{ label: string; from: string; to: string; netProfitFils: number; incomplete: boolean }>;
  flags: { newUser: boolean; incompletePeriod: boolean; unknownBalance: boolean };
  /** M5.8 (C-02/C-03): «آخر صندوق استُخدم» — نوع صندوق آخر عملية مالية
   *  فعلية (بها صندوق)، أو null قبل أي استخدام؛ الافتراضي الرسمي لحقل
   *  الصندوق في النماذج (الكونسبت §6). */
  lastBoxKind: "cash" | "account" | null;
  /* ── أرقام اللوحة الجديدة (أمر المالك 27/12/2026 — ق5 ور3 إلى ر8):
   * في الخادم والأنواع فقط — لا بطاقات، فشاشاتها من مكتبة الواجهة
   * (قاعدة الأمر 10). ── */
  /** ق5: مبيعات اليوم وأمس — بتعريف salesFils نفسه (تعريف واحد للكل)،
   *  واليوم بتاريخه الفعلي (توقيت عمّان عند الكتابة). */
  todaySalesFils: number;
  yesterdaySalesFils: number;
  /** ر5: مبيعات آخر 7 أيام (آخرها اليوم) والسبعة التي قبلها — يوم بلا
   *  بيع صفر لا فراغ. */
  salesLast7Days: SalesDayFils[];
  salesPrevious7Days: SalesDayFils[];
  /** ر3: مقارنة بالفترة الماضية (القرار 16) — null لـ«منذ البداية»
   *  ولمشروع بدأ بعد أول الفترة الماضية؛ النسبة (نسبة التغير بالمئة
   *  ×100) فارغة حين السابق صفر أو سالب. */
  periodComparison: {
    netProfit: ComparedFigure;
    /** الدخل = صافي المبيعات (بعد المرتجعات والشطب). */
    income: ComparedFigure;
    /** الخرج = المصاريف. */
    expenses: ComparedFigure;
    sales: ComparedFigure;
    /** كل بند مصروف في الفترتين — الغائب في إحداهما صفر. */
    expensesByCategory: Array<{ category: string } & ComparedFigure>;
  } | null;
  /** ش1 (أمر المالك 31/12/2026 — سبب تغيّر الربح): جمل مرتبة بمفاتيحها
   *  ومعاملاتها الجاهزة (النتيجة، السبب الأكبر، العامل المعاكس) — أو null
   *  بلا قسم: لا مقارنة، أو فترة بلا مبيعات ولا مصاريف ولا مرتجعات، أو
   *  غياب غير مكتمل في إحدى الفترتين. الحساب والاختيار هنا لا في الواجهة. */
  profitExplanation: ProfitExplanationSentence[] | null;
  /** ش2: عدد أيام الفترة السابقة التي قورنت («أول N يوماً») — null بلا شرح. */
  profitExplanationDays: number | null;
  /** ر4: الربح المتراكم يوماً بيوم — آخر نقطة تساوي صافي الربح المعروض؛
   *  يوم بلا حركة يكرر قيمة اليوم قبله ولا نقاط لأيام لم تأتِ؛ «منذ
   *  البداية»: نقطة لكل نهاية شهر وآخرها اليوم وبلا خط سابق. */
  cumulativeProfit: {
    current: CumulativeProfitPoint[];
    previous: CumulativeProfitPoint[] | null;
  };
  /** ر6: المصروف اليومي (÷ الأيام التي مضت من الفترة؛ «منذ البداية» من
   *  أول يوم في المشروع) ومعدل الطلب (قيمة الطلبات غير الملغاة ذات سعر
   *  حسب registeredOn داخل الفترة ÷ عددها؛ بلا طلبات: المعدل فارغ). */
  dailyFigures: {
    expense: { totalFils: number; days: number; perDayFils: number };
    orderAverage: { totalFils: number; count: number; averageFils: number | null };
  };
  /** ر7: عدد الطلبات لكل حالة قائمة — لكل المشروع لا للفترة المختارة،
   *  بشرط الظهور نفسه في التقويم (المجموع = الظاهرة غير الملغاة). */
  standingOrders: {
    scheduled: number;
    overdue: number;
    deliveredUnpaid: number;
    completed: number;
  };
  /** ر8: أربع نسب مع بسطها ومقامها (القسمة تطابقهما؛ بالمئة ×100) —
   *  المقام صفر: النسبة فارغة لا صفر ولا خطأ. */
  orderRatios: {
    delivery: CountRatio;
    onTime: CountRatio;
    payment: FilsRatio;
    collection: FilsRatio;
  };
}

/** ق5/ر5: مبيعات يوم واحد بالفلس — بتعريف salesFils نفسه. */
export interface SalesDayFils {
  date: string;
  fils: number;
}

/** ر3: رقم مقارن — الحالي والسابق ونسبة التغير بالمئة ×100 (فارغة حين
 * السابق صفر أو سالب — لا معنى لنسبة تغير على أساس سالب). */
export interface ComparedFigure {
  currentFils: number;
  previousFils: number;
  changePercentCenti: number | null;
}

/** ر4: نقطة تراكمية — التاريخ وصافي الربح المتراكم حتى نهايته. */
export interface CumulativeProfitPoint {
  date: string;
  netProfitFils: number;
}

/** ر8: نسبة بعددها — بسط ومقام ونسبة بالمئة ×100. */
export interface CountRatio {
  numerator: number;
  denominator: number;
  ratioPercentCenti: number | null;
}

/** ر8: نسبة مالية — كالعددية لكن بالفلس. */
export interface FilsRatio {
  numeratorFils: number;
  denominatorFils: number;
  ratioPercentCenti: number | null;
}

export interface TopSellerEntry {
  productId: string;
  name: string;
  valueFils: number;
  quantityMilli: number;
  costKnown: boolean;
  profitFils: number;
  /** مع3: السطر بلا سعر ما لم يكن وحده لا يدخل «الأعلى ربحاً» — حصة
   * صفر وحقيقة «لا شيء نُسب إليه»، فلا يظهر في القائمة أصلاً. */
  profitEligible: boolean;
  /** M5.4: وحدة العرض الحالية للمنتج (سطر واحد للمنتج — آخر سطر مقروء). */
  unitLabel: string | null;
}

/** مع3 (أمر المالك 27/12/2026 — «الأعلى مبيعاً» و«الأعلى ربحاً» يحسبان الخصم
 * والمرتجع): قيمة المنتج = حصته من صافي إيراد الطلب الفعّال (REV بعد
 * التصحيح والمرتجع — accountRefSum للمجموعة)، موزعاً على كل سطور الطلب
 * (ومنها السطور بلا منتج) بنسبة سعر السطر × الكمية، وفرق التقريب على آخر
 * سطر — كان يحسب سعر السطر × الكمية متجاهلاً السعر النهائي (الخصم) ويستبعد
 * الطلب كله عند أي مرتجع فعّال. طلب صافي إيراده صفر أو أقل لا يدخل (المرتجع
 * الكامل يصافره فلا يظهر). سطر بلا سعر: إن كان وحده يأخذ كل الإيراد، وإلا
 * يبقى صفراً ولا يدخل في «الأعلى ربحاً». التكلفة تبقى كاملة (لا تُنسب بنسبة
 * الخصم). لا تغيير في أي رصيد ولا في صافي الربح — هذا تجميع قراءة وحده. */
export function topProductEntries(
  s: Snapshot,
  range: PeriodRange,
  saleFilter?: (sale: SaleRow) => boolean,
): TopSellerEntry[] {
  const byProduct = new Map<string, TopSellerEntry>();
  for (const sale of s.sales) {
    const delivered = deliveredOn(s, sale.id);
    if (delivered === null || delivered < range.from || delivered > range.to) continue;
    /* أ2: تقسيم أرقام «اسأل مايكرو» بمنتج داخل تصفية (عميل واحد) — التوزيع
     * نفسه بلا صيغة ثانية. */
    if (saleFilter !== undefined && !saleFilter(sale)) continue;
    /* صافي الإيراد بعد التصحيح والمرتجع — صفر أو أقل لا يدخل. */
    const netRevenue = aggregatesOf(s).accountRefSum.get(`REV|${sale.id}`) ?? 0;
    if (netRevenue <= 0) continue;
    const lines = s.indexes.saleLinesBySale.get(sale.id) ?? [];
    if (lines.length === 0) continue;
    /* أوزان التوزيع: سعر السطر × الكمية — السطر بلا سعر وزنه صفر. */
    const weights = lines.map(line =>
      line.unit_price_minor === null ? 0 : mulFilsByQuantityMilli(line.unit_price_minor, line.quantity_milli),
    );
    const totalWeight = weights.reduce((total, weight) => total + weight, 0);
    const shares = new Array<number>(lines.length).fill(0);
    if (totalWeight === 0) {
      /* كل السطور بلا سعر: السطر الوحد يأخذ كل الإيراد، وما تعدد بقي صفراً
       * — لا نعرف من أين جاء فلا نلفقه على منتج. */
      if (lines.length === 1) shares[0] = netRevenue;
    } else {
      /* أرضية متسلسلة بBigInt (نمط المجال — لا فائض صامت): مجموع الحصص
       * يساوي صافي إيراد الطلب حرفياً وفرق التقريب على آخر سطر. */
      const bigRevenue = BigInt(netRevenue);
      const bigTotal = BigInt(totalWeight);
      let cumulative = 0n;
      let floorBefore = 0n;
      for (let index = 0; index < lines.length - 1; index++) {
        cumulative += BigInt(weights[index]!);
        const floorNow = (bigRevenue * cumulative) / bigTotal;
        shares[index] = Number(floorNow - floorBefore);
        floorBefore = floorNow;
      }
      shares[lines.length - 1] = netRevenue - Number(floorBefore);
    }
    for (const [index, line] of lines.entries()) {
      if (line.product_id === null) continue;
      const share = shares[index]!;
      /* مع3: السطر بلا سعر ما لم يكن وحده (وقد أخذ كل الإيراد) لا يدخل
       * «الأعلى ربحاً» — نصيبه صفر فلا يجر خسارة وهمية على تكلفتته ولا ربحاً
       * ملفقاً، ومنتج له سطور مسعرة أخرى يبقى مؤهلاً بها. */
      const entersProfit = line.unit_price_minor !== null || lines.length === 1;
      const entry = byProduct.get(line.product_id) ?? {
        productId: line.product_id,
        name: line.description,
        valueFils: 0,
        quantityMilli: 0,
        costKnown: true,
        profitFils: 0,
        profitEligible: entersProfit,
        unitLabel: line.unit_label,
      };
      entry.valueFils += share;
      entry.quantityMilli += line.quantity_milli;
      /* التكلفة كاملة لا تُقسم بنسبة الخصم. */
      if (line.unit_cost_minor !== null) {
        if (entersProfit) {
          entry.profitFils += share - mulFilsByQuantityMilli(line.unit_cost_minor, line.quantity_milli);
        }
      } else {
        entry.costKnown = false;
      }
      if (entersProfit) entry.profitEligible = true;
      /* آخر سطر مقروء يحمل وحدة العرض الحالية (الوحدة عرض لا رقم — أي سطر
       * صالح؛ اتحاد الأسطر لوحدات مختلفة غير وارد عمليًا لمنتج واحد). */
      if (line.unit_label !== null) entry.unitLabel = line.unit_label;
      byProduct.set(line.product_id, entry);
    }
  }
  return [...byProduct.values()];
}

/** The period's expenses per category (§8.2), the biggest (§8, ties by
 * descending amount then category ascending — binding interpretation 5). */
function expenseCategories(
  s: Snapshot,
  range: PeriodRange,
): {
  byCategory: Array<{ category: string; fils: number; text: string }>;
  biggest: { category: string; fils: number; text: string } | null;
} {
  const sums = new Map<string, number>();
  for (const entry of aggregatesOf(s).cube.get("EXP") ?? []) {
    if (!inPeriod(entry, range)) continue;
    sums.set(entry.category, (sums.get(entry.category) ?? 0) + entry.delta);
  }
  const byCategory = [...sums.entries()]
    .map(([category, fils]) => ({ category, fils, text: moneyFigure(fils).text }))
    .sort((a, b) => a.category.localeCompare(b.category));
  const biggest =
    byCategory.length === 0
      ? null
      : [...byCategory].sort((a, b) => b.fils - a.fils || a.category.localeCompare(b.category))[0]!;
  return { byCategory, biggest };
}

/** The per-sale derived values (§8.2/§6): status, prepayment, net sale
 * revenue, expected profit, «المبلغ كاملاً» and the paid indicator. */
function salesListRows(
  s: Snapshot,
  today: string,
  lineFigures: Array<{ line: LineRow; outstanding: number }>,
): ManageFiguresResponse["salesList"] {
  /* M-21 (أمر المالك 27/12/2026): متبقي كل طلب وسطوره من فهارس بمرور
   * واحد — كان كل طلب يعيد فحص كل السطور وكل القيود؛ بلا تغيير قاعدة. */
  const remainderOutstandingBySale = new Map<string, number>();
  for (const l of lineFigures) {
    /* سطور بلا طلب (السوابق) ليست sale_remainder أصلاً — وبلا طلب لا
     * مفتاح: كما كان المقارنة بsale.id لا تطابقها أبداً. */
    if (l.line.kind !== "sale_remainder" || l.line.sale_id === null) continue;
    const key = l.line.sale_id;
    remainderOutstandingBySale.set(
      key,
      (remainderOutstandingBySale.get(key) ?? 0) + Math.max(l.outstanding, 0),
    );
  }
  return s.sales.map(sale => {
    const delivered = deliveredOn(s, sale.id);
    /* #2 (المرحلة 2-ب): المتبقي = مجموع متبقي كل سطور sale_remainder
     * للطلب — بعد التراجع وإعادة التسليم عدة سطور (سطر لكل تسليم) وسطر
     * التسليم الملغى صفر بمقلوبه؛ كان إيجاد أول سطر وحده يخفي باقي
     * السطور فيظهر الطلب «مدفوعاً» وله دين حي. */
    const remainderOutstanding = remainderOutstandingBySale.get(sale.id) ?? 0;
    const prepay = Math.max(s.indexes.accountRefSum.get(`PRE|${sale.id}`) ?? 0, 0);
    const finalPrice = sale.final_price_minor === null ? null : Number(sale.final_price_minor);
    const netSaleRevenue = s.indexes.accountRefSum.get(`REV|${sale.id}`) ?? 0;
    const saleLineRowsOf = s.indexes.saleLinesBySale.get(sale.id) ?? [];
    const lines = saleLineRowsOf.map(l => ({
      quantityMilli: l.quantity_milli,
      unitCostFils: l.unit_cost_minor,
    }));
    const lineTitles = saleLineRowsOf.map(l => ({
      description: String(l.description),
      quantityMilli: Number(l.quantity_milli),
    }));
    const expected = expectedProfitFils(
      /* ت3 (أمر المالك 28/12/2026 — live-trial-round1): الطلب المسلَّم
       * يُحسب ربحه من صافي إيراده الفعّال (REV بعد المرتجع والشطب) لا من
       * finalPrice الخام، والتكلفة كاملة — الصافي صفر أو أقل يخفي السطر
       * (null، قاعدة «الأعلى ربحاً» نفسها في topProductEntries/مع3)؛
       * غير المسلَّم يبقى من finalPrice كما كان. */
      delivered === null ? finalPrice : netSaleRevenue > 0 ? netSaleRevenue : null,
      lines,
      saleDeliveryCostFils(s, sale.id),
      mulFilsByQuantityMilli,
    );
    const status = saleStatus(s, sale, delivered, remainderOutstanding, today);
    const paid =
      delivered === null
        ? { paidFils: prepay, ofFils: finalPrice }
        : { paidFils: netSaleRevenue - remainderOutstanding, ofFils: netSaleRevenue };
    return {
      id: sale.id,
      orderNo: sale.order_no === null ? null : Number(sale.order_no),
      plannedTimeMinutes: sale.planned_time_minutes === null ? null : Number(sale.planned_time_minutes),
      plannedDurationMinutes:
        sale.planned_duration_minutes === null ? null : Number(sale.planned_duration_minutes),
      status,
      customerName: sale.customer_name,
      title: sale.title,
      titleText: saleTitleText(sale.title, lineTitles),
      registeredOn: sale.registered_on,
      plannedDeliveryOn: sale.planned_delivery_on,
      deliveredOn: delivered,
      tracked: sale.tracked,
      hiddenFromTracker: sale.hidden_from_tracker,
      finalPriceFils: finalPrice,
      prepaymentFils: prepay,
      netSaleRevenueFils: netSaleRevenue,
      expectedProfitFils: expected,
      fullAmountFils: finalPrice === null ? null : finalPrice - prepay,
      paid,
    };
  });
}

/** §8.2 (M3.2, T48): the «مشروعي الآن» open-sales list — every sale not
 * delivered and not cancelled, by planned date then registered date,
 * REGARDLESS of the tracker flags (a tracked = false sale shows here the
 * same as a tracked one). */
function openSalesRows(rows: ManageFiguresResponse["salesList"]): ManageFiguresResponse["openSales"] {
  // §8.2: every sale not delivered and not cancelled, by planned date —
  // the tracker flags do NOT filter this list (T48), they only mark rows.
  return rows
    .filter(r => r.deliveredOn === null && r.status !== "cancelled")
    .sort(
      (a, b) =>
        a.plannedDeliveryOn.localeCompare(b.plannedDeliveryOn) ||
        a.registeredOn.localeCompare(b.registeredOn) ||
        a.id.localeCompare(b.id),
    )
    .map(r => ({
      id: r.id,
      status: r.status,
      customerName: r.customerName,
      title: r.title,
      titleText: r.titleText,
      plannedDeliveryOn: r.plannedDeliveryOn,
      tracked: r.tracked,
      hiddenFromTracker: r.hiddenFromTracker,
      finalPriceFils: r.finalPriceFils,
      prepaymentFils: r.prepaymentFils,
      fullAmountFils: r.fullAmountFils,
    }));
}

/** Compute every §8/§8.2 figure of one project for one period — the four
 * period kinds are calls of the base calculation with their own bounds. */
/** أمر حدود الخطة المجانية (البند 3، «أرسل أقل»): الشاشات التي لا تقرأ
 * قوائم الأرقام (كل طلب وكل سطر دين — ميغابايتات على مشروع كبير) تطلب
 * `lists: false` فتعود القوائم الثلاث فارغة وبقية الأرقام كاملة؛ الأرقام
 * كلها تُحسب كما كانت (القوائم تدخل في مجموعات الطلبات القائمة ونسبها). */
export interface FiguresOptions {
  lists?: boolean;
}

export async function computeManageFigures(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  periodKind: FigurePeriodKind = "month",
  options: FiguresOptions = {},
): Promise<ManageFiguresResponse> {
  return computeManageFiguresInRange(sql, projectId, today, periodRangeOf(periodKind, today), options);
}

/** أ1 (أمر «اسأل مايكرو» 31/12/2026): the base calculation over ANY period —
 * two Amman dates (periodRangeOf for the four kinds, rangeOf for the rest).
 * A finished period reads only its own days: the elapsed-days boundaries,
 * the daily averages, the order ratios and the cumulative line all stop at
 * `through` = the period's last day, or today while it is still running. */
export async function computeManageFiguresInRange(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  range: PeriodRange,
  options: FiguresOptions = {},
): Promise<ManageFiguresResponse> {
  const s = await loadFiguresSnapshot(sql, projectId, today);
  return figuresOfSnapshot(s, today, range, options);
}

/** أ2: الحساب نفسه على لقطة محمّلة — قراءة أرقام «اسأل مايكرو» تحمّل
 * اللقطة مرة واحدة وتستدعي هذا لكل فترة (الحالية وسابقتها) بلا استعلام. */
export function figuresOfSnapshot(
  s: Snapshot,
  today: string,
  range: PeriodRange,
  options: FiguresOptions = {},
): ManageFiguresResponse {
  const sinceStart = periodRangeOf("since_start", today);
  const through = range.to < today ? range.to : today;

  // Boxes and balances (§8: unknown opening → unknown display, never partial).
  const activeBoxes = s.boxes.filter(b => b.status === "active");
  const unknownBalance = activeBoxes.some(b => b.opening_status === "unknown");
  const boxes = s.boxes.map(box => {
    if (box.opening_status === "unknown") {
      return {
        id: box.id,
        kind: box.kind,
        status: box.status,
        openingStatus: box.opening_status,
        balanceFils: null,
        balanceLabelKey: "l.unknown_balance" as const,
      };
    }
    const figure = moneyFigure(boxBalanceFils(s, box.id));
    return {
      id: box.id,
      kind: box.kind,
      status: box.status,
      openingStatus: box.opening_status,
      balanceFils: figure.fils,
      text: figure.text,
      textDashboard: figure.textDashboard,
    };
  });
  const activeKnownTotal = activeBoxes
    .filter(b => b.opening_status === "known")
    .reduce((sum, b) => sum + boxBalanceFils(s, b.id), 0);

  // Lines and their outstanding (§8.2) — shared by the aggregates and the
  // per-sale derivations.
  const lineFigures = s.lines.map(line => ({
    line,
    outstanding: lineOutstandingFils(s, line.id, line.direction === "to_me" ? "to_me" : "by_me"),
  }));
  const receivablesFils = lineFigures
    .filter(l => l.line.direction === "to_me")
    .reduce((sum, l) => sum + Math.max(l.outstanding, 0), 0);
  const payablesLinesFils = lineFigures
    .filter(l => l.line.direction === "by_me")
    .reduce((sum, l) => sum + Math.max(l.outstanding, 0), 0);
  const prepaymentsFils = Math.max(sumAccount(s, "PRE"), 0);
  const overdueBefore = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    return new Date(d.getTime() - MANAGE_OVERDUE_RECEIVABLE_DAYS * 86_400_000).toISOString().slice(0, 10);
  })();

  // The period figures (§8).
  const salesFils = sumWhere(s, "REV", isSalesEntry, range);
  const returnsFils = -sumWhere(s, "REV", isReturnEntry, range) + 0;
  const netSalesFils = salesFils - returnsFils;
  const expensesFils = sumAccount(s, "EXP", range);
  const netProfitFils = netSalesFils - expensesFils;
  const equipmentFils = sumWhere(s, "EXP", p => p.category === "equipment", range);
  const withdrawalsFils = sumAccount(s, "OWN_OUT", range);
  const depositsFils = sumAccount(s, "OWN_IN", range);
  const unexplainedFils = sumAccount(s, "UNEXP", range);
  const materialsFils = sumWhere(s, "EXP", p => p.category === "materials_packaging", range);

  // Net worth and its sources (§8, INV-1).
  const netWorthFils =
    sumAccount(s, "BOX") +
    lineFigures.reduce((sum, l) => sum + l.outstanding * (l.line.direction === "to_me" ? 1 : -1), 0) -
    Math.max(sumAccount(s, "PRE"), 0);
  const netProfitSinceStart =
    sumWhere(s, "REV", isSalesEntry, sinceStart) +
    sumWhere(s, "REV", isReturnEntry, sinceStart) -
    sumAccount(s, "EXP", sinceStart);
  /* المصادر (§8): الافتتاح وحده مجهول مع صندوق مجهول (§8.2 — P-33 يعرض
   * «غير معروف حتى المطابقة» على الرصيد الافتتاحي وصافي القيمة فقط، وباقي
   * المصادر تبقى معروفة لأن قيودها كلها محسوبة). */
  const openingFils = unknownBalance ? null : sumAccount(s, "OPEN");
  const ownerDepositsFils = sumAccount(s, "OWN_IN");
  const ownerWithdrawalsFils = sumAccount(s, "OWN_OUT");
  const unexplainedSinceFils = sumAccount(s, "UNEXP");
  const totalFils =
    openingFils === null
      ? null
      : openingFils + ownerDepositsFils - ownerWithdrawalsFils + netProfitSinceStart + unexplainedSinceFils;
  const sources = {
    openingFils,
    openingText: openingFils === null ? null : moneyFigure(openingFils).text,
    ownerDepositsFils,
    ownerDepositsText: moneyFigure(ownerDepositsFils).text,
    ownerWithdrawalsFils,
    ownerWithdrawalsText: moneyFigure(ownerWithdrawalsFils).text,
    netProfitSinceStartFils: netProfitSinceStart,
    netProfitSinceStartText: moneyFigure(netProfitSinceStart).text,
    unexplainedFils: unexplainedSinceFils,
    unexplainedText: moneyFigure(unexplainedSinceFils).text,
    totalFils,
    totalText: totalFils === null ? null : moneyFigure(totalFils).text,
  };

  const salesList = salesListRows(s, today, lineFigures);

  // Top sellers / top profit (§8, binding interpretation 5 for the order).
  const products = topProductEntries(s, range);
  const topSellers = [...products]
    .sort((a, b) => b.valueFils - a.valueFils || a.productId.localeCompare(b.productId))
    .map(e => ({
      productId: e.productId,
      name: e.name,
      valueFils: e.valueFils,
      quantityText: quantityText(e.quantityMilli),
      unitLabel: e.unitLabel,
    }));
  const topProfit = [...products]
    /* مع3: السطر بلا سعر ما لم يكن وحده لا يدخل «الأعلى ربحاً» — وبلا تكلفة
     * معلومة يبقى الربح مجهولاً (كما كان). */
    .filter(e => e.costKnown && e.profitEligible)
    .sort((a, b) => b.profitFils - a.profitFils || a.productId.localeCompare(b.productId))
    .map(e => ({
      productId: e.productId,
      name: e.name,
      profitFils: e.profitFils,
      perUnitText: quantityText(perUnitFils(e.profitFils, e.quantityMilli)),
    }));

  // Expenses by category, the biggest, the materials alert (§8/§8.2).
  const { byCategory, biggest } = expenseCategories(s, range);
  const materialsAlert = netSalesFils > 0 && materialsFils > netSalesFils / 2;

  // The profit bars (§8) with the incomplete marking (§8).
  /* فترة بتاريخين: أعمدة الشهر الذي ينتهي فيه (ما تعرضه شاشة ذلك الشهر). */
  const bars = (
    range.kind === "range"
      ? profitBarsOf("month", range.to, s.firstDate)
      : profitBarsOf(range.kind, today, s.firstDate)
  ).map(bar => {
    const barRange: PeriodRange = { kind: range.kind, from: bar.from, to: bar.to };
    const barSales = sumWhere(s, "REV", isSalesEntry, barRange);
    const barReturns = -sumWhere(s, "REV", isReturnEntry, barRange);
    return {
      label: bar.label,
      from: bar.from,
      to: bar.to,
      netProfitFils: barSales - barReturns - sumAccount(s, "EXP", barRange),
      incomplete: unknownBalance || periodOverlapsIncompleteAbsence(barRange, s.absences),
    };
  });

  const payablesBreakdown = lineFigures
    .filter(l => l.line.direction === "by_me" && l.outstanding > 0)
    .reduce<Map<string, number>>((map, l) => {
      map.set(l.line.kind, (map.get(l.line.kind) ?? 0) + l.outstanding);
      return map;
    }, new Map());

  /* ── أرقام اللوحة الجديدة (ق5 ور3 إلى ر8 — أمر المالك 27/12/2026) ──
   * خرائط يومية بمرور واحد على القيود: مبيعات كل يوم بتعريف salesFils
   * نفسه (تعريف واحد للكل)، ومرتجعاته ومصاريفه — تخدم ق5 ور5 ور4. */
  const salesByDay = new Map<string, number>();
  const returnsByDay = new Map<string, number>();
  const expByDay = new Map<string, number>();
  for (const entry of aggregatesOf(s).cube.get("REV") ?? []) {
    if (
      entry.revKind === "delivery" ||
      entry.revKind === "kept_prepayment" ||
      entry.revKind === "overpayment"
    ) {
      salesByDay.set(entry.effective_on, (salesByDay.get(entry.effective_on) ?? 0) + entry.delta);
    } else if (entry.revKind === "return" || entry.revKind === "write_off") {
      returnsByDay.set(entry.effective_on, (returnsByDay.get(entry.effective_on) ?? 0) - entry.delta);
    }
  }
  for (const entry of aggregatesOf(s).cube.get("EXP") ?? []) {
    expByDay.set(entry.effective_on, (expByDay.get(entry.effective_on) ?? 0) + entry.delta);
  }

  /* ق5: اليوم وأمس — بتعريف المبيعات نفسه؛ تاريخ الفعالية كُتب بتوقيت
   * عمّان فاليوم الجديد يبدأ من منتصف الليل بعمّان. */
  const yesterdayOfToday = localDatePlusDays(today, -1);
  const todaySalesFils = salesByDay.get(today) ?? 0;
  const yesterdaySalesFils = yesterdayOfToday === null ? 0 : (salesByDay.get(yesterdayOfToday) ?? 0);

  /* ر5: آخر 7 أيام (آخرها اليوم) والسبعة التي قبلها. */
  const salesLast7Days: SalesDayFils[] = [];
  const salesPrevious7Days: SalesDayFils[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const date = localDatePlusDays(today, -i) ?? today;
    salesLast7Days.push({ date, fils: salesByDay.get(date) ?? 0 });
  }
  for (let i = 13; i >= 7; i -= 1) {
    const date = localDatePlusDays(today, -i) ?? today;
    salesPrevious7Days.push({ date, fils: salesByDay.get(date) ?? 0 });
  }

  /* ر3 (القرار 16): الفترة السابقة — من أولها بعدد الأيام التي مضت من
   * الحالية؛ «منذ البداية» بلا مقارنة، ومشروع بدأ بعد أولها: فارغة. */
  const previousRange = previousRangeOf(range, today);
  /* أرقام الفترة السابقة تُحسب مرة واحدة — لر3 ولش1 (سبب تغيّر الربح):
   * القيم والمعادلات كما كانت حرفياً، والمكان وحده تغيّر. */
  const previousFigures = (() => {
    if (previousRange === null || s.firstDate > previousRange.from) return null;
    const salesFils = sumWhere(s, "REV", isSalesEntry, previousRange);
    const returnsFils = -sumWhere(s, "REV", isReturnEntry, previousRange) + 0;
    const expensesFils = sumAccount(s, "EXP", previousRange);
    return {
      salesFils,
      returnsFils,
      expensesFils,
      expensesByCategory: expenseCategories(s, previousRange).byCategory,
    };
  })();
  const periodComparison = (() => {
    if (previousFigures === null) return null;
    const prevSales = previousFigures.salesFils;
    const prevReturns = previousFigures.returnsFils;
    const prevExpenses = previousFigures.expensesFils;
    const prevNetSales = prevSales - prevReturns;
    const prevNetProfit = prevNetSales - prevExpenses;
    const compare = (current: number, previous: number): ComparedFigure => ({
      currentFils: current,
      previousFils: previous,
      changePercentCenti: previous <= 0 ? null : percentCentiOf(current - previous, previous),
    });
    const prevByCategoryList = previousFigures.expensesByCategory;
    const currentByCategory = new Map(byCategory.map(c => [c.category, c.fils]));
    const previousByCategory = new Map(prevByCategoryList.map(c => [c.category, c.fils]));
    const categories = [...new Set([...currentByCategory.keys(), ...previousByCategory.keys()])].sort(
      (a, b) => a.localeCompare(b),
    );
    return {
      netProfit: compare(netProfitFils, prevNetProfit),
      income: compare(netSalesFils, prevNetSales),
      expenses: compare(expensesFils, prevExpenses),
      sales: compare(salesFils, prevSales),
      expensesByCategory: categories.map(category => ({
        category,
        ...compare(currentByCategory.get(category) ?? 0, previousByCategory.get(category) ?? 0),
      })),
    };
  })();

  /* ش1 (أمر المالك 31/12/2026 — سبب تغيّر الربح): الحساب والاختيار في الخادم
   * بالفلس الصحيح بلا تقريب، والدالة النقية تملك القواعد؛ null بلا مقارنة أو
   * بفترة بلا مبيعات ولا مصاريف ولا مرتجعات أو بغياب غير مكتمل في إحدى
   * الفترتين — ورصيد افتتاحي مجهول وحده لا يمنع (لا يغيّر الربح). المبلغ
   * نص الخادم بتنسيق قائمة الدخل (moneyFigure)، والتصنيف مفتاح يُستوفى في
   * الواجهة من الكتالوج كما في صفوف المصاريف. */
  const profitExplanation =
    previousFigures === null
      ? null
      : profitExplanationOf({
          current: { salesFils, returnsFils, expensesFils, expensesByCategory: byCategory },
          previous: previousFigures,
          incompleteAbsence:
            periodOverlapsIncompleteAbsence(range, s.absences) ||
            (previousRange === null ? false : periodOverlapsIncompleteAbsence(previousRange, s.absences)),
          formatAmount: fils => moneyFigure(fils).text,
        });
  /* ش2: أيام الفترة السابقة الفعلية — لسطر «المقارنة بأول N …». */
  const profitExplanationDays =
    profitExplanation === null || previousRange === null
      ? null
      : daysInclusive(previousRange.from, previousRange.to);

  /* ر4: الربح المتراكم — يوم بلا حركة يكرر قيمة اليوم قبله، ولا نقاط
   * لأيام لم تأتِ؛ الإلغاء بقيده المعكوس بتاريخه الأصلي يعدّل النقاط من
   * يومها. «منذ البداية»: نقطة لكل نهاية شهر وآخرها اليوم وبلا خط سابق. */
  const dayNetProfit = (date: string): number =>
    (salesByDay.get(date) ?? 0) - (returnsByDay.get(date) ?? 0) - (expByDay.get(date) ?? 0);
  const cumulativeThrough = (from: string, to: string): CumulativeProfitPoint[] => {
    const points: CumulativeProfitPoint[] = [];
    let running = 0;
    for (let date = from; date <= to; date = localDatePlusDays(date, 1) ?? date) {
      running += dayNetProfit(date);
      points.push({ date, netProfitFils: running });
    }
    return points;
  };
  const cumulativeProfit = (() => {
    if (range.kind === "since_start") {
      /* المشي بالمؤشر شهراً شهراً حتى اليوم: كل شهر يُطوى يوماً بيوم حتى
       * نهايته (أو اليوم إن كان شهر اليوم) فنقطة واحدة، ثم قفزة لأول
       * الشهر التالي — والدوران على المؤشر لا على مقارنة نصية للشهر،
       * فمؤشر تجاوز اليوم وبقي في شهره كان يبقى للأبد (لا نهاية بعده). */
      const points: CumulativeProfitPoint[] = [];
      let running = 0;
      let cursor = s.firstDate;
      while (cursor <= today) {
        const monthEnd = localDateMonthEnd(cursor.slice(0, 7)) ?? today;
        const through = monthEnd > today ? today : monthEnd;
        for (let date = cursor; date <= through; date = localDatePlusDays(date, 1) ?? date) {
          running += dayNetProfit(date);
        }
        points.push({ date: through, netProfitFils: running });
        const next = localDatePlusDays(through, 1);
        if (next === null || next > today) break;
        cursor = next;
      }
      return { current: points, previous: null };
    }
    return {
      current: cumulativeThrough(range.from, through),
      previous:
        previousRange === null || s.firstDate > previousRange.from
          ? null
          : cumulativeThrough(previousRange.from, previousRange.to),
    };
  })();

  /* ر6: المصروف اليومي ومعدل الطلب — القسمة بdivFils (تقريب نصف أعلى). */
  const dailyFigures = (() => {
    const from = range.kind === "since_start" ? s.firstDate : range.from;
    const days = Math.max(daysInclusive(from, through), 1);
    const orderFrom = range.kind === "since_start" ? s.firstDate : range.from;
    const periodOrders = s.sales.filter(
      sale =>
        sale.registered_on >= orderFrom &&
        sale.registered_on <= range.to &&
        sale.cancelled_on === null &&
        sale.final_price_minor !== null,
    );
    const ordersTotalFils = periodOrders.reduce((sum, sale) => sum + Number(sale.final_price_minor), 0);
    return {
      expense: {
        totalFils: expensesFils,
        days,
        perDayFils: divFils(expensesFils, days),
      },
      orderAverage: {
        totalFils: ordersTotalFils,
        count: periodOrders.length,
        averageFils: periodOrders.length === 0 ? null : divFils(ordersTotalFils, periodOrders.length),
      },
    };
  })();

  /* ر7: حالات الطلبات القائمة لكل المشروع — بشرط الظهور نفسه في التقويم
   * (الدالة المشتركة)؛ المجموع = الظاهرة غير الملغاة في «الطلبات». */
  const standingOrders = {
    scheduled: 0,
    overdue: 0,
    deliveredUnpaid: 0,
    completed: 0,
  };
  for (const row of salesList) {
    if (row.status === "cancelled" || !isVisibleTrackerSale(row)) continue;
    if (row.status === "scheduled") standingOrders.scheduled += 1;
    else if (row.status === "overdue") standingOrders.overdue += 1;
    else if (row.status === "delivered_unpaid") standingOrders.deliveredUnpaid += 1;
    else if (row.status === "completed") standingOrders.completed += 1;
  }

  /* ر8 (القرار 16): التسليم (الموعَد داخل الفترة وحتى اليوم ÷ المسلَّم
   * منها) وبالموعد (المسلَّم داخل الفترة ÷ ما سلُّم في موعده أو قبله)
   * ونسبتا المال من العمليات الفعّالة OP-PAY وOP-COLLECT وOP-PREPAYMENT
   * (أثرها الصندوقي بتاريخها الفعلي) والباقي الآن من سطور الرصيد. */
  const orderRatios = (() => {
    const dueOrders = salesList.filter(
      r => r.status !== "cancelled" && r.plannedDeliveryOn >= range.from && r.plannedDeliveryOn <= through,
    );
    const deliveredOfDue = dueOrders.filter(r => r.deliveredOn !== null);
    const deliveredInPeriod = salesList.filter(
      r =>
        r.status !== "cancelled" &&
        r.deliveredOn !== null &&
        r.deliveredOn >= range.from &&
        r.deliveredOn <= through,
    );
    const onTimeOfDelivered = deliveredInPeriod.filter(
      r => r.deliveredOn !== null && r.deliveredOn <= r.plannedDeliveryOn,
    );
    const opsBoxFils = new Map<string, number>();
    /* النسخة الحالية وحدها لكل عملية: قيد فعّال غير معكوس (is_active)
     * وليس مرآة عكس Q20 — التصحيح (OP-CORRECT) يكتب مراياه المعكوسة
     * وإعادة النشر تحت عملية واحدة بنوع العملية الأصلية نفسه
     * (correct.ts يأخذ kind من subPlan)، فمرايا Q20 الفعّالة بلا هذا
     * الشرط تلغي إعادة النشر ويعود السداد مصفّراً؛ والإلغاء مراياه
     * تحت OP-CANCEL-OPERATION فلا تدخل أصلاً. المجموع المسبق
     * `liveBox` يحمل الشرط نفسه (isLiveBoxPosting) مفتاحه نوع العملية
     * واليوم. */
    for (const [key, delta] of aggregatesOf(s).liveBox) {
      const separator = key.lastIndexOf("|");
      const day = key.slice(separator + 1);
      if (!inPeriod({ effective_on: day }, range)) continue;
      const kind = key.slice(0, separator);
      opsBoxFils.set(kind, (opsBoxFils.get(kind) ?? 0) + delta);
    }
    /* ‎+0 بالنمط المتبع: سالب الصفر ليس صفراً في toEqual والمقام الفارغ
     * يظهر بسطه صفراً صريحاً (ر8 — مقام صفر: النسبة فارغة). */
    const paidOfDebts = -(opsBoxFils.get("OP-PAY") ?? 0) + 0;
    const collectedWithPrepayments =
      (opsBoxFils.get("OP-COLLECT") ?? 0) + (opsBoxFils.get("OP-PREPAYMENT") ?? 0);
    return {
      delivery: {
        numerator: deliveredOfDue.length,
        denominator: dueOrders.length,
        ratioPercentCenti: percentCentiOf(deliveredOfDue.length, dueOrders.length),
      },
      onTime: {
        numerator: onTimeOfDelivered.length,
        denominator: deliveredInPeriod.length,
        ratioPercentCenti: percentCentiOf(onTimeOfDelivered.length, deliveredInPeriod.length),
      },
      payment: {
        numeratorFils: paidOfDebts,
        denominatorFils: paidOfDebts + payablesLinesFils,
        ratioPercentCenti: percentCentiOf(paidOfDebts, paidOfDebts + payablesLinesFils),
      },
      collection: {
        numeratorFils: collectedWithPrepayments,
        denominatorFils: collectedWithPrepayments + receivablesFils,
        ratioPercentCenti: percentCentiOf(
          collectedWithPrepayments,
          collectedWithPrepayments + receivablesFils,
        ),
      },
    };
  })();

  return {
    period: {
      kind: range.kind,
      from: range.kind === "since_start" ? s.firstDate : range.from,
      to: range.to,
      label: periodLabel(range),
      labelText: periodLabel(range),
    },
    boxes,
    totalBalance: unknownBalance ? unknown() : moneyFigure(activeKnownTotal),
    receivables: moneyFigure(receivablesFils),
    payables: moneyFigure(payablesLinesFils + prepaymentsFils),
    payablesPrepayments: moneyFigure(prepaymentsFils),
    whatYouHave: unknownBalance ? unknown() : moneyFigure(sumAccount(s, "BOX") + receivablesFils),
    whatYouOwe: moneyFigure(payablesLinesFils + prepaymentsFils),
    whatYouOweBreakdown: [...payablesBreakdown.entries()]
      .map(([kind, fils]) => ({ kind, fils, text: moneyFigure(fils).text }))
      .sort((a, b) => a.kind.localeCompare(b.kind)),
    sales: moneyFigure(salesFils),
    returnsAndDiscounts: moneyFigure(returnsFils),
    netSales: moneyFigure(netSalesFils),
    expenses: moneyFigure(expensesFils),
    netProfit: moneyFigure(netProfitFils),
    equipment: moneyFigure(equipmentFils),
    personalWithdrawals: moneyFigure(withdrawalsFils),
    ownerDeposits: moneyFigure(depositsFils),
    perTenRatio: perTenRatio(netProfitFils, netSalesFils),
    biggestExpense: biggest,
    expensesByCategory: byCategory,
    materialsAlert,
    unexplained: {
      fils: unexplainedFils,
      shown: unexplainedFils !== 0,
      text: moneyFigure(unexplainedFils).text,
    },
    netWorth: unknownBalance ? unknown() : moneyFigure(netWorthFils),
    netWorthSources: sources,
    overdueReceivables: lineFigures
      .filter(l => l.line.direction === "to_me" && l.outstanding > 0 && l.line.origin_on <= overdueBefore)
      .map(l => ({
        lineId: l.line.id,
        counterpartyName: l.line.resolved_name,
        outstandingFils: l.outstanding,
        originOn: l.line.origin_on,
        text: moneyFigure(l.outstanding).text,
      })),
    balanceLines:
      options.lists === false
        ? []
        : lineFigures.map(l => ({
            id: l.line.id,
            direction: l.line.direction,
            kind: l.line.kind,
            counterpartyName: l.line.resolved_name,
            originOn: l.line.origin_on,
            outstandingFils: l.outstanding,
            overdue: l.line.direction === "to_me" && l.outstanding > 0 && l.line.origin_on <= overdueBefore,
            text: moneyFigure(l.outstanding).text,
            saleId: l.line.sale_id,
          })),
    salesList: options.lists === false ? [] : salesList,
    openSales: options.lists === false ? [] : openSalesRows(salesList),
    topSellers,
    topProfit,
    bars,
    flags: {
      newUser: !s.hasNonSetupOperation,
      incompletePeriod: unknownBalance || periodOverlapsIncompleteAbsence(range, s.absences),
      unknownBalance,
    },
    lastBoxKind: s.lastBoxKind,
    todaySalesFils,
    yesterdaySalesFils,
    salesLast7Days,
    salesPrevious7Days,
    periodComparison,
    profitExplanation,
    profitExplanationDays,
    cumulativeProfit,
    dailyFigures,
    standingOrders,
    orderRatios,
  };
}
