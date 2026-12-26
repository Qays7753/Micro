/**
 * M5.7 (Manage v2 phase 5 — UX P-50 «المطابقة: الأرصدة»): فروق المطابقة
 * قراءةً — لكل صندوق فعّال: المسجَّل (من موديول القراءة الواحد §8)،
 * الموجود (مدخل)، الفرق Δ بإشارته ونصه الجاهز، واقتراح التحويل §7.1-2
 * (min |Δ| من السالب إلى الموجب) — كله محسوبًا في الخادم ومنسّقًا
 * (العميل يعرض كما ورد؛ لا طرح في الواجهة).
 */
import type postgres from "postgres";
import { transferProposalOf } from "../../../../../src/domain/manage/operations/reconcile.js";
import { computeManageFigures } from "./readModel.js";
import { jodTextFromFils } from "../../../../../src/domain/manage/money/index.js";

function money(fils: number): string {
  return `${jodTextFromFils(fils)} د`;
}

export interface ReconcileBoxDiff {
  boxId: string;
  kind: "cash" | "account";
  /** المسجَّل من موديول القراءة (null لصندوق مجهول الافتتاح — §7.1). */
  recordedFils: number | null;
  recordedText: string | null;
  countedFils: number;
  countedText: string;
  /** Δ = الموجود − المسجَّل (المجهول: الإنهاء يحسم افتتاحه §7.3). */
  deltaFils: number;
  deltaText: string;
}

export interface ReconcileDiffResponse {
  boxes: ReconcileBoxDiff[];
  /** true إذا كان كل فرق صفرًا (الإنهاء المباشر ← P-53). */
  allZero: boolean;
  /** اقتراح §7.1-2 عند فرقين بعكس بعض (P-51) — المبلغ فلسًا ونصًا. */
  transferProposal: { fromBox: string; toBox: string; amountFils: number; amountText: string } | null;
}

/** فروق المطابقة (P-50 «التالي»): المسجَّل من موديول القراءة والفرق
 *  واقتراح التحويل — قراءة صرفة بلا كتابة. */
export async function readReconcileDiff(
  sql: postgres.Sql,
  projectId: string,
  today: string,
  counted: Array<{ boxId: string; countedFils: number }>,
): Promise<ReconcileDiffResponse> {
  const figures = await computeManageFigures(sql, projectId, today, "month");
  const active = figures.boxes
    .filter(box => box.status === "active")
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "cash" ? -1 : 1));
  /* #34 (المرحلة 2-ب): مجموع قيود كل صندوق مجهول الافتتاح — مطلوب
   * لحساب الافتتاحي المحسوب (§7.3: computed = counted − Σ قيود الصندوق)
   * وموديول القراءة يعرض المجهول null فلا يفصح عنه. */
  const unknownSums = new Map<string, number>();
  for (const box of active.filter(b => b.openingStatus !== "known")) {
    const rows = (await sql`
      SELECT COALESCE(SUM(p.delta_minor), 0)::bigint AS total
      FROM ledger_posting p
      WHERE p.project_id = ${projectId} AND p.account = 'BOX' AND p.ref_id = ${box.id}`) as Array<{
      total: string | number;
    }>;
    unknownSums.set(box.id, Number(rows[0]?.total ?? 0));
  }
  const diffs: ReconcileBoxDiff[] = active.map(box => {
    const countedFils = counted.find(c => c.boxId === box.id)?.countedFils ?? 0;
    const known = box.openingStatus === "known";
    const recordedFils = known ? (box.balanceFils ?? 0) : null;
    /* المجهول: الموجود يصير افتتاحه §7.3 عند الإنهاء. موجب/صفر ← لا
     * أسئلة ولا Q19 (Q1 بتاريخ الإنشاء) ففرق التوجيه صفر (والسياق
     * first_unknown_opening).
     * #34: سالب ← الافتتاحي المحسوب سالب فالفرق هو نفسه (الإشارة
     * سالبة) وتُفتح أسئلة «أقل» (P-52/P-50 حالة أول مطابقة لرصيد غير
     * معروف: إذا < 0 ← الفرق السالب يروح لأسئلة «أقل») — كان صفراً
     * دائماً فتنهي الشاشة فوراً وينزل Q19 من غير أسئلة (خلافاً لـP-50
     * و§7.3). وإعادة الحساب بعد كل إجابة صحيحة تلقائياً: الإجابة تنقص
     * Σ فصاحب المجموع يكبر نحو الصفر. */
    let deltaFils = known ? countedFils - (recordedFils ?? 0) : 0;
    if (!known) {
      const computedOpening = countedFils - (unknownSums.get(box.id) ?? 0);
      if (computedOpening < 0) deltaFils = computedOpening;
    }
    return {
      boxId: box.id,
      kind: box.kind === "cash" ? "cash" : "account",
      recordedFils,
      recordedText: recordedFils === null ? null : money(recordedFils),
      countedFils,
      countedText: money(countedFils),
      deltaFils,
      deltaText: money(deltaFils),
    };
  });
  const proposal = transferProposalOf(
    diffs
      .filter(d => d.recordedFils !== null)
      .map(d => ({ box: d.kind, countedFils: d.countedFils, recordedFils: d.recordedFils! })),
  );
  return {
    boxes: diffs,
    allZero: diffs.every(d => d.deltaFils === 0),
    transferProposal:
      proposal === null
        ? null
        : {
            fromBox: proposal.fromBox,
            toBox: proposal.toBox,
            amountFils: proposal.amountFils,
            amountText: money(proposal.amountFils),
          },
  };
}
