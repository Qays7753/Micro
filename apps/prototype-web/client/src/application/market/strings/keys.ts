/**
 * مفاتيح كتالوج نصوص سوق Micro v2 (الموجة 1 — أمر docs/market/orders/wave-1.md
 * الخطوة 2؛ القاعدة من مواصفة الشاشات 0.4(7)): كل نص حرفي من المواصفة
 * بمفتاح يبدأ بـ«mk.» — شاشات التصفح (الجزء 6: M-01 إلى M-04 وM-16)،
 * والنصوص الثابتة (الجزء 10)، والوسوم (2.3.2)، والوقت النسبي (0.5(7))،
 * والعدد مع المعدود (10.6)، والمال بالكلمات لقارئ الشاشة (2.1.1).
 *
 * لا مفتاح هنا بلا نص مقابل في ar.ts (النوع Record يفرضه وقت البناء)
 * والعكس (اختبار الكتالوج يفرض التطابق). العناصر {هكذا} متغيرات تُعوّض
 * بـ tf() — أي متغير ناقص يرمي فشلاً مغلقاً (لا نص افتراضي ولا سقوط صامت).
 */

import { MK_EDITOR_STRING_KEYS } from "./editorKeys";
import { MK_MY_LISTINGS_STRING_KEYS } from "./myListingsKeys";
import { MK_WAVE6_STRING_KEYS } from "./wave6Keys";
import { MK_WAVE7_STRING_KEYS } from "./wave7Keys";

