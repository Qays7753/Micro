/**
 * مفاتيح كتالوج نصوص ملف الحساب (pf.*) — إصلاح ما قبل الإطلاق 4.6
 * (أمر المالك 23/12/2026 بعد فشل CI على ba8a2ded عند text-density:
 * «OVER Profile: 74 distinct at-rest strings (cap 70)»): نصوص الجلسات
 * والأمان الشخصي التي أدخلها الجزء 4.6 في شاشة الحساب انتقلت من ملفات
 * الواجهة إلى هذا الكتالوج بنمط كتالوجات ديليفري ومانج والسوق نفسه
 * (أنماط dl وmg وmk) — بلا رفع سقف Profile إطلاقًا (70 كما هو؛ القياس هبط
 * 74 → 67).
 *
 * لا مفتاح هنا بلا نص مقابل في ar.ts (النوع Record يفرضه وقت البناء)
 * والعكس (اختبار الكتالوج يفرض التطابق). لا نص افتراضي ولا سقوط صامت —
 * t() ترمي على المجهول (فشل مغلق).
 */

export const PF_STRING_KEYS = [
  // ─── قسم جلسات الأجهزة (أمر 4.6 — SYS-22/82) ───
  "pf.sessions.title", // «جلسات الأجهزة» — عنوان القسم (h2)
  "pf.sessions.revoke_current", // «اخرج من هذا الجهاز» — سحب الجلسة الحالية = خروج هذا الجهاز
  "pf.sessions.revoke_other", // «اسحب هذا الجهاز» — سحب جلسة جهاز آخر
  "pf.sessions.signout_others", // «أخرج الأجهزة الأخرى كلها» — إبطال كل جلسات الحساب إلا الحالية (س2)
  // ─── قسم السجل الأمني (أمر 4.6 — SYS-23) ───
  "pf.security.log_title", // «سجل الأمان» — عنوان القسم (h2)
  // تسميات أنواع الأحداث الشخصية (قيم خادم مشتقة تُعرض للمستخدم)
  "pf.security.kind.signin", // «دخول»
  "pf.security.kind.signout", // «خروج»
  "pf.security.kind.new_device", // «جهاز جديد»
  "pf.security.kind.deleted", // «حذف الحساب»

  // ─── قسم الصور (د4 — أمر phase3-general، 27/12/2026) ───
  "pf.photos.title", // «الصور» — عنوان القسم (h2)
  "pf.photos.note", // ملاحظة القسم: صورة للمشروع وصورة منفصلة لك — كلاهما اختياري
  "pf.photos.aria", // «صور الحساب» — aria-label القسم
  "pf.photos.project_label", // «صورة المشروع» — خانة المشروع
  "pf.photos.identity_label", // «صورتك الشخصية» — خانة الشخص
  "pf.photos.upload", // «ارفع صورة» — زر الرفع
  "pf.photos.replace", // «استبدل الصورة» — زر الاستبدال
  // ─── قسم تفضيلات الإشعارات (د5 — أمر phase3-general، 27/12/2026) ───
  "pf.notification_prefs.title", // «تفضيلات الإشعارات» — عنوان القسم (h2)
  "pf.notification_prefs.note", // إشعارات الأمان تصل دائماً وصندوق التطبيق يسجّل كل شيء
  "pf.notification_prefs.market_off", // «أطفئ إشعارات السوق» — زر الإطفاء
  "pf.notification_prefs.market_on", // «فعّل إشعارات السوق» — زر التفعيل
  // ─── تنبيه حساب Google (ش4 — أمر المالك 31/12/2026، DOC-074) ───
  "pf.google_account_warning", // نص التنبيه الواحد في الأماكن الثلاثة (الإعدادات، جلسات الأجهزة، الخصوصية)
  "pf.google_account_download_link", // «نزّل نسخة من بيانات مشروعك» — رابط جلسات الأجهزة إلى مكان الزر
] as const;

export type ProfileStringKey = (typeof PF_STRING_KEYS)[number];
