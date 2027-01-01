/**
 * حجب المبالغ في نصوص «اسأل مايكرو» (أمر الشاشة 31/12/2026 — DOC-079/WS-277):
 * كل مبلغ بصيغة المحرّك (ثلاث منازل) يُستبدل بشكل الإخفاء الواحد في مايكرو.
 * شكل صرف — لا يحمل قاعدة مالية.
 */
import { HIDDEN_AMOUNT_DISPLAY } from "@/lib/moneyVisibility";

/** المبلغ بصيغة المحرّك (ثلاث منازل). */
const MONEY = /-?\d{1,3}(?:,\d{3})*\.\d{3}/gu;

export function maskAmounts(text: string, hidden: boolean): string {
  return hidden ? text.replace(MONEY, HIDDEN_AMOUNT_DISPLAY) : text;
}