const MK_STRING_KEYS_BASE = [
  // ─── الشاشات والعناوين (الجزء 6) ───
  "mk.s.market", // «السوق» — مربع M-01 وهو h1
  "mk.s.all_categories", // «كل الأقسام» — M-02 وبلاطة M-01 الأخيرة
  "mk.s.results", // «النتائج» — مربع M-04
  "mk.s.latest", // «أحدث الإعلانات»
  "mk.doc.market", // document.title: «السوق · Micro» [قرار 3]
  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «وإن أمكن عنوان صفحة واحد
   * لكل شاشة»): عناوين الصفحات السبع التي بقيت بلا document.title — بنمط
   * mk.doc نفسه (اللاحقة « · Micro» داخل النص). */
  "mk.doc.categories", // document.title: «كل الأقسام · Micro» — M-02
  "mk.doc.category", // document.title: «قسم · Micro» — M-03 (العنوان ثابت والاسم في h1)
  "mk.doc.search", // document.title: «البحث في السوق · Micro» — M-16
  "mk.doc.results", // document.title: «النتائج · Micro» — M-04/M-06
  "mk.doc.listing", // document.title: «تفاصيل الإعلان · Micro» — M-09
  "mk.doc.my_listings", // document.title: «إعلاناتي · Micro» — S-01
  "mk.doc.editor", // document.title: «محرر الإعلان · Micro» — S-05
  // ─── صف الأفعال (M-01، القرار 2) ───
  "mk.qa.add", // «أضف إعلاناً» — الفعل الأبرز أولاً
  "mk.qa.mine", // «إعلاناتي»
  "mk.qa.saved", // M-11 (الموجة 6) — MK-10: «المحفوظة» — بلاطتها محذوفة من M-01 إلى موجتها؛ النص يبقى في الكتالوج غير مستعمل حتى تعود
  // ─── البحث (M-16) ───
  "mk.search.placeholder", // «ابحث في السوق»
  "mk.search.placeholder_in_category", // «ابحث في {القسم}» — مربع M-03
  "mk.search.recent", // «عمليات البحث الأخيرة»
  "mk.search.suggested", // «أقسام مقترحة»
  "mk.search.search_for", // «ابحث عن "{النص}"»
  "mk.search.search_in_category", // «ابحث عن "{النص}" في {القسم}»
  "mk.search.in_all_market", // «ابحث عن "{النص}" في كل السوق»
  "mk.search.remove_recent", // «احذف "{النص}"» — aria زر حذف عملية بحث
  "mk.search.back", // «رجوع» — aria زر الخروج من البحث
  "mk.search.clear", // «امسح البحث» — aria زر مسح النص
  // ─── البطاقة (2.1.1 / الكونسبت §9) ───
  "mk.card.save_aria",
  "mk.card.saved_notice", // ف32 (أمر 2/1/2027): ما حدث بعد حفظ البطاقة بيده // «احفظ الإعلان، {العنوان}» — قارئ الشاشة
  "mk.card.verified", // «موثّق» — قارئ الشاشة للشارة
  "mk.card.tag_unavailable", // «غير متوفر»
  "mk.card.tag_unavailable_full", // «غير متوفر مؤقتاً»
  "mk.card.tag_busy", // «مشغول»
  "mk.card.tag_busy_full", // «مشغول حالياً»
  "mk.card.tag_used",
  "mk.card.tag_new", // «مستعمل»
  "mk.card.tag_made_in_jordan", // «صنع في الأردن»
  "mk.card.stale", // «قد لا يكون محدّثاً»
  "mk.card.min_order", // «أقل طلب: {الكمية}»
  "mk.card.delivery_aria", // «يوصّل» — aria أيقونة التوصيل
  // ─── السعر (0.5 / 3.4) ───
  "mk.price.currency", // «د» — وحدة الدينار (سوق-75)
  "mk.search.h1", // «البحث في السوق» — سوق-85
  "mk.price.from", // «من» — حسب الكمية أو خيارات بأسعار
  "mk.price.starts_at", // «يبدأ من» — الخدمات
  "mk.price.on_contact", // «السعر عند التواصل»
  // ─── المال بالكلمات لقارئ الشاشة (2.1.1: «12 دينار و500 فلس») ───
  "mk.money.dinar_one", // «دينار واحد»
  "mk.money.dinar_two", // «ديناران»
  "mk.money.dinar_few", // «{N} دنانير» (3 إلى 10)
  "mk.money.dinar_rest", // «{N} دينار» (11 فأكثر — صيغة مثال المواصفة «12 دينار»)
  "mk.money.fils_zero", // بلا فلس — لا يُنطق
  "mk.money.fils_one", // «فلس واحد»
  "mk.money.fils_two", // «فلسان»
  "mk.money.fils_few", // «{N} فلوس» (3 إلى 10)
  "mk.money.fils_rest", // «{N} فلس» (11 فأكثر — «500 فلس»)
  "mk.money.and", // «و» — بين الدينار والفلس بلا مسافة قبله
  // ─── الوقت النسبي (0.5(7) / الكونسبت §9) ───
  "mk.time.now", // «الآن»
  "mk.time.minute_one", // «منذ دقيقة»
  "mk.time.minute_two", // «منذ دقيقتين»
  "mk.time.minutes_few", // «منذ {N} دقائق» (3 إلى 10)
  "mk.time.minute_many", // «منذ {N} دقيقة» (11 إلى 59)
  "mk.time.hour_one", // «منذ ساعة»
  "mk.time.hour_two", // «منذ ساعتين»
  "mk.time.hours_few", // «منذ {N} ساعات» (3 إلى 10)
  "mk.time.hour_many", // «منذ {N} ساعة» (11 إلى 23)
  "mk.time.yesterday", // «أمس»
  "mk.time.day_two", // «منذ يومين»
  "mk.time.days_few", // «منذ {N} أيام» (3 إلى 6)
  // ─── العدد مع المعدود (10.6) ───
  "mk.count.listing_none", // «لا إعلانات»
  "mk.count.listing_one", // «إعلان واحد»
  "mk.count.listing_two", // «إعلانان»
  "mk.count.listing_few", // «{N} إعلانات» (3 إلى 10)
  "mk.count.listing_many", // «{N} إعلاناً» (11 إلى 99)
  "mk.count.listing_hundred", // «{N} إعلان» (100 فأكثر)
  "mk.count.view_listing_one", // «عرض إعلان واحد»
  "mk.count.view_listing_two", // «عرض إعلانين»
  "mk.count.view_listing_few", // «عرض {N} إعلانات»
  "mk.count.view_listing_many", // «عرض {N} إعلاناً»
  "mk.count.view_listing_hundred", // «عرض {N} إعلان»
  "mk.count.view_listing_none", // «لا نتائج» — زر الورقة عند الصفر (10.6)
  // ─── M-08: المدينة والمنطقة (الموجة 2 — الخطوة 5) ───
  "mk.loc.sheet_title", // «الموقع» — رأس الورقة (filter/cities)
  "mk.loc.sheet_picker_title", // «الموقع» — رأس وضع picker («أين مشروعك؟» يمر عنواناً)
  "mk.loc.search", // «ابحث عن مدينة أو منطقة»
  "mk.loc.search_cities", // «ابحث عن مدينة» — وضع cities
  "mk.loc.search_in_city", // «ابحث في مناطق {المدينة}» — صفحة المدينة
  "mk.loc.no_match", // «لا مكان بهذا الاسم.»
  "mk.loc.city_label", // «مدينة» — صف المدينة في نتائج البحث «عمان · مدينة»
  "mk.loc.whole_city", // «كل المدينة» — ملخص اختيار المدينة الكاملة
  "mk.loc.one_area", // «منطقة واحدة» — ملخص المدينة
  "mk.loc.two_areas", // «منطقتان» — ملخص المدينة
  "mk.loc.n_areas", // «{N} مناطق» — ملخص المدينة
  "mk.loc.all_city", // «كل {المدينة}» — أول صف صفحة المدينة
  "mk.loc.top_areas", // «الأكثر إعلانات»
  "mk.loc.all_areas", // «كل المناطق»
  "mk.loc.other", // «أخرى» — آخر المناطق
  "mk.loc.show_empty_areas", // «عرض المناطق التي لا إعلانات فيها ({N})»
  "mk.loc.all_cities", // «كل المدن» — أول صف في cities
  "mk.loc.confirm", // «اعتمد» — الأساسي في cities
  "mk.loc.where_project", // «أين مشروعك؟» — سؤال «منطقتي» (MK-13)
  "mk.f.clear", // «امسح» — شريط M-05/M-08
  "mk.f.view_results", // «عرض النتائج» — بلا رقم عند فشل العد (M-05)
  // ─── الموجة 2 الخطوة 6: أوراق الفلاتر M-05/M-06/M-07 والرقائق ───
  "mk.f.all", // «كل الفلاتر» — عنوان M-06
  "mk.f.view_all", // «عرض الكل ({N})» — أول 6 قيم في M-05 (ح14)
  "mk.f.my_location", // «منطقتي» — أول صف في ورقة «يوصّل إلى»
  "mk.f.my_location_city", // «منطقتي ({المدينة})» — الصف مع مدينة محفوظة
  "mk.f.change", // «غيّر» — بجانب «منطقتي» (M-05)
  "mk.sort.label", // «الترتيب» — عنوان قسم الترتيب في M-06
  "mk.sort.title", // «ترتيب النتائج» — عنوان M-07
  "mk.sort.nearest", // «الأقرب» — §10.4
  "mk.sort.nearest_to", // «إلى {المدينة}» — كابشن الأقرب مع «منطقتي»
  "mk.sort.nearest_need", // «حدّد منطقتك أولاً» — بلا «منطقتي»
  "mk.sort.most_contacted", // «الأكثر تواصلاً» — §10.4
  "mk.sort.most_contacted_caption", // «في آخر 30 يوماً» — كابشن الأكثر تواصلاً
  "mk.f.name.location", // «الموقع» — اسم رقاقة/فلتر الموقع
  "mk.f.name.deliver", // «يوصّل إلى» — منتجات
  "mk.f.name.deliver_services", // «يخدم في» — خدمات (§3.9)
  "mk.f.name.payment", // «طرق الدفع»
  "mk.f.name.price", // «التسعير»
  "mk.f.name.condition", // «الحالة» — أقسام المنتجات
  "mk.f.name.availability", // «التوفر»
  "mk.f.name.since", // «وقت النشر»
  "mk.f.name.category", // «القسم» — M-04
  "mk.fq.city", // «المدينة» — رقاقة M-01 السريعة
  "mk.fq.deliver_my", // «يوصّل لمنطقتي» — رقاقة M-01 السريعة
  "mk.fq.verified", // «موثّق» — رقاقة M-01 السريعة
  "mk.fq.deferred", // «دفع آجل» — رقاقة M-01 السريعة
  // ─── M-01 ───
  "mk.home.view_all", // «عرض الكل»
  "mk.home.empty_title", // «السوق في بدايته.»
  "mk.home.empty_body", // «كن من أول الموردين واعرض ما تبيعه لأصحاب المشاريع.»
  // ─── M-03 ───
  "mk.chips.all", // «الكل» — أول وسم فرعي
  "mk.empty.category", // «لا إعلانات في {القسم} بعد.»
  "mk.empty.subcategory", // «لا إعلانات في {الفرع} بعد.»
  "mk.empty.show_all_category", // «اعرض كل {القسم}»
  "mk.empty.browse_other", // «تصفح أقساماً أخرى»
  // ─── M-04 ───
  "mk.results.search_line", // «بحث: {النص}»
  "mk.results.in_category_only", // «النتائج في {القسم} فقط.» — بحث داخل قسم
  "mk.results.search_all_market", // «ابحث في كل السوق» — يزيل فلتر القسم
  "mk.sort.newest", // «الأحدث» — الخيار الوحيد الآن (الموجة 2 للورقة)
  "mk.empty.no_results", // «لا نتائج لـ"{النص}".»
  "mk.empty.no_results_hint", // «جرّب كلمة أخرى أو تصفح الأقسام.»
  "mk.empty.no_filters", // «لا نتائج بهذه الفلاتر.»
  "mk.a.clear_filters", // «امسح الفلاتر»
  // ─── قيم الفلاتر (الموجة 2 — §10.3 تسميات القيم للرقائق والسطر المطبق) ───
  "mk.f.pay.cash", // «نقداً»
  "mk.f.pay.cliq", // «CliQ أو تحويل»
  "mk.f.pay.deferred", // «آجل»
  "mk.f.pay.checks", // «شيكات»
  "mk.f.price.fixed", // «سعر ثابت»
  "mk.f.price.tiered", // «حسب الكمية»
  "mk.f.price.from", // «يبدأ من»
  "mk.f.price.contact", // «السعر عند التواصل»
  "mk.f.cond.new", // «جديد»
  "mk.f.cond.used", // «مستعمل»
  "mk.f.avail.available", // «متوفر»
  "mk.f.avail.on_order", // «حسب الطلب»
  "mk.f.avail.busy", // «مشغول حالياً» — قيمة الفلتر للخدمات
  "mk.f.since.24h", // «آخر 24 ساعة»
  "mk.f.since.week", // «آخر أسبوع»
  "mk.f.since.month", // «آخر شهر»
  "mk.f.verified_only", // «موثّق فقط» — مفتاح M-06 وسطر المطبق
  // ─── الفلاتر المشتركة (الموجة 2 — الخطوة 4: الرقائق والورقة والسطر) ───
  "mk.sheet.close", // «إغلاق» — aria زر «✕» في رأس الورقة
  "mk.f.all_with_count", // «كل الفلاتر · {N}» — رقاقة الصف الأولى
  "mk.f.remove_filter", // «أزل {الفلتر}» — aria زر «✕» إزالة فلتر مطبق
  "mk.f.clear_all", // «امسح الكل» — آخر سطر الفلاتر المطبقة وشريط M-06
  "mk.a11y.filter_row", // «الفلاتر» — aria لمجموعة صف الفلاتر
  "mk.a11y.applied_filters", // «الفلاتر المطبقة» — aria للسطر المطبق
  // ─── الحالات العامة (0.7) ───
  "mk.load.loading", // 6.6 (SYS-46): نص مكوّن التحميل الواحد
  "mk.load.error_title", // «تعذّر تحميل السوق.»
  "mk.load.error_hint", // «تحقق من الاتصال ثم أعد المحاولة.»
  "mk.load.retry", // «أعد المحاولة»
  "mk.load.more_error", // «تعذّر تحميل المزيد.»
  "mk.save.error", // «تعذّر الحفظ. حاول مرة أخرى.» — سوق-34
  "mk.cat.missing", // «هذا القسم غير متاح.» — سوق-51
  "mk.f.name.properties", // «الخصائص» — سوق-46
  "mk.empty.remove_one", // 'أزل "{الفلتر}" لترى إعلاناً واحداً' — سوق-46
  "mk.empty.remove_two", // 'أزل "{الفلتر}" لترى إعلانين' — سوق-46
  "mk.empty.remove_few", // 'أزل "{الفلتر}" لترى {N} إعلانات' — سوق-46
  "mk.empty.remove_many", // 'أزل "{الفلتر}" لترى {N} إعلاناً' — سوق-46
  "mk.card.own", // «إعلانك» — سوق-50
  "mk.home.recently_viewed", // «شاهدتها مؤخراً» — سوق-47
  "mk.d.all_cities", // «كل المدن» — سوق-59
  "mk.count.city_other_one", // «ومدينة أخرى» — سوق-61
  "mk.count.city_other_two", // «ومدينتين أخريين» — سوق-61
  "mk.count.city_other_few", // «و{N} مدن أخرى» — سوق-61
  "mk.count.city_other_many", // «و{N} مدينة أخرى» — سوق-61
  "mk.ed.option_name_duplicate", // «هذا الاسم مستعمل في خيار آخر.» — سوق-64
  "mk.ed.option_price_invalid", // «سعر غير صالح: أكبر من صفر وحتى 3 منازل.» — سوق-64
  "mk.ed.option_min_qty_invalid", // «أقل طلب أكبر من صفر.» — سوق-64
  "mk.ed.s3.name_reverifies", // «تغيير الاسم يعيد التوثيق إلى المراجعة.» — سوق-65
  // ─── الزائر (M-01: GuestShell وزر Google) ───
  "mk.guest.signin", // «الدخول عبر Google»
  // ─── قارئ الشاشة: أسماء المجموعات ───
  "mk.a11y.quick_actions", // «العمليات السريعة»
  "mk.a11y.sections", // «الأقسام»
  "mk.a11y.grid", // «شبكة الإعلانات»
  "mk.a11y.tiles", // «بلاطات الأقسام»
  // ─── رأس المربع الفرعي ───
  "mk.nav.back", // «رجوع» — aria زر الرجوع في الشاشات الفرعية
  // ─── صيغ الوحدات السبع عشرة (3.6 — «لكل وحدة ثلاث صيغ في الكتالوج») ───
  "mk.unit.piece.singular",
  "mk.unit.piece.plural",
  "mk.unit.piece.definite",
  "mk.unit.carton.singular",
  "mk.unit.carton.plural",
  "mk.unit.carton.definite",
  "mk.unit.box.singular",
  "mk.unit.box.plural",
  "mk.unit.box.definite",
  "mk.unit.pack.singular",
  "mk.unit.pack.plural",
  "mk.unit.pack.definite",
  "mk.unit.dozen.singular",
  "mk.unit.dozen.plural",
  "mk.unit.dozen.definite",
  "mk.unit.bag.singular",
  "mk.unit.bag.plural",
  "mk.unit.bag.definite",
  "mk.unit.sack.singular",
  "mk.unit.sack.plural",
  "mk.unit.sack.definite",
  "mk.unit.roll.singular",
  "mk.unit.roll.plural",
  "mk.unit.roll.definite",
  "mk.unit.board.singular",
  "mk.unit.board.plural",
  "mk.unit.board.definite",
  "mk.unit.kilo.singular",
  "mk.unit.kilo.plural",
  "mk.unit.kilo.definite",
  "mk.unit.ton.singular",
  "mk.unit.ton.plural",
  "mk.unit.ton.definite",
  "mk.unit.liter.singular",
  "mk.unit.liter.plural",
  "mk.unit.liter.definite",
  "mk.unit.gallon.singular",
  "mk.unit.gallon.plural",
  "mk.unit.gallon.definite",
  "mk.unit.meter.singular",
  "mk.unit.meter.plural",
  "mk.unit.meter.definite",
  "mk.unit.square_meter.singular",
  "mk.unit.square_meter.plural",
  "mk.unit.square_meter.definite",
  "mk.unit.cubic_meter.singular",
  "mk.unit.cubic_meter.plural",
  "mk.unit.cubic_meter.definite",
  "mk.unit.set.singular",
  "mk.unit.set.plural",
  "mk.unit.set.definite",

  // ─── الموجة 3: التفاصيل (M-09) — أمر docs/market/orders/wave-3.md ───
  "mk.d.gallery_label",
  "mk.d.ad_no",
  "mk.d.quick_update",
  "mk.d.loc_label",
  "mk.d.avail_label",
  "mk.d.edit",
  "mk.d.stats_views",
  "mk.d.stats_contacts",
  "mk.d.stats_saves",
  "mk.d.stats_calls",
  "mk.d.stats_whatsapp",
  "mk.d.image_aria",
  "mk.d.viewer_count",
  "mk.d.viewer_close",
  "mk.d.ctx_title",
  "mk.d.more",
  "mk.d.more_share",
  "mk.d.more_report",
  "mk.d.reported_line",
  "mk.d.reported_caption",
  "mk.d.views_one",
  "mk.d.views_two",
  "mk.d.views_few",
  "mk.d.views_many",
  "mk.d.views_hundred",
  "mk.d.fresh_confirm",
  "mk.d.fresh_out",
  "mk.d.fresh_busy",
  "mk.d.price_tiered_title",
  "mk.d.price_on_contact_title",
  "mk.d.qty_label",
  "mk.d.estimate",
  "mk.d.min_order_note",
  "mk.d.multiplier_note",
  "mk.d.estimate_disclaimer",
  "mk.d.tier_qty",
  "mk.d.tier_qty_col",
  "mk.d.tier_unit_price",
  "mk.d.tier_matched_aria",
  "mk.d.kv_location",
  "mk.d.kv_min_order",
  "mk.d.kv_availability",
  "mk.d.kv_delivery",
  "mk.d.kv_service",
  "mk.d.kv_payment",
  "mk.d.kv_clock",
  "mk.d.avail_available",
  "mk.d.avail_on_order",
  "mk.d.avail_out",
  "mk.d.avail_busy",
  "mk.d.deliver_to",
  "mk.d.deliver_all_cities",
  "mk.d.pickup_only",
  "mk.d.serves_in",
  "mk.d.serves_all_cities",
  "mk.d.hours_any",
  "mk.d.hours_now",
  "mk.d.hours_off",
  "mk.d.supplier_aria",
  "mk.d.member_since",
  "mk.d.other_listings",
  "mk.d.options_title",
  "mk.d.option_min",
  "mk.d.show_all_options",
  "mk.d.show_less",
  "mk.d.description_title",
  "mk.d.show_more",
  "mk.d.similar_title",
  "mk.d.broker_note",
  "mk.d.gone_title",
  "mk.d.gone_back",
  // ─── الموجة 3: طلب الدخول (M-12 — 2.2.6) ───
  "mk.m12.contact",
  "mk.m12.save",
  "mk.m12.report",
  "mk.m12.add",
  "mk.m12.mine",
  "mk.m12.saved",
  "mk.m12.body",
  // ─── الموجة 3: نصيحة الأمان (M-13 — 10.3 حرفياً) ───
  "mk.m13.title",
  "mk.m13.text",
  "mk.m13.confirm",
  // ─── الموجة 3: البلاغ (M-14 — 8.1) ───
  "mk.m14.title",
  "mk.m14.caption",
  "mk.m14.reason_misleading",
  "mk.m14.reason_out_of_scope",
  "mk.m14.reason_spam",
  "mk.m14.reason_phone_dead",
  "mk.m14.reason_fraud",
  "mk.m14.reason_other",
  "mk.m14.details_label",
  "mk.m14.details_optional",
  "mk.m14.details_error",
  "mk.m14.submit",
  "mk.m14.submit_failed", // سوق-10: فشل إرسال البلاغ يُعلن والورقة تبقى
  "mk.m14.submitted", // ص9: النجاح يُعلن داخل الورقة ولا تُغلق صامتة
  // ─── الموجة 3: هل وصلت للمورد؟ (M-15 — 8.2) ───
  "mk.m15.title",
  "mk.m15.yes",
  "mk.m15.no",
  "mk.m15.what_happened",
  "mk.m15.reason_no_answer",
  "mk.m15.reason_wrong_number",
  "mk.m15.reason_unavailable",
  "mk.m15.reason_other",
  "mk.m15.submit",
  "mk.m15.submit_failed", // سوق-10: فشل إرسال إجابة الوصول يُعلن والورقة تبقى
  // ─── الموجة 3: المشاركة (10.2) والنسخ ───
  "mk.share.title",
  "mk.share.device_text",
  "mk.share.device",
  "mk.share.copy_link",
  "mk.share.link_copied",
  // ─── الموجة 3: شريط التواصل (2.1.7) ───
  "mk.cb.call",
  "mk.cb.whatsapp",
  "mk.cb.out_of_hours",
  "mk.cb.daily_limit",
  "mk.cb.copy_number",
  "mk.cb.number_copied",
  "mk.cb.fetch_failed",
  "mk.cb.sheet_title",
  "mk.cb.region",
  "mk.cb.no_call_device",
] as const;

export const MK_STRING_KEYS = [
  ...MK_STRING_KEYS_BASE,
  ...MK_EDITOR_STRING_KEYS,
  ...MK_MY_LISTINGS_STRING_KEYS,
  /* الموجة 6 (أمر wave-6.md الخطوة 2): المحفوظة والتنبيهات وS-04 وS-10. */
  ...MK_WAVE6_STRING_KEYS,
  /* الموجة 7 (أمر wave-7.md الخطوة 0): شاشة مراجعة الإدارة (mk.adm.*) —
   * التبويبات الأربعة وأزرار القرار والتسميات (MK-28). */
  ...MK_WAVE7_STRING_KEYS,
] as const;

export type MkStringKey = (typeof MK_STRING_KEYS)[number];
export type MkBaseStringKey = (typeof MK_STRING_KEYS_BASE)[number];
