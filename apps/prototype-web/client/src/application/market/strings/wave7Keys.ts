/**
 * مفاتيح كتالوج نصوص الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 0؛ شاشة مراجعة الإدارة بالنموذج الجديد بالتصميم MK-28 المعتمد):
 * مفاتيح الشاشة الإدارية mk.adm.* في ملفها المنفصل (فصل DOC-034) حتى
 * يعيدها الكتالوج الموحد في موجته. نصوص المورد والمبلّغ (الجزء 9.1 و9.2)
 * حرفية كما في الموجة 6 (مفاتيح mk.notif.* القائمة — يكتبها الخادم في
 * mk_notification) ولا يُكتب هنا نص جديد يصل للمستخدم؛ نصوص 8.1 لأسباب
 * البلاغ و«النوع» للمورد من مفاتيح الموجات القائمة نفسها. ما بقي نصوص
 * الإدارة وحدها: التبويبات، وأزرار القرار، والتسميات — والأخطاء بالحقول
 * من الخادم كما في بقية السوق. لا مفتاح بلا نص مقابل في wave7Ar.ts (النوع
 * يفرضه) ولا نص مخترع يصل للمستخدم.
 */

export const MK_WAVE7_STRING_KEYS = [
  // ─── الإطار والتبويبات (MK-28) ───
  "mk.adm.title", // «مراجعة السوق» — عنوان الشاشة
  "mk.adm.doc_title", // document.title «مراجعة السوق · Micro»
  "mk.adm.tab_listings", // «الإعلانات»
  "mk.adm.tab_reports", // «البلاغات»
  "mk.adm.tab_verification", // «التوثيق»
  "mk.adm.tab_categories", // «الأقسام»
  "mk.adm.loading", // «جارٍ التحميل…»
  "mk.adm.error", // «تعذر التحميل الآن — أعد المحاولة.»
  "mk.adm.offline", // «أنت غير متصل. لم يُحفظ شيء.» — ص11: فشل الشبكة في قرار الإعلان وحفظ القائمة
  "mk.adm.retry", // «حاول مرة أخرى»
  "mk.adm.empty", // «لا شيء هنا بعد.» — حالات الفارغ للتبويبات
  "mk.adm.done", // «تم» — ✓ داخل الزر بعد القرار (0.7)
  "mk.adm.open_listing", // «افتح الإعلان» — سوق-23
  "mk.adm.cat_stop", // «أوقف» — سوق-23
  "mk.adm.cat_activate", // «فعّل» — سوق-23
  "mk.adm.cat_in_use", // «لا يوقف قسم عليه إعلانات ظاهرة ({N}).» — سوق-23
  "mk.s.vendor_listings", // «إعلانات {الاسم}» — سوق-30 (نقلت من keys.ts بمراجعة المالك (PR 477))
  "mk.d.stats_days7", // «7 أيام» — سوق-33
  "mk.d.stats_days30", // «30 يوماً» — سوق-33
  "mk.d.stats_range", // «المدى» — سوق-33
  "mk.d.option_min_order", // «أقل طلب {الكمية} · {التوفر}» — سوق-33
  "mk.adm.pay_label", // «الدفع» — سوق-22
  "mk.adm.delivery_label", // «التوصيل» — سوق-22
  "mk.adm.hours_label", // «ساعات التواصل» — سوق-22
  "mk.adm.hours_range", // «{الأيام} · {من}–{إلى}» — سوق-22
  "mk.adm.changed", // «تغيّر الإعلان، راجعه من جديد.» — سوق-21: القرار على صف تغيّر
  "mk.adm.stale", // «هذا العنصر لم يعد ينتظر قراراً.» — القرار على حالة تغيّرت (409)
  // ─── «بانتظارك»: عدّادات السوق الثلاثة (GET /queue) ───
  "mk.adm.awaiting_listings", // «إعلانات بانتظار المراجعة»
  "mk.adm.awaiting_reports", // «بلاغات مفتوحة»
  "mk.adm.awaiting_verification", // «توثيقات بانتظار المراجعة»
  "mk.adm.awaiting_open", // «افتح التبويب» — aria رابط العدّاد إلى تبويبه
  // ─── تبويب الإعلانات: القوائم الثلاث والبحث ───
  "mk.adm.sub_pending", // «للمراجعة»
  "mk.adm.sub_revisions", // «نسخ معدلة»
  "mk.adm.sub_published", // «منشورة»
  "mk.adm.search_placeholder", // «ابحث في المنشورة…»
  "mk.adm.count_listings", // «{N} إعلاناً» — سطر العدد
  "mk.adm.revision_tag", // «نسخة معدلة» — وسم البطاقة والصف
  // ─── شاشة القرار: المعاينة وبطاقة المورد والرقمان ───
  "mk.adm.vendor_card", // «المورد» — عنوان البطاقة
  "mk.adm.vendor_name", // «الاسم المعروض»
  "mk.adm.vendor_type", // «النوع»
  "mk.adm.vendor_trust", // «الثقة»
  "mk.adm.vendor_verification", // «التوثيق»
  "mk.adm.vendor_accepted_count", // «إعلانات مقبولة»
  "mk.adm.trust_new", // «مورد جديد» (§17.3 — لا تظهر للعامة؛ للإدارة وحدها)
  "mk.adm.trust_trusted", // «مورد موثوق» (§17.3)
  "mk.adm.phone_contact", // «رقم التواصل»
  "mk.adm.phone_whatsapp", // «رقم واتساب»
  "mk.adm.phone_new", // «رقم جديد لم يُتحقق» (§14.3 — وسم الرقم في التفاصيل)
  "mk.adm.phone_confirm", // «تم التحقق بالاتصال» — مربأ الاختيار قبل القبول
  "mk.adm.accept", // «اقبل»
  "mk.adm.accept_hint", // «تحقق من الرقم الجديد بالاتصال أولاً.» — تلميح «اقبل» المعطل
  "mk.adm.needs_edit", // «يحتاج تعديلاً»
  "mk.adm.reject", // «رفض»
  "mk.adm.reason_label", // «السبب»
  "mk.adm.reason_required", // «اكتب السبب.»
  // ─── شاشة القرار: تغييرات النسخة المعلّقة (سوق-12 — أمر market-part1) ───
  "mk.adm.changes_title", // «تغييرات النسخة المعدلة» — فوق المعاينة
  "mk.adm.change_row", // «{الحقل}: {القديم} ← {الجديد}» — سطر تغيير واحد
  "mk.adm.change_empty", // «—» — قيمة فارغة في سطر التغيير
  "mk.adm.change_title", // «العنوان»
  "mk.adm.change_description", // «الوصف»
  "mk.adm.change_price", // «السعر»
  "mk.adm.change_unit", // «الوحدة»
  "mk.adm.change_min_qty", // «أقل طلب»
  "mk.adm.change_contact_phone", // «رقم التواصل»
  "mk.adm.change_whatsapp_phone", // «رقم واتساب»
  "mk.adm.change_gallery", // «عدد الصور»
  "mk.adm.change_tiers", // «عدد الشرائح»
  "mk.adm.change_options", // «عدد الخيارات»
  "mk.adm.change_properties", // «عدد الخصائص»
  "mk.adm.suspend", // «أوقف» — في المنشورة وفي شاشة البلاغ
  "mk.adm.republish", // «أعد النشر» — فك الإيقاف في المنشورة
  // ─── تبويب البلاغات ───
  "mk.adm.report_subject", // «البلاغ» — عنوان الشاشة
  "mk.adm.report_details", // «تفاصيل المبلّغ المكتوبة»
  "mk.adm.reporter",
  "mk.adm.report_auto", // «بلاغ تلقائي» — سوق-20: البلاغ الآلي بلا مبلّغ
  "mk.adm.report_auto_line", // «بلاغ تلقائي: {النص}» — سوق-20 // «المبلّغ» — بحسابه (رابط صفحة الشخص في الإدارة)
  "mk.adm.report_open", // «مفتوح»
  "mk.adm.report_decided_action", // «اتُّخذ إجراء» — حالة القرار
  "mk.adm.report_decided_none", // «لم نجد مخالفة» — حالة القرار
  "mk.adm.report_note", // «ملاحظة (اختيارية)»
  "mk.adm.report_action", // «اتُّخذ إجراء» — زر القرار (18.1 حرفياً)
  "mk.adm.report_no_violation", // «لم نجد مخالفة» — زر القرار (18.1 حرفياً)
  "mk.adm.report_suspend_hint", // «إيقاف الإعلان فعل مستقل — سبب إلزامي.»
  // ─── تبويب التوثيق ───
  "mk.adm.vf_subject", // «توثيق النشاط» — عنوان الشاشة
  "mk.adm.vf_doc", // «الوثيقة» — الصورة من الرابط الموقّع عند الفتح
  "mk.adm.vf_doc_loading", // «جارٍ فتح الوثيقة…»
  "mk.adm.vf_doc_failed", // «تعذر فتح الوثيقة — أعد فتح التفاصيل.»
  "mk.adm.vf_state_none", // «غير موثّق» (§14.4)
  "mk.adm.vf_state_pending", // «قيد المراجعة» (§14.4)
  "mk.adm.vf_state_verified", // «موثّق» (§14.4)
  "mk.adm.vf_state_rejected", // «لم يُقبل» (§14.4)
  "mk.adm.vf_verify", // «وثّق»
  "mk.adm.vf_reject", // «لم يُقبل» — زر الرفض مع السبب
  // ─── تبويب الأقسام (§6.1) ───
  "mk.adm.cat_new", // «أضف قسماً» — زر الإضافة
  "mk.adm.cat_name_full", // «الاسم الكامل»
  "mk.adm.cat_name_short", // «الاسم المختصر»
  "mk.adm.cat_icon", // «الأيقونة»
  "mk.adm.cat_kind", // «النوع»
  "mk.adm.cat_kind_product", // «منتجات»
  "mk.adm.cat_kind_service", // «خدمات»
  "mk.adm.cat_kind_both", // «أخرى» — القسم الوحيد بلا نوع ثابت (§6.1)
  "mk.adm.cat_sort", // «الترتيب»
  "mk.adm.cat_active", // «مفعّل» — is_active
  "mk.adm.cat_save", // «احفظ»
  "mk.adm.cat_props", // «الخصائص» — حتى 3 لكل رئيسي (§6.3)
  "mk.adm.cat_prop_name", // «اسم الخاصية»
  "mk.adm.cat_prop_values", // «القيم» — قائمة قيم
  "mk.adm.cat_prop_add", // «أضف خاصية»
  "mk.adm.cat_limit_mains", // «الحد 20 قسماً رئيسياً.»
  "mk.adm.cat_limit_subs", // «الحد 8 أقسام فرعية لكل رئيسي.»
  "mk.adm.cat_limit_props", // «الحد 3 خصائص لكل قسم رئيسي.»
  "mk.adm.cat_limit_short", // «الاسم المختصر حتى 12 حرفاً.»
] as const;

export type MkWave7StringKey = (typeof MK_WAVE7_STRING_KEYS)[number];
