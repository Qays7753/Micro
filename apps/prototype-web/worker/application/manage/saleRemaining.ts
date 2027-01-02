/**
 * أمر أساس القالب 2/1/2027 (البند 1): «الباقي» على طلب — القاعدة الواحدة
 * التي تستعملها صفحة الطلب ومسار الأثر معاً (لا معادلة ثانية).
 *
 * من وحدة القراءة المالية القائمة: قبل التسليم هو السعر النهائي ناقص
 * الدفعات المقدمة (رقم الخادم prepaymentFullFils)، وبعده المتبقي في خط دين
 * الطلب المفتوح من figures.balanceLines (المصدر نفسه الذي تعرضه صفحة
 * الدين). فارغ بلا سعر نهائي، أو بلا باقي، أو مع مبلغ راجع للزبون، أو
 * لطلب ملغى.
 */
import type { ManageFiguresResponse } from "./readModel.ts";

type SaleFigure = ManageFiguresResponse["salesList"][number];

export function saleRemainingFils(input: {
  figures: ManageFiguresResponse;
  sale: SaleFigure;
  /** مبلغ راجع للزبون مفتوح على الطلب (سطر رد فعّال بمبلغ > 0). */
  openRefundFils?: number | null;
}): number | null {
  const { figures, sale } = input;
  if (sale.finalPriceFils === null || sale.status === "cancelled") return null;
  if ((input.openRefundFils ?? 0) > 0) return null;
  const delivered = sale.status === "delivered_unpaid" || sale.status === "completed";
  if (!delivered) {
    const prepaymentFull = sale.finalPriceFils - sale.prepaymentFils;
    return prepaymentFull <= 0 ? null : prepaymentFull;
  }
  const remainderLine = figures.balanceLines.find(
    line => line.saleId === sale.id && line.direction === "to_me",
  );
  return remainderLine !== undefined && remainderLine.outstandingFils > 0
    ? remainderLine.outstandingFils
    : null;
}
