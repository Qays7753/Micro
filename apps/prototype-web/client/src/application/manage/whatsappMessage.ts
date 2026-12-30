/** أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (و2): دالة بناء نص
 * تذكير الدين نقية — من نص الأمر حرفياً:
 *
 *   مرحباً {الاسم}، تذكير بالمبلغ الباقي: {المبلغ} من طلب «{عنوان الطلب}». شكراً لك.
 *   {اسم المشروع}
 *
 * بلا اسم: «مرحباً، …» ولا يُكتب «بدون اسم». دين بلا طلب (دين سابق أو سلفة
 * أعطيتها) أو عنوان فارغ: يُحذف «من طلب …». المبلغ نص المتبقي الجاهز من
 * الخادم بعملة واحدة (لا حساب ولا تنسيق هنا). لا يُحفظ النص ولا يُرسل
 * تلقائياً — يمرّ على ورقة الرسالة ليراجعه المستخدم ويعدّله.
 */
import { fill } from "@/application/manage/presentation";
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
