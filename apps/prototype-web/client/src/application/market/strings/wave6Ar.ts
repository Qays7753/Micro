/**
 * نصوص الموجة 6 العربية (سوق Micro — أمر docs/market/orders/wave-6.md):
 * النصوص الحرفية من المواصفة — M-11 (المحفوظة)، والجزء 9 كاملاً (9.1
 * للمورد و9.2 للمبلّغ)، وS-04 (توثيق النشاط)، وS-10 (دعوة الشاشة
 * الرئيسية)، ومركز تنبيهات السوق بشكل G-03 المعتمد «كما هو». لا نص
 * مخترع — ما ليس في المواصفة يُسأل عنه في التقرير.
 */

export const MK_WAVE6_STRINGS_AR = {
  // ─── M-11: المحفوظة ───
  "mk.m11.title": "المحفوظة",
  "mk.m11.remove": "أزل",
  "mk.m11.unavailable": "لم يعد متاحاً",
  "mk.m11.price_changed": "تغيّر السعر",
  "mk.m11.empty_title": "لا إعلانات محفوظة بعد.",
  "mk.m11.empty_body": "احفظ الإعلانات لترجع إليها بسرعة.",
  "mk.m11.browse": "تصفح السوق",
  // ─── مركز تنبيهات السوق (G-03 كما هو) ───
  "mk.nc.title": "تنبيهات السوق",
  "mk.nc.today": "اليوم",
  "mk.nc.yesterday": "أمس",
  "mk.nc.earlier": "سابقاً",
  "mk.nc.mark_all_read": "علّم الكل مقروءاً",
  "mk.nc.empty": "لا توجد إشعارات.",
  "mk.nc.scope": "السوق",
  "mk.nc.unread_aria": "غير مقروء",
  "mk.a11y.bell": "التنبيهات",
  "mk.doc.notifications": "تنبيهات السوق · Micro",
  // ─── نصوص التنبيهات (الجزء 9 — حرفية) ───
  "mk.notif.moderation_published": "نُشر إعلانك {العنوان} في السوق.",
  "mk.notif.moderation_needs_edit": "إعلانك {العنوان} يحتاج تعديلاً قبل النشر.",
  "mk.notif.moderation_rejected": "لم يُقبل إعلانك {العنوان}. اطّلع على السبب.",
  "mk.notif.moderation_suspended": "أوقفت الإدارة إعلانك {العنوان}. اطّلع على السبب.",
  "mk.notif.file_verified": 'وُثّق نشاطك. تظهر شارة "موثّق" على إعلاناتك.',
  "mk.notif.file_rejected": "لم يُقبل التوثيق. اطّلع على السبب.",
  "mk.notif.promotion": "إعلاناتك الجديدة ستُنشر فوراً.",
  "mk.notif.fresh_day25": "أكّد توفر {العنوان} ليبقى ظاهراً.",
  "mk.notif.fresh_day55": "سيُخفى {العنوان} بعد 5 أيام إن لم تؤكد توفره.",
  "mk.notif.expired": "أُخفي {العنوان} لعدم تأكيد التوفر. أعد نشره بضغطة.",
  "mk.notif.report_action": "راجعنا بلاغك عن الإعلان {الرقم}، واتخذنا إجراءً.",
  "mk.notif.report_no_violation": "راجعنا بلاغك عن الإعلان {الرقم}، ولم نجد مخالفة.",
  // ─── S-04: توثيق النشاط ───
  "mk.vf.title": "وثّق نشاطك",
  "mk.vf.body":
    'ارفع صورة السجل التجاري أو رخصة المهن. تراجعها الإدارة، ولا يراها أحد غيرها. بعد القبول تظهر شارة "موثّق" على إعلاناتك.',
  "mk.vf.doc_type": "نوع الوثيقة",
  "mk.vf.doc_commercial": "السجل التجاري",
  "mk.vf.doc_license": "رخصة المهن",
  "mk.vf.photo": "صورة الوثيقة",
  "mk.vf.photo_hint": "صورة واضحة للوثيقة كاملة.",
  "mk.vf.submit": "أرسل للتوثيق",
  "mk.vf.resubmit": "أعد الرفع",
  "mk.vf.rejected_banner": "لم تُقبل الوثيقة: {السبب}.",
  "mk.vf.pending_body": "نراجع الوثيقة، ونبلغك بالنتيجة.",
  "mk.vf.done_body": "تظهر الشارة على كل إعلاناتك.",
  "mk.vf.photo_required": "أضف صورة الوثيقة.",
  "mk.vf.doc_type_required": "اختر نوع الوثيقة.",
  // ─── S-10: أضف Micro لشاشتك الرئيسية ───
  "mk.inv.title": "أضف Micro لشاشتك الرئيسية",
  "mk.inv.body": "لتصلك تنبيهات إعلاناتك.",
  "mk.inv.step_iphone_share": "اضغط زر المشاركة في أسفل Safari.",
  "mk.inv.step_iphone_add": 'اختر "إضافة إلى الشاشة الرئيسية".',
  "mk.inv.step_iphone_open": "افتح Micro من الأيقونة الجديدة.",
  "mk.inv.add_now": "أضف الآن",
  "mk.inv.android_menu": 'افتح قائمة المتصفح ⋮، ثم اختر "إضافة إلى الشاشة الرئيسية".',
  "mk.inv.not_now": "ليس الآن",
} as const;
