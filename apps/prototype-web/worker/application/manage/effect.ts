/**
 * أمر أساس القالب 2/1/2027 (البند 1): «ماذا سيتغير» قبل الحفظ — من الخادم.
 *
 * العقد (نص الأمر): مسار قراءة واحد يأخذ جسم الحفظ نفسه ويجيب بما سيتغير
 * لكل صندوق، وصافي الربح، وما لك وما عليك لكل شخص، وباقي الطلب وحالته؛ ولا
 * يُرجع إلا ما تغيّر. والعملية المرفوضة تعيد الرفض نفسه الذي يعيده الحفظ
 * الحقيقي. ولا يُكتب شيء: لا عملية، ولا حجز تكرار، ولا سطر تدقيق.
 *
 * الطريقة — محرك واحد لا حساب ثانٍ: يُفتح معاملة، ويُقفل المشروع كسائر
 * الكتابات، وتُقرأ لقطة «قبل»، ثم يُشغَّل فعل الحفظ الحقيقي نفسه (المخطط
 * والمعالج والفحوص كلها) داخل نقطة حفظ في المعاملة نفسها، وتُقرأ لقطة
 * «بعد»، ثم تُرجَع المعاملة كلها. الأرقام من موديل القراءة الواحد نفسه
 * (loadSnapshot + figuresOfSnapshot) قبل وبعد، فالأثر المعلن هو نتيجة
 * الحفظ نفسها قبل أن تُرجَع — لا معادلة ولا قاعدة مالية هنا.
 */
import type postgres from "postgres";
import type { ManageSql } from "./operationHandler.ts";
import { loadSnapshot, figuresOfSnapshot, moneyFigure, type ManageFiguresResponse } from "./readModel.ts";
import type { FigurePeriodKind } from "../../../../../src/domain/manage/figures/index.js";
import { periodRangeOf } from "../../../../../src/domain/manage/figures/index.js";
import { saleRemainingFils } from "./saleRemaining.ts";

/** مبلغ قبل وبعد (فلس؛ null = غير معروف، كصندوق افتُتح بمبلغ مجهول)، ومعه
 * النص الجاهز بنفس مهيّأ أرقام مانج (العميل يعرض ولا يهيّئ). */
export interface EffectChange {
  before: number | null;
  after: number | null;
  beforeText: string | null;
  afterText: string | null;
}

function changeOf(before: number | null, after: number | null): EffectChange {
  return {
    before,
    after,
    beforeText: before === null ? null : moneyFigure(before).text,
    afterText: after === null ? null : moneyFigure(after).text,
  };
}

/** صندوق تغيّر رصيده. */
export interface EffectBoxChange extends EffectChange {
  kind: string;
}

/** شخص تغيّر ما له أو ما عليه. */
export interface EffectPersonChange {
  /** الاسم المعروض للسطر (null لدين بلا اسم). */
  name: string | null;
  toMe?: EffectChange;
  byMe?: EffectChange;
}

/** طلب تغيّر باقيه أو حالته أو مدفوعه. */
export interface EffectSaleChange {
  saleId: string;
  orderNo: number | null;
  status?: { before: string; after: string };
  remaining?: EffectChange;
  paid?: EffectChange;
}

/** ما سيتغير — الحقول الموجودة وحدها تغيّرت. */
export interface ManageEffect {
  boxes: EffectBoxChange[];
  /** صافي الربح منذ البداية (الرقم الذي تظهره «مشروعي الآن»). */
  netProfit?: EffectChange;
  /** صافي ربح الشهر إن تغيّر. */
  netProfitMonth?: EffectChange;
  /** ما لك (مجموع المستحقات المفتوحة). */
  receivables?: EffectChange;
  /** ما عليك (مجموع الالتزامات المفتوحة). */
  payables?: EffectChange;
  people: EffectPersonChange[];
  sales: EffectSaleChange[];
  /** بيانات نتيجة الفعل كما أعادها (تحذيرات، والعمليات التي سينشئها). */
  result?: unknown;
}

/** الدالة الحقيقية التي ينفّذها الحفظ، تُستدعى داخل المعاملة المرجَعة. */
export type EffectRun = (sql: ManageSql) => Promise<unknown>;

/** الحارس الذي يُرمى لإنهاء المعاملة بالرجوع بعد قراءة لقطة «بعد». */
class EffectRollback extends Error {
  constructor(readonly payload: { result: unknown; effect: Omit<ManageEffect, "result"> }) {
    super("EffectRollback");
  }
}

function changed(before: number | null, after: number | null): boolean {
  return before !== after;
}

function changeIfChanged(before: number | null, after: number | null): EffectChange | undefined {
  return changed(before, after) ? changeOf(before, after) : undefined;
}

function sameNumber(before: number | null, after: number | null): boolean {
  return before === after;
}

