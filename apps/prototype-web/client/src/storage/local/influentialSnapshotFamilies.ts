/** EXE-014 (DATA-001 / AUD-NEW-09): سجل العائلات المؤثرة الموحّد.
 *
 * «فراغ النظام» لا يُعرَّف بعدد ثابت ولا بقائمة مكررة داخل بوابة الاستيراد —
 * بل بهذا السجل التعاقدي الواحد المشتق من شكل اللقطة نفسها: كل حقل في
 * LocalStoreSnapshot يجب أن يظهر هنا (الاكتمال مفروض وقت الترجمة عبر
 * satisfies)، فأي عائلة جديدة تُضاف للمخطط تكسر البناء حتى تُسجَّل وتُقرَّر
 * هنا صراحة.
 *
 * الاستثناءات المقصودة (خارج اللقطة أصلًا فلا يمسها الاستبدال): سجل القفل
 * المحلي (local-security) ومغلفات مسودات النماذج (form-drafts) — تُفصح عنها
 * المعاينة ولا تُحوَّل إلى بيانات مالية مستعادة دون قرار مالك.
 */
import type { LocalStoreSnapshot } from "./types";

type SnapshotFamilySpec = {
  /** الاسم العربي للعائلة — يظهر في رسائل الرفض والفحص. */
  label: string;
  /** عدد سجلات العائلة داخل اللقطة (0 = فارغة؛ الملفات المفردة 0 أو 1). */
  count: (snapshot: LocalStoreSnapshot) => number;
};

export const INFLUENTIAL_SNAPSHOT_FAMILIES = {
  profile: { label: "ملف النشاط", count: snapshot => (snapshot.profile === null ? 0 : 1) },
  ownerProfile: { label: "ملف المالك", count: snapshot => (snapshot.ownerProfile == null ? 0 : 1) },
  preferences: { label: "التفضيلات المحفوظة", count: snapshot => (snapshot.preferences === null ? 0 : 1) },
  costEstimates: { label: "التقديرات المحفوظة", count: snapshot => snapshot.costEstimates?.length ?? 0 },
  /* S14 (DOC-023 / UNIT-002 — أمر ba2ce7b4 §5): عائلة المنسق — الإيصال دليل
   * عهدة قائمة فيمنع بذر قاعدة «فارغة» فوق نوايا ملتزمة. */
  commandReceipts: {
    label: "إيصالات الأوامر",
    count: snapshot => snapshot.commandReceipts?.length ?? 0,
  },
} satisfies Record<keyof LocalStoreSnapshot, SnapshotFamilySpec>;

export type SnapshotFamilyKey = keyof typeof INFLUENTIAL_SNAPSHOT_FAMILIES;
export type InfluentialFamilyCount = { key: SnapshotFamilyKey; label: string; count: number };

/** عدادات كل عائلة مؤثرة داخل اللقطة — بالترتيب التعاقدي نفسه. */
export function influentialFamilyCounts(snapshot: LocalStoreSnapshot): readonly InfluentialFamilyCount[] {
  return (Object.keys(INFLUENTIAL_SNAPSHOT_FAMILIES) as SnapshotFamilyKey[]).map(key => ({
    key,
    label: INFLUENTIAL_SNAPSHOT_FAMILIES[key].label,
    count: INFLUENTIAL_SNAPSHOT_FAMILIES[key].count(snapshot),
  }));
}

/** «فراغ النظام»: لا سجل واحد في أي عائلة مؤثرة مسجلة. */
export function snapshotSystemIsEmpty(snapshot: LocalStoreSnapshot): boolean {
  return influentialFamilyCounts(snapshot).every(family => family.count === 0);
}

/** أسماء العائلات غير الفارغة — لرسالة رفض تشرح ما الذي يجب تصديره أولًا. */
export function occupiedInfluentialFamilies(snapshot: LocalStoreSnapshot): readonly InfluentialFamilyCount[] {
  return influentialFamilyCounts(snapshot).filter(family => family.count > 0);
}
