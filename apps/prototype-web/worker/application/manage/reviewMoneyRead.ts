/**
 * أمر «راجع فلوسك» 29/12/2026 — ر1 (القراءة الواحدة): قراءة واحدة تجمع
 * ما هو مفتوح للشاشة الجديدة /manage/review — اسم ومدخل واحد لما هو
 * موجود، بلا محرك جديد ولا نوع قيد جديد (المرجع §3.1).
 *
 * المصادر كلها من وحدات القراءة القائمة (D-5 — موديول القراءة الواحد):
 *  - الطلبات الفائتة: شرط overdue نفسه الذي تستعمله ReturnOrdersPage
 *    اليوم (status === "overdue" من readSaleRows — نفس اشتقاق §6).
 *  - الدفعات الفائتة: من readPaymentDates نفسها (bucket = "overdue"
 *    وoverdueScheduleGroups) — كل موعد بطاقة واحدة: دفعة مفردة، أو
 *    مجموعة إن فاتت دفعتان فأكثر (§2.6: سؤال واحد مجمّع)، ودين «عليك»
 *    له تاريخ فات تاريخه بطاقة «دين له تاريخ فات» (§2.2). المجموع من
 *    هنا لا من الواجهة.
 *  - الديون المفتوحة بالجهتين: بعد انقطاع (absence_event مفتوح) فقط،
 *    كما في ReturnBalancesPage — ودين ظهر في الدفعات لا يتكرر هنا.
 *  - «آخر مراجعة»: آخر مطابقة محفوظة (performed_on) من سجل §3.10.
 *
 * Posture: قراءة صرفة — لا كتابة في القراءات أبداً؛ المبالغ كلها من
 * وحدة القراءة الواحد (computeManageFigures عبر الوحدات المستعارة)
 * ونصوصها من المنسّق نفسه (R-23: لا حساب في الواجهة).
 */
import type postgres from "postgres";
import { readSaleRows } from "./saleRows.js";
import { readPaymentDates } from "./paymentDatesRead.js";
import { computeManageFigures, moneyFigure } from "./readModel.js";

/** بطاقة طلب فات موعده (الخطوة 1) — حقول عرض الصف كما في P-12 اليوم. */
export interface ReviewMoneyOrderCard {
  saleId: string;
  customerName: string | null;
  titleText: string;
  firstLineDescription: string;
  plannedDeliveryOn: string;
  /** F5: نصا «المدفوع…» بالصيغتين جاهزان من الخادم كما في صف C-09. */
  paidTextReport: string;
  ofTextReport: string | null;
  paidTextDashboard: string;
  ofTextDashboard: string | null;
}

/** بطاقة دفعة فات موعدها (الخطوة 2) — بطاقة واحدة لكل موعد (§2.6):
 *  مفردة، أو مجموعة إن فاتت دفعتان فأكثر، أو دين مؤرَّخ فات تاريخه. */
export type ReviewMoneyPaymentCard =
  | {
      kind: "single";
      scheduleId: string;
      name: string;
      category: string;
      dueOn: string;
      amountFils: number;
      amountText: string;
    }
  | {
      kind: "group";
      scheduleId: string;
      name: string;
      category: string;
      missedCount: number;
      missed: Array<{ dueOn: string; amountFils: number; amountText: string }>;
      /** المجموع من هنا (لا حساب في الواجهة) — لعرضه عند «دفعتها كلها». */
      totalFils: number;
      totalText: string;
    }
  | {
      kind: "dated_debt";
      lineId: string;
      name: string;
      debtKind: string;
      dueOn: string;
      amountFils: number;
      amountText: string;
    };

/** بطاقة دين مفتوح (الخطوة 3) — كما في ReturnBalancesPage. */
export interface ReviewMoneyDebtCard {
  lineId: string;
  direction: "to_me" | "by_me";
  kind: string;
  counterpartyName: string | null;
  originOn: string;
  outstandingFils: number;
  outstandingText: string;
}

