/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026 — DOC-076): سياق النداء الواحد — كل ما
 * يحتاجه حساب الطلبات في النداء محمّل مرة واحدة: البيانات (askData)، وخريطة
 * الصناديق، وأرقام اللوحة لكل فترة (figuresOfSnapshot — الحساب الأساسي نفسه
 * بلا استعلام؛ تُخبّأ لكل فترة فلا يُعاد لطلبين بالفترة نفسها)، ومواعيد
 * الدفع. نقي بعد التحميل: لا قاعدة.
 */
import type { AskBox } from "../../../../../../src/domain/ask/index.js";
import { periodRangeOf, type PeriodRange } from "../../../../../../src/domain/manage/figures/index.js";
import { figuresOfSnapshot, type ManageFiguresResponse } from "../../manage/readModel.js";
import { paymentDatesOf, type PaymentDatesResponse } from "../../manage/paymentDatesRead.js";
import type { AskData } from "./askData.js";

export interface AskCall {
  d: AskData;
  today: string;
  boxKindOf: Map<string, AskBox>;
  /** أرقام اللوحة للفترة (null = وضع اليوم: شهر اليوم) — مخبّأة بالفترة. */
  figuresFor: (range: PeriodRange | null) => ManageFiguresResponse;
  /** مواعيد الدفع كاملة (readPaymentDates) — مرة واحدة لكل نداء. */
  paymentDates: PaymentDatesResponse;
}

function rangeKey(range: PeriodRange | null): string {
  return range === null ? "position" : `${range.kind}|${range.from}|${range.to}`;
}

export function newAskCall(d: AskData): AskCall {
  const boxKindOf = new Map<string, AskBox>(
    d.s.boxes.map(b => [b.id, b.kind === "account" ? "account" : "cash"]),
  );
  const cache = new Map<string, ManageFiguresResponse>();
  const figuresFor = (range: PeriodRange | null): ManageFiguresResponse => {
    const key = rangeKey(range);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const computed = figuresOfSnapshot(d.s, d.today, range ?? periodRangeOf("month", d.today));
    cache.set(key, computed);
    return computed;
  };
  const figures = figuresFor(null);
  const paymentDates = paymentDatesOf(figures, d.paymentDates, d.today);
  return { d, today: d.today, boxKindOf, figuresFor, paymentDates };
}
