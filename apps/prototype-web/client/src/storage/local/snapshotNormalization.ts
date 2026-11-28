/** S02-A (SH-03): تطبيع اللقطة قبل الاستبدال — نفس القواعد الحرفية التي
 * كانت مضمّنة في المحوّلين (الغياب الآمن: قائمة فارغة للعائلات، null للسجلات
 * المفردة)؛ استخراجها إلى مصدر واحد شرط صحة العقد الجديد: بصمة المآل
 * تُحسب فوق الشكل المخزَّن نفسه عند المحوّلين معًا. هذا الملف صغير عمدًا
 * ويُستورد من المحوّلين (كومة الإقلاع) — لا يُضاف إليه غير التطبيع أبدًا.
 */
import type { LocalStoreSnapshot } from "./types";

export function normalizeSnapshotForReplacement(snapshot: LocalStoreSnapshot): LocalStoreSnapshot {
  return {
    ...snapshot,
    ownerProfile: snapshot.ownerProfile ?? null,
    costEstimates: snapshot.costEstimates ?? [],
    /* S14 (DOC-023 / UNIT-002): إيصالات الأوامر — الغياب في اللقطة القديمة =
     * قائمة فارغة بلا اختراع إيصال. */
    commandReceipts: snapshot.commandReceipts ?? [],
  };
}