/** جواب المسار — شكل الوسم المؤرشف (archive/review-money-deferred-20261226)
 *  مركّباً بطاقاتٍ (كل موعد بطاقة واحدة بترتيب الأمر، والمجاميع من هنا). */
export interface ReviewMoneyResponse {
  today: string;
  /** هوية المشروع — مفتاح تخزين جلسة إجابات هذه المراجعة (ر4). */
  projectId: string;
  /** آخر مطابقة محفوظة (ISO) — رأس «آخر مراجعة {التاريخ}»؛ null قبل أول واحدة. */
  lastReviewOn: string | null;
  openAbsence: { startedOn: string; endedOn: string; daysSinceLastRecord: number } | null;
  overdueOrders: { shown: boolean; count: number; orders: ReviewMoneyOrderCard[] };
  overduePayments: { shown: boolean; count: number; cards: ReviewMoneyPaymentCard[] };
  openDebts: { shown: boolean; count: number; debts: ReviewMoneyDebtCard[] };
  /** الخطوة الأخيرة دائماً: الصناديق الفعالة (اختيار الصندوق في الإجابات)
   *  وآخر صندوق استُعمل (C-02) — العدّ نفسه صفحة /manage/reconcile القائمة. */
  countCash: {
    shown: true;
    boxes: Array<{ kind: "cash" | "account" }>;
    lastBoxKind: "cash" | "account" | null;
  };
}

/** فرق الأيام الصحيح بين تاريخَي ISO محليين — كما في projectState (§7.2-1). */
function daysBetween(fromOn: string, toOn: string): number {
  const fromDate = new Date(`${fromOn}T00:00:00Z`).getTime();
  const toDate = new Date(`${toOn}T00:00:00Z`).getTime();
  return Math.round((toDate - fromDate) / 86_400_000);
}

