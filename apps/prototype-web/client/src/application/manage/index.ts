/**
 * باب بيت مانج في العميل (أمر «تم الحفظ» مع «تراجع» 30/12/2026 — DOC-068):
 * الرسائل بعد الحفظ مخزنها هنا، ومكوّن القشرة (وغيره من الواجهة) يستوردها
 * من هذا الباب وحده — لا من دواخل البيت (قاعدة R6 في حارس حدود الوحدات).
 */
export {
  announceSave,
  beginSaveNoticeUndo,
  clearSaveNotice,
  readSaveNotice,
  resolveSaveNoticeUndo,
  subscribeSaveNotice,
  SAVE_NOTICE_MS,
} from "./saveNotice";
export type { SaveNoticePhase, SaveNoticeState, SaveNoticeText, SaveNoticeUndo } from "./saveNotice";
/* أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (DOC-072): دالتا بناء
 * نصي الرسالة تُصدَّران من الباب — الصفحات لا تستورد أعماق البيت (R6). */
export { buildDebtReminder, buildSaleSummary } from "./whatsappMessage";
