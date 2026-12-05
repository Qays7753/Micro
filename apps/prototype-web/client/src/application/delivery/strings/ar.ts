/**
 * نصوص ديليفري v2 العربية (كتالوج dl.*) — النسخة الحرفية من مواصفة
 * التوصيل (micro-delivery-ux-spec.md): نصوص الإشعارات (§12)، والنصوص
 * الثابتة (§13)، ونصوص شاشات الأساس G-03/G-04/G-05 (§6). هذا الملف هو
 * المكان الوحيد لنصوص ديليفري العربية في الواجهة — لا نص عربي حرفي خارج
 * الكتالوج في نطاق ديليفري.
 *
 * المتغيرات {هكذا} كما سمّتها المواصفة نفسها؛ استثناء بلهجة الكلام (0.4 /
 * قرار المالك): رسائل واتساب (13.4) ونص المشاركة (13.3) — حرفية بلهجتها
 * من المواصفة.
 */
import type { DeliveryStringKey } from "./keys";

export const DL_STRINGS_AR: Record<DeliveryStringKey, string> = {
  // ─── بوابة المفتاح (خطة §3.2 — الحالة الصادقة المغلقة) ───
  "v2.closed.title": "التوصيل الجديد غير مفعّل بعد",
  "v2.closed.body": "هذه الشاشات الجديدة تُفتح مع الإطلاق. استعمل التوصيل القائم الآن.",
  "v2.closed.back": "التوصيل القائم",
  "v2.error.title": "طال التحميل. تحقق من الاتصال.",
  "v2.error.action": "حاول مرة أخرى",
  // ─── §6 G-03 الإشعارات ───
  "g03.title": "الإشعارات",
  "g03.empty": "لا توجد إشعارات.",
  "g03.mark_all_read": "علّم الكل مقروءاً",
  "g03.today": "اليوم",
  "g03.yesterday": "أمس",
  "g03.earlier": "سابقاً",
  "g03.unavailable": "لم يعد هذا الحجز متاحاً.",
  "g03.unavailable_ok": "حسناً",
  // ─── §6 G-04 تبديل الواجهة ───
  "g04.sheet_title": "بدّل إلى",
  "g04.driver_row": "كسائق",
  "g04.driver_row_requests": "{العدد} طلبات جديدة",
  "g04.driver_row_under_review": "تقديمك قيد المراجعة",
  "g04.become_driver": "قدّم كسائق",
  "g04.pending_count": "{العدد} بانتظار قرارك",
  // ─── §6 G-05 فعّل الإشعارات وجرّبها ───
  "g05.step1.title": "فعّل الإشعارات",
  "g05.step1.body": "تصلك الطلبات إشعارات. إن لم تصلك، لن تعرف بالطلب، والطلب الذي لا ترد عليه ينتهي.",
  "g05.step1.action": "فعّل الإشعارات",
  "g05.step1.later": "لاحقاً",
  "g05.ios.1": "اضغط زر المشاركة في أسفل Safari.",
  "g05.ios.2": 'اختر "إضافة إلى الشاشة الرئيسية".',
  "g05.ios.3": "افتح Micro من الأيقونة الجديدة.",
  "g05.step2.title": "جرّب الإشعار",
  "g05.step2.action": "أرسل إشعار تجربة",
  "g05.step2.question": "هل وصلك الإشعار؟",
  "g05.step2.yes": "نعم، وصل",
  "g05.step2.no": "لا، لم يصل",
  "g05.step2.android_hint": "تأكد أن إشعارات المتصفح غير مغلقة من إعدادات الهاتف.",
  "g05.step2.retry": "حاول مرة أخرى",
  "g05.denied.body": "الإشعارات مغلقة في المتصفح. افتحها من إعدادات المتصفح، ثم الإشعارات، وفعّل Micro.",
  "g05.denied.recheck": "جرّبت، تحقق مجدداً",
  "g05.banner.text": "الإشعارات مغلقة. قد تفوتك طلبات.",
  "g05.banner.action": "فعّلها",
  // ─── §12.1 اسم الواجهة ───
  "notify.ifc.project": "{اسم_المشروع}",
  "notify.ifc.driver": "كسائق في Micro",
  "notify.ifc.admin": "إدارة التوصيل",
  // ─── §12.2 لصاحب المشروع ───
  "notify.o.driver_confirmed": "أكّد {السائق} الحجز. الجلب {اليوم} الساعة {الوقت}.",
  "notify.o.driver_offered_other_price": "وافق {السائق} بـ {السعر} د. وافق على السعر ليتأكد الحجز.",
  "notify.o.driver_declined": "اعتذر {السائق} عن طلبك: {السبب}.",
  "notify.o.no_reply_reminder":
    "لم يرد {السائق} بعد على طلبك، والغرض جاهز {جاهز_من}. ذكّره، أو أرسل لسائق آخر.",
  "notify.o.request_expired": "انتهى طلبك إلى {السائق} لأنه لم يرد قبل وقت الوصول.",
  "notify.o.driver_cancelled_after_confirm": "ألغى {السائق} الحجز: {السبب}.",
  "notify.o.proposal_received": "اقترح {السائق} تغيير {التغيير}.",
  "notify.o.proposal_answered_yes": "وافق {السائق} على التغيير.",
  "notify.o.proposal_answered_no": "لم يوافق {السائق} على التغيير. يبقى الاتفاق الأول.",
  "notify.o.pickup_recorded": "استلم {السائق} الغرض.",
  "notify.o.pickup_recorded_full_day": "بدأ {السائق} اليوم.",
  "notify.o.delivered_recorded": "سلّم {السائق} الغرض إلى {المستلم}. أكّد إن كان كل شيء سليماً.",
  "notify.o.delivered_recorded_cod":
    "سلّم {السائق} الغرض إلى {المستلم}، واستلم {المبلغ} د. أكّد إن كان كل شيء سليماً.",
  "notify.o.auto_close_reminder":
    'سيصير الحجز مع {السائق} "مكتملاً" بعد 4 ساعات. إن كانت هناك مشكلة، سجّلها الآن.',
  "notify.o.delivery_failed_recorded": "تعذّر على {السائق} التسليم: {السبب}. اتصل به.",
  "notify.o.return_recorded": "أرجع {السائق} الغرض.",
  "notify.o.pickup_after_no_show": 'سجّل {السائق} أنه استلم الغرض. عاد الحجز إلى "مع السائق".',
  "notify.o.rating_reminder": "كيف كان {السائق}؟ قيّمه قبل {الوقت}.",
  "notify.o.money_handed": "سجّل {السائق} أنه سلّمك {المبلغ} د. أكّد إن استلمته.",
  "notify.o.moved_to_admin": "انتقل الحجز مع {السائق} إلى الإدارة، وستتواصل معك.",
  "notify.o.admin_decision": "قرار الإدارة على الحجز مع {السائق}: {الملاحظة}",
  "notify.o.admin_alert": "تنبيه من إدارة Micro: {النص}",
  "notify.o.project_delivery_suspended": "أُوقف حجز التوصيل لـ{المشروع}: {السبب}.",
  "notify.o.project_delivery_restored": "عاد حجز التوصيل لـ{المشروع}.",
  "notify.o.driver_suspended_booking_cancelled":
    "أُلغي حجزك مع {السائق} لأنه موقوف. احجز الطلب نفسه مع سائق آخر.",
  "notify.o.driver_suspended_goods_with_driver": "{السائق} موقوف، والحجز مستمر لأن الغرض معه. تأكد من غرضك.",
  // ─── §12.3 للسائق ───
  "notify.d.new_request": "طلب جديد من {المشروع} ليوم {التاريخ}: {من} ← {إلى}.",
  "notify.d.new_requests_batch": "لديك {N} طلبات جديدة.",
  "notify.d.request_modified": "عدّل {المشروع} طلبه ليوم {التاريخ}.",
  "notify.d.request_cancelled_before_reply": "ألغى {المشروع} طلبه ليوم {التاريخ}.",
  "notify.d.booking_cancelled_after_reply": "ألغى {المشروع} الحجز: {السبب}.",
  "notify.d.price_approved": "وافق {المشروع} على {السعر} د. الحجز مؤكد، والجلب {اليوم} {الوقت}.",
  "notify.d.price_rejected": "لم يوافق {المشروع} على سعرك، وأُلغي الطلب.",
  "notify.d.request_expired": "انتهى طلب {المشروع} ليوم {التاريخ}.",
  "notify.d.proposal_received": "اقترح {المشروع} تغيير {التغيير}.",
  "notify.d.proposal_answered_yes": "وافق {المشروع} على التغيير.",
  "notify.d.proposal_answered_no": "لم يوافق {المشروع} على التغيير. يبقى الاتفاق الأول.",
  "notify.d.completion_confirmed": "أكّد {المشروع} أن التوصيل اكتمل.",
  "notify.d.owner_recorded_delivery_and_payment":
    "سجّل {المشروع} أن الغرض وصل، وأن العميل دفع {المبلغ} د. إن لم يكن صحيحاً، بلّغ الإدارة.",
  "notify.d.no_show_recorded": "سجّل {المشروع} أنك لم تحضر. إن لم يكن صحيحاً، اعترض.",
  "notify.d.money_receipt_confirmed": "أكّد {المشروع} أنه استلم {المبلغ} د.",
  "notify.d.new_rating": "قيّمك {المشروع} بـ{N} نجوم.",
  "notify.d.pickup_reminder": "لديك غداً {N} عمليات جلب، أولها {الوقت} من {المنطقة}.",
  "notify.d.delivery_day_reminder": "لديك اليوم {N} توصيلات.",
  "notify.d.evening_reminder": "لديك {N} حجوزات تحتاج تحديثاً.",
  "notify.d.moved_to_admin": "انتقل الحجز مع {المشروع} إلى الإدارة، وستتواصل معك.",
  "notify.d.admin_decision": "قرار الإدارة على الحجز مع {المشروع}: {الملاحظة}",
  "notify.d.application_accepted": "قُبلت سائقاً في Micro. فعّل الإشعارات وابدأ.",
  "notify.d.application_rejected": "لم يُقبل طلبك: {السبب}. يمكنك التصحيح وإعادة التقديم.",
  "notify.d.profile_edit_accepted": "قُبل تعديلك على ملفك.",
  "notify.d.profile_edit_rejected": "لم يُقبل تعديلك: {السبب}.",
  "notify.d.evidence_expiring": "تنتهي {الوثيقة} بعد {N} يوماً. جدّدها وارفع النسخة الجديدة.",
  "notify.d.admin_alert": "تنبيه من إدارة Micro: {النص}",
  "notify.d.suspended": "حسابك كسائق موقوف: {السبب}.",
  "notify.d.reactivated": "عاد حسابك كسائق، وتظهر في الدليل من جديد.",
  "notify.d.project_suspended_impact": "{المشروع} موقوف عن الحجز. يمكنك إلغاء حجزك معه دون أن يُحتسب عليك.",
  // ─── §12.4 للإدارة ───
  "notify.a.driver_application": "تقديم سائق جديد: {الاسم} (السائق {الرقم})",
  "notify.a.driver_reapplication": "أعاد {الاسم} التقديم.",
  "notify.a.driver_profile_edit": "عدّل {الاسم} ملفه.",
  "notify.a.booking_moved_to_admin": "الحجز {رقم_الحجز} لديك: {السبب}",
  "notify.a.objection": "اعتراض على {الموضوع} في الحجز {رقم_الحجز}",
  "notify.a.report": "بلاغ على الحجز {رقم_الحجز}: {السبب}",
  "notify.a.repeat_signals": "بلغ {الاسم} {N} إشارات خلال 30 يوماً.",
  "notify.a.route_request": "طلب سائق لـ{من} ← {إلى}.",
  "notify.a.route_requests_batch": "{N} طلبات سائقين جديدة.",
  "notify.a.evidence_expiry_batch": "تنتهي وثائق {N} سائقين هذا الأسبوع.",
  // ─── إشعار التجربة (G-05) ───
  "notify.test.title": "إشعار تجربة",
  "notify.test.body": "هذا إشعار تجربة من Micro. إن وصلك، فالإشعارات تعمل.",
  // ─── §13.1 مسؤولية Micro ───
  "responsibility.text":
    "تصلك Micro بسائقين موثوقين، وتسجّل كل خطوة، وتتابع البلاغات، وتوقف المخالف. Micro ليست طرفاً في التوصيل، ولا تتحمل تعويض أي غرض أو مبلغ. الاتفاق والتعويض بين صاحب المشروع والسائق.",
  "responsibility.sheet.title": "قبل أول حجز",
  "responsibility.sheet.accept": "أوافق وأتابع",
  "responsibility.sheet.later": "ليس الآن",
  // ─── §13.2/13.3 ───
  "contact.remind_via_whatsapp": "ذكّره عبر واتساب",
  "profile.share_file": "شارك ملفي",
  // ─── §13.4 رسائل واتساب الجاهزة (بلهجة الكلام — الاستثناء المعتمد) ───
  "whatsapp.no_reply_reminder":
    "مرحبا {اسم_السائق}، أنا {اسم_صاحب_المشروع} من {اسم_المشروع}. بعتلك طلب توصيل على Micro، رقمه {رقم_الحجز}، من {منطقة_الجلب} لـ{منطقة_التسليم} يوم {تاريخ_التوصيل}. بتقدر ترد عليه من التطبيق: {رابط_الطلب}",
  "whatsapp.share_profile":
    "هاد ملفي كسائق على Micro. بتقدر تشوف أسعاري وخطوطي وتحجز معي من هون: {رابط_الملف}",
  "whatsapp.owner_to_driver_booking":
    "مرحبا {اسم_السائق}، معك {اسم_صاحب_المشروع} من {اسم_المشروع}. بخصوص طلب التوصيل رقم {رقم_الحجز} على Micro، من {منطقة_الجلب} لـ{منطقة_التسليم} يوم {تاريخ_التوصيل}.",
  "whatsapp.driver_to_owner_booking":
    "مرحبا {اسم_صاحب_المشروع}، معك {اسم_السائق}، السائق رقم {رقم_السائق} على Micro. بخصوص طلب التوصيل رقم {رقم_الحجز} من {اسم_المشروع}، من {منطقة_الجلب} لـ{منطقة_التسليم} يوم {تاريخ_التوصيل}.",
  "whatsapp.owner_to_driver_money":
    "مرحبا {اسم_السائق}، معك {اسم_صاحب_المشروع} من {اسم_المشروع}. بخصوص المبالغ اللي معك من توصيلاتنا على Micro: {المجموع} دينار، من الطلبات رقم {أرقام_الحجوزات}.",
  "whatsapp.driver_to_owner_money":
    "مرحبا {اسم_صاحب_المشروع}، معك {اسم_السائق}، السائق رقم {رقم_السائق} على Micro. معي إلك {المجموع} دينار من الطلبات رقم {أرقام_الحجوزات}. إمتى بناسبك أسلّمك ياهم؟",
  "whatsapp.driver_to_recipient":
    "مرحبا {اسم_المستلم}، معك {اسم_السائق}، سائق التوصيل لطلبك من {اسم_المشروع}. التوصيل {يوم_الوصول_بالكلام} {فترة_الوصول_بالكلام}. ممكن تبعتلي موقعك هون؟",
  "whatsapp.driver_to_recipient_cod": "المبلغ المطلوب عند الاستلام {المبلغ} دينار.",
  // ─── §13.5 أسطر السجل الدائم ───
  "log.request_sent": "أُرسل الطلب",
  "log.request_modified": "عدّل {المشروع} الطلب",
  "log.driver_agreed": "وافق {السائق} بـ {السعر} د، والجلب {الوقت}",
  "log.driver_declined": "اعتذر {السائق}: {السبب}",
  "log.price_approved": "وافق {المشروع} على {السعر} د",
  "log.price_rejected": "رفض {المشروع} السعر",
  "log.request_cancelled": "ألغى {المشروع} الطلب",
  "log.booking_cancelled": "ألغى {الطرف} الحجز: {السبب}",
  "log.proposal_sent": "اقترح {الطرف} {التغيير}",
  "log.pickup_recorded": "استلم {السائق} الغرض",
  "log.delivery_recorded": "سلّم {السائق} الغرض",
  "log.delivery_recorded_cod": "سلّم {السائق} الغرض، واستلم {المبلغ} د",
  "log.delivery_failed": "تعذّر التسليم: {السبب}",
  "log.return_recorded": "أرجع {السائق} الغرض",
  "log.money_handed_by_driver": "سجّل {السائق} أنه سلّم {المبلغ} د",
  "log.money_receipt_confirmed": "أكّد {المشروع} أنه استلم {المبلغ} د",
  "log.no_show_recorded": "سجّل {المشروع} أن السائق لم يحضر",
  "log.objection_filed": "اعترض {الطرف}",
  "log.completion_confirmed": "أكّد {المشروع} أن التوصيل اكتمل",
  "log.goods_arrived": "أكّد {المشروع} أن الغرض وصل",
  "log.goods_arrived_cod": "أكّد {المشروع} أن الغرض وصل، وسجّل أن العميل دفع {المبلغ} د",
  "log.rating_submitted": "قيّم {المشروع} السائق",
  "log.report_filed": "بلّغ {الطرف} الإدارة: {السبب}",
  "log.decision_reverted": "تراجع {المشروع} عن {القرار}",
  // ─── §13.5 — تسميات الأزرار (عمود «الزر» في الجدول) ───
  "log.btn.send_request": "أرسل الطلب",
  "log.btn.save_edit": "احفظ التعديل",
  "log.btn.agree_price": "وافق بـ {السعر} د",
  "log.btn.decline_request": "اعتذر عن الطلب",
  "log.btn.approve": "وافق",
  "log.btn.reject_and_cancel": "ارفض وألغِ الطلب",
  "log.btn.cancel_request_yes": "نعم، ألغِ الطلب",
  "log.btn.cancel_booking_yes": "نعم، ألغِ الحجز",
  "log.btn.send_proposal": "أرسل الاقتراح",
  "log.btn.picked_up_yes": "نعم، استلمت",
  "log.btn.record_delivery": "سجّل التسليم",
  "log.btn.delivered_yes": "نعم، وصّلت",
  "log.btn.record": "سجّل",
  "log.btn.record_return": "سجّل الإرجاع",
  "log.btn.handed_money_yes": "نعم، سلّمت {المجموع}",
  "log.btn.received_money_yes": "نعم، استلمت {المجموع}",
  "log.btn.received": "استلمت",
  "log.btn.no_show_yes": "نعم، لم يحضر",
  "log.btn.object": "اعترض",
  "log.btn.all_good": "كل شيء سليم",
  "log.btn.send_rating": "أرسل التقييم",
  "log.btn.send_report": "أرسل البلاغ",
  "log.btn.copy_booking_no": "انسخ رقم الحجز",
  "log.btn.undo": "تراجع",
};
