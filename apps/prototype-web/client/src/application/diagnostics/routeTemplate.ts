/**
 * المجموعة ٥ (التحصين الكامل — قالب المسار الآمن): تحويل المسار الحي إلى
 * قالب معروف بلا معاملات ولا استعلام — الطريق الوحيد الذي تدخل به حركة
 * المستخدم إلى أي سجل تشخيصي.
 *
 * قواعد الإخفاء:
 * - الاستعلام (#…) كله يُسقط دومًا — لا قيم استعلام إطلاقًا.
 * - كل مقطع منزوع البنية (معرّف/نوع/معامل) يُطابق فقط قالب :seg المسجل
 *   في جدول المسارات المعروف من MicroRouter.
 * - المسار خارج الجدول يُخفى كليًا إلى /unknown — لا يُمرر نص المسار
 *   الخام أبدًا (قد يحمل معرفات أو قيم حساسة).
 *
 * W4-E (F-047): اكتمل الجدول بكل مسارات MicroRouter الحية — كانت المسارات
 * العشرة التالية تؤول صامتة إلى /unknown (finance/more وupcoming وrecurring
 * وموجاتها، وnew/owner_withdrawal_cash، وloans/received وموجتيها، وmarket).
 * إغلاق فجوات §17 (2026-11-12، مطالبة WS-249): أُضيف delivery:review —
 * طابور مراجعة التوصيل للمراجع المخول (سطح قارئ كطابور مراجعة السوق).
 * ولأن ميزانية حزمة الدخول (D-034) لا تحتمل تمثيلًا حرفيًا متكررًا، يُخزَّن
 * الجدول مجموعاتٍ «قسم:مسار,مسار,…» يفكها المحرك عند الإقلاع: اسم القسم
 * المشترك (مثل finance) يُكتب مرة واحدة، والجذر «/» ثابت أول. اختبار
 * التزامن (routeTemplateSync) يشتق مسارات MicroRouter من مصدره نفسه ويثبت
 * أن كل مسار حي يعود بقالبه المتوقع حرفيًا — أي خطأ ترميز يفشل بالاسم.
 * داخل كل مجموعة يسبق المسار النوعي أخاه البديل (owner_withdrawal_cash
 * قبل :type، وrecurring/new قبل recurring/:id) كي لا يبتلعه.
 * الاستكمال المستمر (G02/Q129 — أمر المالك 7593b9c4، نفس-الـPR 2026-11-22):
 * أُضيف قسم admin بلا مسارات فرعية — لوحة المشرف مسار واحد مسطح.
 * ح3 (أمر pre-trial-hardening 28/12/2026): أُضيف errors لقسم admin — صفحة
 * «الأعطال» مسطح كإخوته تدخل التشخيص بقالبها المعروف لا /unknown.
 *
 * M5.1 (مانج-في₂ المرحلة 5 — أمر المالك phase-5-prompt-EN.md، نفس-الـPR
 * 2026-11-28): قسم manage — مسارات مانج-في₂ الجديدة (البداية start أولًا؛
 * تُمد المجموعة بمهام المرحلة مع مساراتها).
 * M5.4: مقعد المالية P-30 وتقاريرها P-31/P-32/P-33 تُضاف للمجموعة.
 * M5.5: الصناديق P-37 وأوراقها P-38/P-39/P-40.
 * M5.6: الحركات والمستحقات P-41/P-42/P-44/P-45/P-46.
 * M5.7: نافذة المطابقة P-50–P-53. وتدقيق ما بعد التنفيذ (M9): P-43
 * النسخ السابقة activity/:id/versions.
 * صفحة الخصوصية (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2):
 * قسم privacy مستقل بلا مسارات فرعية — مسار عام واحد مسطح.
 * الموجة 1 (سوق Micro — أمر docs/market/orders/wave-1.md الخطوة 4،
 * نفس-الـPR 14/12/2026): أربعة مسارات تصفح للسوق v2 — categories
 * وcategory/:slug وsearch وsearch/panel (M-02/M-03/M-04/M-16) تدخل
 * سجل التشخيص بقالبها المعروف لا /unknown.
 * الموجة 6 (سوق Micro — أمر docs/market/orders/wave-6.md الخطوة 3،
 * نفس-الـPR 19/12/2026): مسارا المحفوظة ومركز تنبيهات السوق (saved
 * وnotifications — M-11 وG-03) يدخلان القالب بمعرّفيهما المستقلين.
 * ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): قسم v2
 * بسطحّي G-03/G-05 (notifications وnotifications/setup) خلف بوابة المفتاح —
 * مساران مسطحان بلا معاملات يدخلان سجل التشخيص بقالبهما المعروف لا /unknown.
 * ديليفري v2 — الجزء 3أ (نفس-الـPR 06/12/2026): توسيع قسم v2 بأسطح
 * السائق D-01…D-16 ولوحة الإدارة A-01…A-07 — اختيار الدور وحدود
 * apply/:step وroute والأسطح الإدارية بمعاملاتها تدخل التشخيص بقالبها
 * المعروف لا /unknown.
 * ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): توسيع قسم v2 بأسطح
 * الدليل والحجز والرد (الدليل والملف والبوابة والمشروع السريع والحجز
 * وتفاصيله وطلبات السائق وعمله وإيقاف المشروع) — ومجموعة d الجديدة
 * للرابط المشارك /d/:driverNo العام للزائر (ر-ز1) يدخل التشخيص بقالبه
 * المعروف لا /unknown.
 * ديليفري v2 — الجزء 3ج/3د (نفس-الـPR 06/12/2026): مبالغ O-15 وطابور
 * الإدارة A-08/A-09 والمشروع A-15 وسجل السائق D-11 وإيقاف المشروع.
 * ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): أربعة أسطح جديدة تدخل
 * التشخيص بقالبها المعروف لا /unknown — منتقي السائق O-14 booking/pick
 * وقوائم الإدارة A-11/A-12/A-13 (الإشارات المتكررة والوثائق وطلبات
 * الطرق) خلف بوابة المفتاح الصادقة.
 * أمر ما قبل الإطلاق 6.3 (SYS-42/45، نفس-الـPR 23/12/2026): مركز إشعارات
 * المالك الموحّد /notifications — مسار واحد مسطح خلف الجلسة يدخل سجل
 * التشخيص بقالبه المعروف لا /unknown (نمط privacy المسطح نفسه).
 * ف36 (أمر «أقسام خارج نماذج المال» 2/1/2027): الصفحة التقنية الداخلية
 * /settings/technical تدخل التشخيص بقالبها المعروف لا /unknown.
 */
