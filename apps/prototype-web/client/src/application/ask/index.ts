/**
 * باب «اسأل مايكرو» للتطبيق (أمر الشاشة 31/12/2026 — DOC-079/WS-277): كل
 * منطق الشاشة وشبكتها وتخزينها خلف هذا الباب، ولا تلمس الصفحة ولا
 * المكوّنات دواخل البيت (R6). المكوّنات تعرض الحالة وترجع الأحداث فقط.
 *
 * التاريخ: الباب خُلق لخدمة السجل المحلي النصي (DOC-041/WS-251، 2026-11-22)
 * ثم لباب التسجيل (DOC-077/WS-275)، وصار باب الشاشة كاملة في أمر الشاشة.
 * لا كتابة قبل تأكيد المستخدم الصريح (زر «تأكيد»).
 */
export { AskHistoryService, type AskHistoryEntry } from "./askHistoryService";
export { askApi, isNoProjectError, isOfflineError, type AskApi } from "./askApi";
export {
  AskController,
  type AskDependencies,
  type AskEvent,
  type AskOperationRow,
  type AskPhase,
  type AskTurn,
  type AskViewState,
} from "./askController";
export { BOX_NAMES, EXPENSE_CATEGORY_KEYS } from "./askTexts";
/* الصوت (ح6): باب تسجيل المتصفح تحقنه الصفحة في المتحكّم. */
export { browserVoicePort, type AskVoicePort, type AskVoiceState } from "./askVoicePort";
/* المحادثات (ح7): نصوصها المعتمدة تصل المكوّنات جاهزة من بيت التطبيق. */
export { HISTORY, type AskHistoryState } from "./askHistoryTexts";
/* الإعدادات (ح7): قسم «المساعد الذكي» — منسّقه ونصوصه المعتمدة. */
export { AskSettings, type AskSettingsState } from "./askSettings";
export { SETTINGS } from "./askSettingsTexts";
/* البداية و«كل الأسئلة» (ح3): نصوص القسم 8 وشكل الحالة — بالمكوّنات حرفياً. */
export {
  ALL_QUESTIONS,
  EXAMPLE_ADVICE,
  EXAMPLE_FIGURE,
  EXAMPLE_RECORD,
  START_TITLE,
  type QuestionGroupView,
  type StartView,
} from "./askStart";
/* M6.1 (المرحلة ٦): مسودة الحدث المالي القديمة حُذفت مع مجالها (تكملة فصل S3 —
 * بطاقة المسودة أزيلت في M1.3، والآن آخر بقاياها البنيوية). */
