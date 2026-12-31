/**
 * ش4 (أمر المالك 31/12/2026 — تنبيه حساب Google، DOC-074): مرساة مكان
 * زر «نزّل نسخة من بيانات مشروعك» في الإعدادات. رابط صفحة الحساب يصل إلى
 * الزر عبرها: فتح `/settings#settings-download-project-copy` يفتح مجموعة
 * البيانات ويومض إلى المرساة. المعرف في ملف مستقل صغير بلا نص عربي حتى
 * تُستورده صفحة الحساب دون سحب صفحة الإعدادات كلها.
 */
export const SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR = "settings-download-project-copy";

/** مسار صفحة الحساب إلى مكان الزر: الإعدادات + مرساة الزر. */
export const SETTINGS_DOWNLOAD_PROJECT_COPY_HREF = `/settings#${SETTINGS_DOWNLOAD_PROJECT_COPY_ANCHOR}`;
