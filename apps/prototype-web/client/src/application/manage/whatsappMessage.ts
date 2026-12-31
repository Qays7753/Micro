/** أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (و2/و3): دالتا بناء
 * نصين نقيتين لا تستقبلان إلا الحقول المسموحة — من نص الأمر حرفياً.
 *
 * و2 — تذكير الدين:
 *
 *   مرحباً {الاسم}، تذكير بالمبلغ الباقي: {المبلغ} من طلب «{عنوان الطلب}». شكراً لك.
 *   {اسم المشروع}
 *
 * بلا اسم: «مرحباً، …» ولا يُكتب «بدون اسم». دين بلا طلب (دين سابق أو سلفة
 * أعطيتها) أو عنوان فارغ: يُحذف «من طلب …». المبلغ نص المتبقي الجاهز من
 * الخادم بعملة واحدة (لا حساب ولا تنسيق هنا). لا يُحفظ النص ولا يُرسل
 * تلقائياً — يمرّ على ورقة الرسالة ليراجعه المستخدم ويعدّله.
 */
import { fill, formatDateR21, jodInputText } from "@/application/manage/presentation";
import { t } from "@/application/manage/strings";

/** الحقول المسموحة وحدها لبناء تذكير الدين — لا كائن الخط كاملاً. */
export interface DebtReminderInput {
  counterpartyName: string | null;
  outstandingText: string;
  /** عنوان الطلب الجاهز للعرض (titleText) — null لدين بلا طلب. */
  saleTitle: string | null;
  projectName: string;
}

/** نص تذكير الدين — سطران: التحية والتذكير، ثم اسم المشروع. */
export function buildDebtReminder(input: DebtReminderInput): string {
  /* {due} لا {amount}: معاملات fill المالية (amount…) تُقنَّع عند إخفاء
   * المبالغ — والرسالة تحمل المبلغ الحقيقي دائماً (لا «•••» يُرسل أبداً). */
  const reminder =
    input.saleTitle !== null && input.saleTitle.length > 0
      ? fill("w.remind_with_sale", { due: input.outstandingText, title: input.saleTitle })
      : fill("w.remind_no_sale", { due: input.outstandingText });
  const greeting =
    input.counterpartyName === null || input.counterpartyName.length === 0
      ? t("w.remind_hello")
      : fill("w.remind_named", { name: input.counterpartyName });
  return `${greeting} ${reminder}\n${input.projectName}`;
}

/** الحقول المسموحة وحدها لبناء ملخص الطلب — لا كائن الطلب كاملاً: لا
 *  تكلفة ولا مكونات ولا ربح ولا ملاحظة ولا تكلفة توصيل ولا صندوق ولا سجل
 *  عمليات ولا معرّف داخلي (قاعدة و3). */
export interface SaleSummaryInput {
  projectName: string;
  orderNo: number | null;
  lines: ReadonlyArray<{ description: string; quantityMilli: number; unitLabel: string | null }>;
  /** السعر النهائي نص الخادم — null بلا سعر. */
  finalPriceText: string | null;
  /** رقم الخادم للمدفوع (كما تعرضه الصفحة) — يُنسّق بلا أي حساب. */
  paidFils: number;
  /** الباقي نص الخادم الجديد (remainingText) — null بلا باقٍ. */
  remainingText: string | null;
  deliveredOn: string | null;
  plannedDeliveryOn: string;
  /** الوقت بالدقائق من منتصف الليل — null بلا وقت. */
  plannedTimeMinutes: number | null;
}

/** الوقت من الدقائق منذ منتصف الليل بصيغة HH:MM (24 ساعة، أرقام لاتينية). */
function timeText(minutesFromMidnight: number): string {
  /* قسمة صحيحة بلا Math.floor (حارس التطبيقات يحظر الاستدلال الحسابي الخام
   * على المبالغ والكميات — وهذا وقت لا مال، فنكتفي بحساب صحيح صريح). */
  const minute = minutesFromMidnight % 60;
  const hour = (minutesFromMidnight - minute) / 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** نص ملخص الطلب — سطراً سطراً كنص الأمر، والسطر بلا قيمة يُحذف كاملاً. */
export function buildSaleSummary(input: SaleSummaryInput): string {
  const lines: string[] = [fill("w.summary_title", { project: input.projectName })];
  if (input.orderNo !== null) lines.push(fill("w.summary_order_no", { no: String(input.orderNo) }));
  for (const line of input.lines) {
    const unit = line.unitLabel === null || line.unitLabel.length === 0 ? "" : ` ${line.unitLabel}`;
    lines.push(`- ${line.description}: ${jodInputText(line.quantityMilli)}${unit}`);
  }
  if (input.finalPriceText !== null) lines.push(fill("w.summary_price", { price: input.finalPriceText }));
  if (input.paidFils > 0) {
    lines.push(fill("w.summary_paid", { paid: `${jodInputText(input.paidFils)} ${t("l.currency")}` }));
  }
  if (input.remainingText !== null)
    lines.push(fill("w.summary_remaining", { remaining: input.remainingText }));
  const date = formatDateR21(input.deliveredOn ?? input.plannedDeliveryOn);
  lines.push(
    input.deliveredOn !== null
      ? fill("w.summary_delivered", { date })
      : input.plannedTimeMinutes === null
        ? fill("w.summary_delivery", { date })
        : fill("w.summary_delivery_time", { date, time: timeText(input.plannedTimeMinutes) }),
  );
  return lines.join("\n");
}