/** القراءة الواحدة: كل ما هو مفتوح، بعدده وبطاقاته — لا تكتب شيئاً. */
export async function readReviewMoney(
  sql: postgres.Sql,
  projectId: string,
  today: string,
): Promise<ReviewMoneyResponse> {
  /* الانقطاع المفتوح (المفتوح وحده — المكتمل لا بطاقة له) و«آخر مراجعة». */
  const openAbsenceRows = (await sql`
    SELECT started_on::text AS started_on, ended_on::text AS ended_on
    FROM absence_event
    WHERE project_id = ${projectId} AND complete IS NULL
    ORDER BY started_on DESC
    LIMIT 1`) as Array<{ started_on: string; ended_on: string }>;
  const absenceRow = openAbsenceRows[0];
  const openAbsence =
    absenceRow === undefined
      ? null
      : {
          startedOn: String(absenceRow.started_on),
          endedOn: String(absenceRow.ended_on),
          daysSinceLastRecord: daysBetween(String(absenceRow.started_on), today),
        };

  const lastReviewRows = (await sql`
    SELECT performed_on::text AS performed_on
    FROM reconciliation
    WHERE project_id = ${projectId}
    ORDER BY created_at DESC, performed_on DESC
    LIMIT 1`) as Array<{ performed_on: string }>;
  const lastReviewOn = lastReviewRows[0] === undefined ? null : String(lastReviewRows[0]!.performed_on);

  /* الخطوة 1: الطلبات الفائتة — شرط ReturnOrdersPage نفسه (status ===
   * "overdue" من readSaleRows). */
  const saleRows = await readSaleRows(sql, projectId, today);
  const orders = saleRows
    .filter(row => row.status === "overdue")
    .map(row => ({
      saleId: row.id,
      customerName: row.customerName,
      titleText: row.titleText,
      firstLineDescription: row.firstLineDescription,
      plannedDeliveryOn: row.plannedDeliveryOn,
      paidTextReport: row.paidTextReport,
      ofTextReport: row.ofTextReport,
      paidTextDashboard: row.paidTextDashboard,
      ofTextDashboard: row.ofTextDashboard,
    }));

  /* الخطوة 2: الدفعات الفائتة من readPaymentDates نفسها — المواعيد ذات
   * الدفعات الفائتة المتعددة بطاقة مجموعة واحدة (§2.6)، والديون المؤرَّخة
   * الفائتة بطاقة «دين له تاريخ فات». */
  const paymentDates = await readPaymentDates(sql, projectId, today);
  const groupedScheduleIds = new Set(paymentDates.overdueScheduleGroups.map(group => group.scheduleId));
  const cards: ReviewMoneyPaymentCard[] = [];
  for (const group of paymentDates.overdueScheduleGroups) {
    const totalFils = group.missed.reduce((sum, missed) => sum + missed.amountFils, 0);
    cards.push({
      kind: "group",
      scheduleId: group.scheduleId,
      name: group.name,
      category: group.category,
      missedCount: group.missedCount,
      missed: group.missed,
      totalFils,
      totalText: moneyFigure(totalFils).text,
    });
  }
  for (const row of paymentDates.rows) {
    if (row.bucket !== "overdue") continue;
    if (row.source === "schedule") {
      /* عضو مجموعة: بطاقته المجموعة وحدها (كل موعد بطاقة واحدة). */
      if (row.scheduleId === undefined || groupedScheduleIds.has(row.scheduleId)) continue;
      cards.push({
        kind: "single",
        scheduleId: row.scheduleId,
        name: row.name,
        category: row.category ?? "other",
        dueOn: row.dueOn,
        amountFils: row.amountFils,
        amountText: row.amountText,
      });
    } else {
      cards.push({
        kind: "dated_debt",
        lineId: row.lineId ?? "",
        name: row.name,
        debtKind: row.kind ?? "",
        dueOn: row.dueOn,
        amountFils: row.amountFils,
        amountText: row.amountText,
      });
    }
  }
  /* أقدم استحقاق أولاً (أشد فواتاً أولاً) — ترتيب عرض خالص بلا أثر مالي. */
  cards.sort((a, b) => earliestDueOnOf(a).localeCompare(earliestDueOnOf(b)) || a.name.localeCompare(b.name));

  /* الخطوة 3: الديون المفتوحة بالجهتين — بعد انقطاع فقط، كما في
   * ReturnBalancesPage؛ ودين ظهر في الدفعات (مؤرَّخ فات) لا يتكرر هنا. */
  const figures = await computeManageFigures(sql, projectId, today, "month");
  const datedOverdueLineIds = new Set(
    cards.filter(card => card.kind === "dated_debt").map(card => (card as { lineId: string }).lineId),
  );
  const debts =
    openAbsence === null
      ? []
      : figures.balanceLines
          .filter(line => line.outstandingFils > 0 && !datedOverdueLineIds.has(line.id))
          .map(line => ({
            lineId: line.id,
            direction: line.direction === "by_me" ? ("by_me" as const) : ("to_me" as const),
            kind: line.kind,
            counterpartyName: line.counterpartyName,
            originOn: line.originOn,
            outstandingFils: line.outstandingFils,
            outstandingText: line.text,
          }));

  return {
    today,
    projectId,
    lastReviewOn,
    openAbsence,
    overdueOrders: { shown: orders.length > 0, count: orders.length, orders },
    overduePayments: { shown: cards.length > 0, count: cards.length, cards },
    openDebts: { shown: debts.length > 0, count: debts.length, debts },
    countCash: {
      shown: true,
      boxes: figures.boxes
        .filter(box => box.status === "active")
        .map(box => (box.kind === "account" ? { kind: "account" as const } : { kind: "cash" as const })),
      lastBoxKind: figures.lastBoxKind,
    },
  };
}

/** أقدم استحقاق في البطاقة (المجموعة: أول دفعة فائتة). */
function earliestDueOnOf(card: ReviewMoneyPaymentCard): string {
  if (card.kind === "group") return card.missed[0]?.dueOn ?? "";
  return card.dueOn;
}
