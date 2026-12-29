/**
 * مفاتيح كتالوج نصوص إعلاناتي (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 3؛ مواصفة الشاشات S-01/S-02/S-09
 * والكونسبت §15): فصل DOC-034 بعد أن دخل الكتالوج الموحد شريط WATCH —
 * مفاتيح الموجة في ملفها المنفصل حتى يعيدها الكتالوج الموحد في موجته.
 * كل نص حرفي من المواصفة بمفتاح mk.ml.* — لا مفتاح بلا نص مقابل في
 * myListingsAr.ts (النوع يفرضه) والعكس (اختبار الكتالوج).
 */

export const MK_MY_LISTINGS_STRING_KEYS = [
  // ─── S-01: الرأس والحالة الفارغة للمسجل الذي لم ينشر ───
  "mk.ml.title", // «إعلاناتي» — المربع h1
  "mk.ml.start_selling", // «ابدأ البيع في السوق.»
  "mk.ml.start_listings", // «اعرض ما تبيعه لأصحاب المشاريع في الأردن.»
  "mk.ml.start_phone", // «يتوصلون معك مباشرة باتصال أو واتساب.»
  "mk.ml.start_eye", // «ترى كم شخصاً شاهد إعلانك وتواصل معك.»
  // ─── S-01: صفّا البيانات والتوثيق ───
  "mk.ml.vendor_data", // «بيانات المورد»
  "mk.ml.verification", // «التوثيق»
  "mk.ml.verify_none", // «غير موثّق»
  "mk.ml.verify_pending", // «قيد المراجعة»
  "mk.ml.verify_done", // «موثّق»
  "mk.ml.verify_rejected", // «لم يُقبل»
  "mk.ml.verify_none_line", // «وثّق نشاطك لتظهر شارة "موثّق" على إعلاناتك.»
  "mk.ml.verify_pending_line", // «نراجع الوثيقة.»
  // ─── S-01: «آخر 30 يوماً» والتبويبات ───
  "mk.ml.last30", // «آخر 30 يوماً»
  "mk.ml.metric_published", // «منشورة»
  "mk.ml.metric_views", // «مشاهدات»
  "mk.ml.metric_contacts", // «تواصل»
  "mk.ml.tab_published", // «منشورة»
  "mk.ml.tab_action", // «تحتاج إجراء»
  "mk.ml.tab_review", // «قيد المراجعة»
  "mk.ml.tab_drafts", // «مسودات»
  "mk.ml.tab_paused", // «موقوفة»
  "mk.ml.tab_with_count", // «{التبويب} ({N})»
  // ─── S-01: الحالات الفارغة والبحث ───
  "mk.ml.empty_published", // «لا إعلانات منشورة.»
  "mk.ml.empty_action", // «لا شيء يحتاج إجراء.»
  "mk.ml.empty_review", // «لا إعلانات قيد المراجعة.»
  "mk.ml.empty_drafts", // «لا مسودات.»
  "mk.ml.empty_paused", // «لا إعلانات موقوفة.»
  "mk.ml.search_placeholder", // «ابحث في إعلاناتك»
  "mk.ml.search_no_match", // «لا إعلانات تطابق "{النص}".»
  "mk.ml.search_line", // «بحث: {النص}»
  "mk.ml.search_clear", // «امسح البحث»
  // ─── 3.1: تسميات الحالات (شارة الصف) والوسم الإضافي ───
  "mk.ml.status_draft", // «مسودة»
  "mk.ml.status_pending", // «قيد المراجعة»
  "mk.ml.status_needs_edit", // «يحتاج تعديلاً»
  "mk.ml.status_rejected", // «مرفوض»
  "mk.ml.status_published", // «منشور»
  "mk.ml.status_needs_confirm", // «يحتاج تأكيد التوفر»
  "mk.ml.status_hidden", // «مخفي لعدم التأكيد»
  "mk.ml.status_paused", // «موقوف»
  "mk.ml.status_admin", // «موقوف من الإدارة»
  "mk.ml.revision_pending", // «تعديل قيد المراجعة» — extraStatus (§17.4)
  // ─── 2.1.9: meta الصف بحسب الحالة ───
  "mk.ml.meta_stats", // «المشاهدات {N} · التواصل {N}» (30 يوماً)
  "mk.ml.meta_hide_in",
  "mk.ml.days_one",
  "mk.ml.days_two",
  "mk.ml.days_few",
  "mk.ml.days_many",
  "mk.ml.days_hundred", // «يُخفى بعد {N} أيام إن لم تؤكد توفره.»
  "mk.ml.meta_hidden_at", // «أُخفي {التاريخ}.»
  "mk.ml.meta_reason", // «السبب: {السبب}»
  "mk.ml.meta_edited", // «آخر تعديل {الوقت}.»
  "mk.ml.ad_no", // «الإعلان {الرقم}» — كابتن الصف
  // ─── 3.1/جدول الأزرار: الأزرار السريعة وقائمة «⋯» ───
  "mk.ml.action_confirm", // «أكّد التوفر»
  "mk.ml.action_quick_update", // «تحديث سريع»
  "mk.ml.action_republish", // «أعد النشر»
  "mk.ml.action_restore", // «أعد الإظهار»
  "mk.ml.action_edit_resend", // «عدّل وأعد الإرسال»
  "mk.ml.action_complete", // «أكمل الإعلان»
  "mk.ml.action_edit", // «عدّل»
  "mk.ml.action_withdraw", // «اسحب إلى المسودات»
  "mk.ml.action_share", // «شارك»
  "mk.ml.action_pause", // «أوقف»
  "mk.ml.action_delete", // «احذف» — آخر «⋯» بنغمة problem
  "mk.ml.action_add", // «أضف إعلاناً» — ActionBar
  "mk.ml.a11y_more", // «خيارات أخرى، {العنوان}» — aria «⋯»
  "mk.ml.a11y_row", // «{العنوان}، {الحالة}، {السعر}، الإعلان {الرقم}، {التفاصيل}»
  "mk.ml.done", // «✓» في الزر (ح40) — سوق-68: بلا كلمة «تم»
  // ─── S-02: التحديث السريع ───
  "mk.ml.q.title", // «تحديث سريع»
  "mk.ml.q.subtitle", // «{العنوان} · الإعلان {الرقم}»
  "mk.ml.q.note", // «يسري فوراً بلا مراجعة، ويُحتسب تأكيداً للتوفر.»
  "mk.ml.q.price_unit", // «سعر {الوحدة}» — «سعر الكرتونة»
  "mk.ml.q.price_service", // «سعر الخدمة»
  "mk.ml.q.price_from", // «يبدأ من»
  "mk.ml.q.min_qty", // «أقل طلب»
  "mk.ml.q.multiplier", // «المضاعف»
  "mk.ml.q.availability", // «التوفر»
  "mk.ml.q.options", // «الخيارات»
  "mk.ml.q.save", // «احفظ»
  "mk.ml.q.save_option", // «احفظ الخيار» — ActionBar ورقة الخيار الثانية (S-02)
  "mk.ml.q.load_failed", // «تعذّر تحميل الإعلان.» — فشل قراءة عرض المالك عند فتح S-02
  "mk.ml.q.save_failed", // «تعذّر الحفظ. حاول مرة أخرى.» — سوق-10: فشل إرسال التحديث السريع يُعلن ولا يُغلق الورقة
  "mk.ml.action_failed", // «تعذّر إتمام الفعل. حاول مرة أخرى.» — سوق-10: فشل أفعال الصف (أكّد التوفر وأخواتها) يُعلن بNotice
  "mk.ml.listing_limit", // «بلغت حد الإعلانات المسموح لحسابك حالياً.» — ص10: 409 listing_limit_reached يعرض رسالة الحد لا الرسالة العامة
  "mk.ml.q.retry", // «أعد المحاولة»
  "mk.ml.q.other_note", // «لتغيير غير ذلك، استعمل "عدّل".»
  "mk.ml.q.changes", // «لديك تغييرات لم تُحفظ.» — الخروج بتغييرات (القرار 12)
  "mk.ml.q.keep_editing", // «تابع التعديل»
  "mk.ml.q.discard", // «تجاهل التغييرات»
  // ─── S-09: تأكيد الإيقاف والحذف ───
  "mk.ml.s9.pause_title", // «أوقف الإعلان؟»
  "mk.ml.s9.pause_body", // «يختفي من السوق حتى تعيد إظهاره.»
  "mk.ml.s9.pause", // «أوقف»
  "mk.ml.s9.pause_keep", // «ابقِه ظاهراً»
  "mk.ml.s9.delete_title", // «احذف الإعلان نهائياً؟»
  "mk.ml.s9.delete_body", // «سيُحذف الإعلان نهائياً ولن يظهر لأحد. لا يمكن التراجع.»
  "mk.ml.s9.delete", // «احذف نهائياً»
  "mk.ml.s9.delete_keep", // «لا تحذف»
] as const;
