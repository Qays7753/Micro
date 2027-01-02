/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): ما ينقص البيانات — يُملأ
 * دائماً مع كل جواب ولا يُسكت عنه: رصيد افتتاحي ناقص (صندوق مجهول الافتتاح)،
 * وانقطاع غير مكتمل يتقاطع مع الفترة، وفترة تبدأ قبل أول بيانات المشروع،
 * ومنتجات فعّالة بلا تكلفة. المقياس يضيف ما يخصه (عمليات بلا اسم، طلبات بلا
 * سعر…).
 */
import type { AskGap } from "../../../../../../src/domain/ask/index.js";
import type { PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import type { AskCall } from "./askCall.js";

/** الثغرات المشتركة لكل جواب مقياس: الوضع بلا فترة، والفترة المنتهية تُقرأ
 * حتى آخرها فقط. `costMatters = false` للمقياس الذي لا يدخل فيه تكلفة المنتجات
 * (الرصيد والمستحقات والتحصيل…) فلا تُذكر معه منتجات بلا تكلفة (مرجع الرحلات 2/1/2027، ف30). */
export function commonGaps(
  call: AskCall,
  range: PeriodRange | null,
  hasPeriod: boolean,
  costMatters = true,
): AskGap[] {
  const gaps: AskGap[] = [];
  if (call.figuresFor(null).flags.unknownBalance) gaps.push({ kind: "opening_balance_unknown" });
  if (range !== null && hasPeriod) {
    const through = range.to < call.today ? range.to : call.today;
    const from = range.from;
    for (const a of call.d.s.absences) {
      if (a.complete === true || a.startedOn > through || a.endedOn < from) continue;
      gaps.push({
        kind: "absence",
        from: a.startedOn > from ? a.startedOn : from,
        to: a.endedOn < through ? a.endedOn : through,
      });
    }
    /* فترة تبدأ قبل أول بيانات المشروع: يُذكر أول يوم مسجل («منذ البداية»
     * تبدأ من أوله فلا ثغرة). */
    if (range.kind !== "since_start" && from < call.d.s.firstDate && through >= call.d.s.firstDate) {
      gaps.push({ kind: "no_data_in_period", firstOn: call.d.s.firstDate });
    }
  }
  if (!costMatters) return gaps;
  const withoutCost = call.d.products.filter(p => !p.archived && p.unitCostFils === null).length;
  if (withoutCost > 0) gaps.push({ kind: "products_without_cost", count: withoutCost });
  return gaps;
}