const ROUTE_GROUPS =
  "admin:settings,errors ask assets:new,:id cash:count,distribute,transfer,entry/:id/reverse,wallet/new,wallet/:id,wallet/:id/adjust,wallet/:id/opening-later catalog collect direct-sales:new,:id finance:activity,g5/declaration,more,new/owner_withdrawal_cash,new/:type,owner-entitlement,recurring,recurring/new,recurring/:id,recurring/:id/edit,statement,upcoming,withdraw foundation inventory:material/new,material/:id/confirm,movement/:id/reverse,movement/:type loans:new,:id,received/new,received/:id manage:activity,activity/:id,activity/:id/versions,balances,reconcile,review,payment-dates,balances/add-prior,balances/:id,boxes,boxes/add,boxes/merge,boxes/split,products,products/new,products/:id,saved-components,sale/:id,start,settings,tracker,finance,finance/income,finance/position,finance/sources,return/balances,return/confirm,return/orders,op/sale,op/collect,op/expense,op/owner,op/transfer,op/sale-delivery,op/sale-delivery/:saleId,op/prepayment,op/prepayment/:saleId,op/deliver/:saleId,op/cancel-sale/:saleId,op/return/:saleId,op/undo-delivery/:saleId,op/price-correction/:saleId,op/writeoff,op/write-off,op/tracker-hide/:saleId,op/cancel/:operationId market:listing/:id,review,vendor,vendor/new,vendor/listing/:id/edit,vendor/:id,categories,category/:slug,search,search/panel,saved,notifications d::driverNo delivery:booking/new,booking/:id,drivers,review driver:booking/:id v2:choose-role,notifications,notifications/setup,driver/apply,driver/apply/:step,driver/status,driver/welcome,driver/profile,driver/prices,driver/route,driver/edit,driver/requests,driver/requests/:bookingId,driver/work,driver/log,directory,directory/login,directory/driver/:driverProfileId,quick-project,booking/new,booking/pick,bookings,bookings/:bookingId,money,money/:driverProfileId,admin/delivery/cases,admin/delivery/cases/:caseId,admin/delivery,admin/delivery/flags,admin/delivery/documents,admin/delivery/route-requests,admin/delivery/projects/:projectId,admin/delivery/requests,admin/delivery/requests/:id,admin/delivery/changes/:id,admin/delivery/drivers,admin/delivery/drivers/:id,admin/delivery/drivers/:id/suspend notifications orders:new,draft/:id,draft/:id/agreement,draft/:id/cost,:id,:id/deliver parties profile privacy review schedule::id settings:technical setup suppliers:purchase/:id,purchase/:id/payment tools:calculator,estimate/:id,hour-value,idea-review,integrity,invoice-share,sales-quantity";

const ROUTE_TEMPLATES: string[] = ["/"];
for (const group of ROUTE_GROUPS.split(" ")) {
  const colon = group.indexOf(":");
  const section = colon < 0 ? group : group.slice(0, colon);
  ROUTE_TEMPLATES.push(`/${section}`);
  if (colon < 0) continue;
  for (const tail of group.slice(colon + 1).split(",")) {
    ROUTE_TEMPLATES.push(`/${section}/${tail}`);
  }
}

const UNKNOWN_ROUTE_TEMPLATE = "/unknown";

function splitSegments(path: string): readonly string[] {
  return path.split("/").filter(segment => segment !== "");
}

function templateMatches(template: readonly string[], segments: readonly string[]): boolean {
  if (template.length !== segments.length) return false;
  for (let index = 0; index < template.length; index += 1) {
    const expected = template[index];
    if (expected.startsWith(":")) continue;
    if (expected !== segments[index]) return false;
  }
  return true;
}

/** قالب المسار الآمن لموقع حي — الإخفاء الافتراضي /unknown عند أي شك. */
export function routeTemplateFor(location: string): string {
  const pathnameOnly = location.split(/[?#]/, 1)[0] ?? location;
  const segments = splitSegments(pathnameOnly);
  if (segments.length === 0) return "/";
  for (const template of ROUTE_TEMPLATES) {
    if (templateMatches(splitSegments(template), segments)) return template;
  }
  return UNKNOWN_ROUTE_TEMPLATE;
}
