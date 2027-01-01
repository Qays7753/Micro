/**
 * باب التسجيل من بطاقة «اسأل مايكرو» (البند ف7): من البطاقة إلى مدخلات دوال الحفظ،
 * والحفظ الواحد بعد الآخر بمفتاح ثابت، ونمط الجملة المحفوظ بلا أسماء ولا مبالغ ولا تواريخ.
 *
 * التخطيط نقي ويُختبر بلا شبكة، ودالة الحفظ تُمرَّر إليه (`WriteRunner`): الصفحة تمرّر
 * `saveManageRecord` من باب `manage/api`، فلا يستورد هذا البيت من بيت مانج (حارس R9).
 */
export {
  planDraftWrites,
  saveDraftWrites,
  type DraftBlock,
  type DraftCatalog,
  type DraftPlan,
  type DraftWrite,
  type DraftWriteKind,
  type DoneWrite,
  type SaveDraftResult,
  type WriteOutcome,
  type WriteRunner,
} from "./draftWrites";
export { sentencePattern as assistantSentencePattern } from "@micro-domain/ask/index.js";