/** الفرق بين لقطتين — الحقول التي تغيّرت وحدها. */
export function diffEffect(
  before: ManageFiguresResponse,
  after: ManageFiguresResponse,
): Omit<ManageEffect, "result"> {
  const boxes: EffectBoxChange[] = [];
  for (const afterBox of after.boxes) {
    const beforeBox = before.boxes.find(box => box.id === afterBox.id);
    const beforeFils = beforeBox === undefined ? null : beforeBox.balanceFils;
    if (changed(beforeFils, afterBox.balanceFils)) {
      boxes.push({ kind: afterBox.kind, ...changeOf(beforeFils, afterBox.balanceFils) });
    }
  }
  for (const beforeBox of before.boxes) {
    if (after.boxes.some(box => box.id === beforeBox.id)) continue;
    if (beforeBox.balanceFils !== null)
      boxes.push({ kind: beforeBox.kind, ...changeOf(beforeBox.balanceFils, null) });
  }

  const people = new Map<string, EffectPersonChange & { key: string }>();
  const personOf = (name: string | null): EffectPersonChange & { key: string } => {
    const key = name ?? "\u0000";
    let person = people.get(key);
    if (person === undefined) {
      person = { key, name };
      people.set(key, person);
    }
    return person;
  };
  const sumByName = (figures: ManageFiguresResponse, direction: "to_me" | "by_me"): Map<string, number> => {
    const sums = new Map<string, number>();
    for (const line of figures.balanceLines) {
      if (line.direction !== direction) continue;
      const key = line.counterpartyName ?? "\u0000";
      sums.set(key, (sums.get(key) ?? 0) + Math.max(line.outstandingFils, 0));
    }
    return sums;
  };
  const toMeBefore = sumByName(before, "to_me");
  const toMeAfter = sumByName(after, "to_me");
  const byMeBefore = sumByName(before, "by_me");
  const byMeAfter = sumByName(after, "by_me");
  for (const key of new Set([...toMeBefore.keys(), ...toMeAfter.keys()])) {
    const b = toMeBefore.get(key) ?? 0;
    const a = toMeAfter.get(key) ?? 0;
    if (!sameNumber(b, a)) personOf(key === "\u0000" ? null : key).toMe = changeOf(b, a);
  }
  for (const key of new Set([...byMeBefore.keys(), ...byMeAfter.keys()])) {
    const b = byMeBefore.get(key) ?? 0;
    const a = byMeAfter.get(key) ?? 0;
    if (!sameNumber(b, a)) personOf(key === "\u0000" ? null : key).byMe = changeOf(b, a);
  }

  const sales: EffectSaleChange[] = [];
  for (const afterSale of after.salesList) {
    const beforeSale = before.salesList.find(sale => sale.id === afterSale.id);
    const statusBefore = beforeSale?.status ?? null;
    const remainingBefore =
      beforeSale === undefined ? null : saleRemainingFils({ figures: before, sale: beforeSale });
    const remainingAfter = saleRemainingFils({ figures: after, sale: afterSale });
    const paidBefore = beforeSale === undefined ? null : beforeSale.paid.paidFils;
    const saleChange: EffectSaleChange = {
      saleId: afterSale.id,
      orderNo: afterSale.orderNo,
      ...(statusBefore !== afterSale.status && statusBefore !== null
        ? { status: { before: statusBefore, after: afterSale.status } }
        : {}),
      ...(changed(remainingBefore, remainingAfter)
        ? { remaining: changeOf(remainingBefore, remainingAfter) }
        : {}),
      ...(changed(paidBefore, afterSale.paid.paidFils)
        ? { paid: changeOf(paidBefore, afterSale.paid.paidFils) }
        : {}),
    };
    const touched =
      beforeSale === undefined ||
      saleChange.status !== undefined ||
      saleChange.remaining !== undefined ||
      saleChange.paid !== undefined;
    if (touched) {
      if (beforeSale === undefined) {
        saleChange.status = { before: "", after: afterSale.status };
        saleChange.remaining = changeOf(null, remainingAfter);
        saleChange.paid = changeOf(null, afterSale.paid.paidFils);
      }
      sales.push(saleChange);
    }
  }

  const netProfit = changeIfChanged(
    before.netWorthSources.netProfitSinceStartFils,
    after.netWorthSources.netProfitSinceStartFils,
  );
  const netProfitMonth = changeIfChanged(before.netProfit.fils, after.netProfit.fils);
  const receivables = changeIfChanged(before.receivables.fils, after.receivables.fils);
  const payables = changeIfChanged(before.payables.fils, after.payables.fils);
  return {
    boxes,
    ...(netProfit === undefined ? {} : { netProfit }),
    ...(netProfitMonth === undefined ? {} : { netProfitMonth }),
    ...(receivables === undefined ? {} : { receivables }),
    ...(payables === undefined ? {} : { payables }),
    people: [...people.values()].map(({ key: _key, ...person }) => person),
    sales,
  };
}

/** الديناميكية الحقيقية لفعل الحفظ داخل معاملة تُرجَع دائماً. */
export async function previewEffect(
  sql: postgres.Sql,
  input: { projectId: string; today: string; run: EffectRun; period?: FigurePeriodKind },
): Promise<ManageEffect> {
  const today = input.today;
  const range = periodRangeOf(input.period ?? "month", today);
  const snapshot = async (
    tx: postgres.TransactionSql<Record<string, unknown>>,
  ): Promise<ManageFiguresResponse> =>
    figuresOfSnapshot(await loadSnapshot(tx, input.projectId, today), today, range);
  try {
    return await sql.begin(async tx => {
      /* M-28: قفل المشروع كما في كل كتابة، فتُقرأ «قبل» على حالة ثابتة. */
      await tx`SELECT 1 FROM project WHERE id = ${input.projectId} FOR NO KEY UPDATE`;
      const before = await snapshot(tx);
      const result = await input.run(tx);
      const after = await snapshot(tx);
      throw new EffectRollback({ result, effect: diffEffect(before, after) });
    });
  } catch (error) {
    if (error instanceof EffectRollback) return { ...error.payload.effect, result: error.payload.result };
    throw error;
  }
}
