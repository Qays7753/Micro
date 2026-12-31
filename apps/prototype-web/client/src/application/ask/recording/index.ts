/**
 * باب التسجيل من بطاقة «اسأل مايكرو» (البند ف7): من البطاقة إلى مدخلات دوال الحفظ،
 * والحفظ الواحد بعد الآخر بمفتاح ثابت، ونمط الجملة المحفوظ بلا أسماء ولا مبالغ ولا تواريخ.
 *
 * التخطيط نقي ويُختبر بلا شبكة، ودوال الحفظ تُمرَّر إليه (`WriteRunner`). ربطه بدوال
 * `manage/api/writes.ts` يحتاج باب بيت مانج يصدّرها أو تسجيل زوج البيوتين بقرار مالك
 * (حارس حدود الوحدات R9)، وكلاهما خارج ملكية هذا الباب؛ فالباب يصدّر المنفذ ولا يستوردها.
 */
export {
  planDraftWrites,
  saveDraftWrites,
  saleLine,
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
