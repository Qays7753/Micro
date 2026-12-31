/**
 * نصوص الموجة 7 العربية (سوق Micro — أمر docs/market/orders/wave-7.md):
 * نصوص شاشة مراجعة الإدارة بالنموذج الجديد (MK-28) — التبويبات الأربعة
 * (الإعلانات والبلاغات والتوثيق والأقسام)، وأزرار القرار، والتسميات.
 * أفعال القرار ومصطلحات الحالات من الكونسبت حرفياً (§14.3 «رقم جديد لم
 * يُتحقق»، §14.4 الحالات، §17.3 «مورد جديد/موثوق»، §18.1 «اتُّخذ إجراء /
 * لم نجد مخالفة»، §6.1 «منتجات/خدمات/أخرى» والحدود)؛ نصوص المورد والمبلّغ
 * التي يكتبها الخادم حرفية من مفاتيح الموجة 6 (mk.notif.*) ولا تُكرر هنا.
 */

export const MK_WAVE7_STRINGS_AR = {
  // ─── الإطار والتبويبات (MK-28) ───
  "mk.adm.title": "مراجعة السوق",
  "mk.adm.doc_title": "مراجعة السوق · Micro",
  "mk.adm.tab_listings": "الإعلانات",
  "mk.adm.tab_reports": "البلاغات",
  "mk.adm.tab_verification": "التوثيق",
  "mk.adm.tab_categories": "الأقسام",
  "mk.adm.loading": "جارٍ التحميل…",
  "mk.adm.error": "تعذر التحميل الآن — أعد المحاولة.",
  /* ص11 (أمر 29/12/2026): فشل الشبكة في قرار الإعلان وحفظ القائمة —
   * رسالة الانقطاع الصادقة لا «أعد المحاولة» التي لن تنفع قبل عودة الاتصال. */
  "mk.adm.offline": "أنت غير متصل. لم يُحفظ شيء.",
  "mk.adm.retry": "حاول مرة أخرى",
  "mk.adm.empty": "لا توجد عناصر بعد.",
  "mk.adm.done": "تم",
  // ─── سوق-22 (أمر market-part1): أقسام المعاينة الناقصة ───
  // ─── سوق-23 (أمر market-part1): تفاصيل صغيرة في الإدارة ───
  "mk.adm.open_listing": "افتح الإعلان",
  "mk.adm.cat_stop": "أوقف",
  "mk.adm.cat_activate": "فعّل",
  "mk.adm.cat_in_use": "لا يمكن إيقاف قسم فيه إعلانات ظاهرة ({N}).",
  // ─── سوق-30/سوق-33 (أمر market-part1) — نقلت من ar.ts بمراجعة المالك (PR 477)
  // (حارس حجم الملفات) ───
  "mk.s.vendor_listings": "إعلانات {الاسم}",
  "mk.d.stats_days7": "7 أيام",
  "mk.d.stats_days30": "30 يوماً",
  "mk.d.stats_range": "المدى",
  "mk.d.option_min_order": "الحد الأدنى للطلب {الكمية} · {التوفر}",
  "mk.adm.pay_label": "الدفع",
  "mk.adm.delivery_label": "التوصيل",
  "mk.adm.hours_label": "ساعات التواصل",
  "mk.adm.hours_range": "{الأيام} · {من}–{إلى}",
  "mk.adm.changed": "تغيّر الإعلان، راجعه من جديد.",
  "mk.adm.stale": "هذا العنصر لم يعد ينتظر قراراً.",
  // ─── «بانتظارك»: عدّادات السوق الثلاثة (GET /queue) ───
  "mk.adm.awaiting_listings": "إعلانات بانتظار المراجعة",
  "mk.adm.awaiting_reports": "بلاغات مفتوحة",
  "mk.adm.awaiting_verification": "توثيقات بانتظار المراجعة",
  "mk.adm.awaiting_open": "افتح التبويب",
  // ─── تبويب الإعلانات ───
  "mk.adm.sub_pending": "للمراجعة",
  "mk.adm.sub_revisions": "نسخ معدلة",
  "mk.adm.sub_published": "منشورة",
  "mk.adm.search_placeholder": "ابحث في المنشورة…",
  "mk.adm.count_listings": "{N} إعلاناً",
  "mk.adm.revision_tag": "نسخة معدلة",
  // ─── شاشة القرار ───
  "mk.adm.vendor_card": "المورد",
  "mk.adm.vendor_name": "الاسم المعروض",
  "mk.adm.vendor_type": "النوع",
  "mk.adm.vendor_trust": "الثقة",
  "mk.adm.vendor_verification": "التوثيق",
  "mk.adm.vendor_accepted_count": "إعلانات مقبولة",
  "mk.adm.trust_new": "مورد جديد",
  "mk.adm.trust_trusted": "مورد موثوق",
  "mk.adm.phone_contact": "رقم التواصل",
  "mk.adm.phone_whatsapp": "رقم واتساب",
  "mk.adm.phone_new": "رقم جديد لم يُتحقق",
  "mk.adm.phone_confirm": "تم التحقق بالاتصال",
  "mk.adm.accept": "اقبل",
  "mk.adm.accept_hint": "تحقق من الرقم الجديد بالاتصال أولاً.",
  "mk.adm.needs_edit": "يحتاج تعديلاً",
  "mk.adm.reject": "رفض",
  "mk.adm.reason_label": "السبب",
  "mk.adm.reason_required": "اكتب السبب.",
  // ─── شاشة القرار: تغييرات النسخة المعلّقة (سوق-12 — أمر market-part1) ───
  "mk.adm.changes_title": "تغييرات النسخة المعدلة",
  "mk.adm.change_row": "{الحقل}: {القديم} ← {الجديد}",
  "mk.adm.change_empty": "—",
  "mk.adm.change_title": "العنوان",
  "mk.adm.change_description": "الوصف",
  "mk.adm.change_price": "السعر",
  "mk.adm.change_unit": "الوحدة",
  "mk.adm.change_min_qty": "الحد الأدنى للطلب",
  "mk.adm.change_contact_phone": "رقم التواصل",
  "mk.adm.change_whatsapp_phone": "رقم واتساب",
  "mk.adm.change_gallery": "عدد الصور",
  "mk.adm.change_tiers": "عدد الشرائح",
  "mk.adm.change_options": "عدد الخيارات",
  "mk.adm.change_properties": "عدد الخصائص",
  "mk.adm.suspend": "أوقف",
  "mk.adm.republish": "أعد النشر",
  // ─── تبويب البلاغات ───
  "mk.adm.report_subject": "البلاغ",
  "mk.adm.report_details": "التفاصيل التي كتبها المبلّغ",
  "mk.adm.reporter": "المبلّغ",
  // ─── سوق-20 (أمر market-part1): البلاغ الآلي ───
  "mk.adm.report_auto": "بلاغ تلقائي",
  "mk.adm.report_auto_line": "بلاغ تلقائي: {النص}",
  "mk.adm.report_open": "مفتوح",
  "mk.adm.report_decided_action": "اتُّخذ إجراء",
  "mk.adm.report_decided_none": "لم نجد مخالفة",
  "mk.adm.report_note": "ملاحظة (اختيارية)",
  "mk.adm.report_action": "اتُّخذ إجراء",
  "mk.adm.report_no_violation": "لم نجد مخالفة",
  "mk.adm.report_suspend_hint": "إيقاف الإعلان إجراء مستقل، ويتطلب كتابة السبب.",
  // ─── تبويب التوثيق ───
  "mk.adm.vf_subject": "توثيق النشاط",
  "mk.adm.vf_doc": "الوثيقة",
  "mk.adm.vf_doc_loading": "جارٍ فتح الوثيقة…",
  "mk.adm.vf_doc_failed": "تعذر فتح الوثيقة — أعد فتح التفاصيل.",
  "mk.adm.vf_state_none": "غير موثّق",
  "mk.adm.vf_state_pending": "قيد المراجعة",
  "mk.adm.vf_state_verified": "موثّق",
  "mk.adm.vf_state_rejected": "لم يُقبل",
  "mk.adm.vf_verify": "وثّق",
  "mk.adm.vf_reject": "لم يُقبل",
  // ─── تبويب الأقسام (§6.1) ───
  "mk.adm.cat_new": "أضف قسماً",
  "mk.adm.cat_name_full": "الاسم الكامل",
  "mk.adm.cat_name_short": "الاسم المختصر",
  "mk.adm.cat_icon": "الأيقونة",
  "mk.adm.cat_kind": "النوع",
  "mk.adm.cat_kind_product": "منتجات",
  "mk.adm.cat_kind_service": "خدمات",
  "mk.adm.cat_kind_both": "أخرى",
  "mk.adm.cat_sort": "الترتيب",
  "mk.adm.cat_active": "مفعّل",
  "mk.adm.cat_save": "احفظ",
  "mk.adm.cat_props": "الخصائص",
  "mk.adm.cat_prop_name": "اسم الخاصية",
  "mk.adm.cat_prop_values": "القيم",
  "mk.adm.cat_prop_add": "أضف خاصية",
  "mk.adm.cat_limit_mains": "الحد 20 قسماً رئيسياً.",
  "mk.adm.cat_limit_subs": "الحد 8 أقسام فرعية لكل رئيسي.",
  "mk.adm.cat_limit_props": "الحد 3 خصائص لكل قسم رئيسي.",
  "mk.adm.cat_limit_short": "الاسم المختصر حتى 12 حرفاً.",
} as const;
