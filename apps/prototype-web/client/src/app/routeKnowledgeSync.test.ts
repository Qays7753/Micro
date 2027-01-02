/**
 * المجموعة ٨ (المعالجة الرباعية — حارس STR-010): اختبار تزامن معرفة المسارات
 * بين مصادرها الأربعة — جدول المسارات في `MicroRouter.tsx`، وتصنيف العمق في
 * `routeClassifier.ts`، وبدائل الرجوع القانونية في `navigationContract.ts`،
 * وتسميات التنقل في `navigation.ts`. لا يحتوي هذا الاختبار على «نسخة ثالثة»
 * من القوائم: الجدول يُستخرج من مصدر الموجّه حيًّا، والتصنيف والبدائل تُستورد
 * من وحداتها الحقيقية، والخرائط الصريحة أدناه هي عقد القصد (لماذا هذا المسار
 * محررًا عميقًا أو سطح قراءة) — وكل مسار جديد في الموجّه يجب أن يُصنَّف هنا
 * صراحة وإلا فشل الاختبار، فلا ينزلل مسار بلا قرار عمق واعٍ.
 *
 * الحالات التي يفشل عندها الاختبار (مثبتة بعينات سلبية داخلية):
 * مسار محرر بلا تصنيف عميق؛ بديل رجوع يشير لمسار غير موجود؛ نمط عمق لا يطابق
 * أي مسار قائم (نمط ميت)؛ مسار جديد بلا تصنيف في العقد؛ نمط عمق يبتلع سطحًا؛
 * بديل محرر يعيد المحرر إلى نفسه (حلقة).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getMicroRouteKind, isDeepFlowPath } from "./routeClassifier";
import { canonicalReturnFallbacks, canonicalReturnFor } from "./navigationContract";
import { getNavigationLabel, primaryNavigation } from "./navigation";

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const routerSource = readRepoFile("./MicroRouter.tsx");
/* لوحة الإدارة — الخطوة 3 (أ.3 بقرار D-010): جدول مسارات الإدارة انتقل إلى
 * فرع الموجّه الإداري المستقل AdminRouter.tsx (الإطار الإداري بدل
 * MicroAppShell) — جدول المسارات الحي هو الملفان معاً. */
const adminRouterSource = readRepoFile("./AdminRouter.tsx");
const classifierSource = readRepoFile("./routeClassifier.ts");

/** استخراج أنماط المسارات من مصدر موجّه — فشل التحليل يُعلن بصوت عالٍ
 * (جدول الإدارة ملف صغير بثلاثة أنماط، فالفحص الأدنى للمجموع لا لكل ملف). */
function extractRoutePatterns(source: string): string[] {
  const patterns = [...source.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1]);
  if (patterns.length === 0) {
    throw new Error("route table parse failed: no routes extracted");
  }
  return patterns;
}

/** استخراج أنماط العمق الحرفية من مصدر المصنّف (لا يُصدَّر قصدًا — يُقرأ من مصدره). */
function extractDeepPatternLiterals(source: string): RegExp[] {
  const literals = source
    .split("\n")
    .map(line => line.trim())
    .filter(line => line.startsWith("/^") && (line.endsWith("/,") || line.endsWith("/")))
    .map(line => (line.endsWith(",") ? line.slice(0, -1) : line));
  if (literals.length < 20) {
    throw new Error(`deep-pattern parse failed: only ${literals.length} patterns extracted`);
  }
  return literals.map(literal => new RegExp(literal.slice(1, -1)));
}

/** تحويل نمط wouter إلى مسار خرساني للفحص (العينة لا تؤثر في التصنيف). */
function concretePath(pattern: string): string {
  return pattern.replace(/:[A-Za-z]+/g, "sample");
}

/** هل المسار مغطى بمجموعة أنماط (حرفيًا أو بارامتريًا)؟ */
function routeExists(path: string, patterns: readonly string[]): boolean {
  return patterns.some(pattern => {
    if (pattern === path) return true;
    const matcher = new RegExp(`^${pattern.replace(/:[A-Za-z]+/g, "[^/]+")}$`);
    return matcher.test(path);
  });
}

/**
 * عقد القصد الصريح — لماذا هذا القانوني: المحرر واجهة فعل واحد يحرس مدخلات
 * غير محفوظة (يخفي شريط التنقل)، والسطح قراءة/تنقل يحتفظ به. المصدر: عقد
 * التنقل ٢٦ وقاعدة U-005 في `routeClassifier.ts`؛ تعديل التصنيف هنا قرار
 * عمق واعٍ يجب أن يرافقه تعديل المصنّف في الالتزام نفسه.
 */
const EDITOR_ROUTES: Readonly<Record<string, string>> = {
  /* سوق-26 (أمر market-part1، مراجعة PR #477): صفحة الإعلان وصفحة المورد
   * عمق — لا شريط سفلي يغطي زري «اتصل» و«واتساب» (قرار مالك بنمط
   * deepFlowPatterns). */
  "/market/listing/:id": "سوق-26: التفاصيل عمق — الشريط يغطي زري الاتصال",
  "/market/vendor": "سوق-26: مساحة المورد عمق — بلا شريط سفلي",
  /* EX-D21 (Phase B): Ask Micro عمق موحد في السياقين — مساحة مساعدة مركزة
   * بلا شريط سفلي، تُفتح بعنصر عند الطلب وتعود لأصلها (عقد 26 §9). */
  "/ask": "اسأل Micro — عمق موحد للسياقين (EX-D21)",
  /* M5.1 (مانج-في₂ المرحلة 5): نموذج البداية P-01 — ورقة عمق كاملة
   * (UX §1.2: النماذج تخفي الشريط السفلي). */
  "/manage/start": "مانج: البداية P-01 — ورقة عمق كاملة (M5.1)",
  "/manage/settings": "مانج: إعدادات المشروع P-11 — ورقة عمق (M5.2)",
  "/manage/return/orders": "مانج: العودة بعد الانقطاع P-12 — تدفق عمق (M5.2)",
  "/manage/return/balances": "مانج: العودة P-13 — تدفق عمق (M5.2)",
  "/manage/return/confirm": "مانج: تأكيد التسوية P-14 — ورقة عمق (M5.2)",
  /* أمر «راجع فلوسك» 29/12/2026 (ر4): شاشة المراجعة الواحدة — تدفق عمق
   * متصل كتدفق العودة الذي تحل محل صفحاته الثلاث (ر6 جعلها تحويلات
   * إليها)؛ تصنيفها عمقًا يواصل عقد P-12/P-13/P-14 نفسه. */
  "/manage/review": "مانج: راجع فلوسك — تدفق عمق متصل (ر4، تحل محل P-12/P-13/P-14)",
  /* أمر «مواعيد الدفع» 30/12/2026 (د2): شاشة فرعية برجوع — ورقة إضافة
   * وتفاصيل بلا شريط سفلي (نمط الورقات القائم). */
  "/manage/payment-dates": "مانج: مواعيد الدفع — شاشة فرعية بورقة (د2)",
  /* M5.3: محرر المنتج P-23/P-24 — ورقة عمق كاملة (النموذج يخفي الشريط). */
  "/manage/products/new": "مانج: منتج جديد P-23 فارغة — ورقة عمق (M5.3)",
  "/manage/products/:id": "مانج: محرر المنتج P-23 معبّأة + تأكيد الأرشفة P-24 — ورقة عمق (M5.3)",
  "/manage/balances/add-prior": "مانج: إضافة مستحق/التزام سابق P-46 — ورقة عمق (M5.6)",
  "/manage/reconcile": "مانج: نافذة المطابقة P-50–P-53 — تدفق عمق متصل (M5.7)",
  /* M5.8: نماذج العمليات P-60–P-68 — أوراق عمق كاملة (النموذج يخفي
   * الشريط — UX §1.2) بأوضاعها الثلاثة (جديد/تعديل/مطابقة/تصحيح). */
  "/manage/op/sale": "مانج: بيع أو طلب P-60–P-62 — ورقة عمق متصلة (M5.8)",
  "/manage/op/collect": "مانج: تحصيل أو سداد P-63 — ورقة عمق (M5.8)",
  "/manage/op/expense": "مانج: مصروف أو شراء P-64 — ورقة عمق (M5.8)",
  "/manage/op/owner": "مانج: إيداع أو سحب شخصي P-65 — ورقة عمق (M5.8)",
  "/manage/op/transfer": "مانج: تحويل P-66 — ورقة عمق (M5.8)",
  "/manage/op/sale-delivery": "مانج: توصيل طلب P-67 — ورقة عمق، وضع التصحيح (M5.8)",
  "/manage/op/sale-delivery/:saleId": "مانج: توصيل طلب P-67 — ورقة عمق (M5.8)",
  "/manage/op/prepayment": "مانج: دفعة مقدمة P-68 — ورقة عمق، وضع التصحيح (M5.8)",
  "/manage/op/prepayment/:saleId": "مانج: دفعة مقدمة P-68 — ورقة عمق (M5.8)",
  /* M5.9: نوافذ المواقف P-70–P-80 — أوراق عمق بموقفها. */
  "/manage/op/deliver/:saleId": "مانج: تم التسليم P-70 — ورقة عمق (M5.9)",
  "/manage/op/cancel-sale/:saleId": "مانج: إلغاء الطلب P-73 — ورقة عمق (M5.9)",
  "/manage/op/return/:saleId": "مانج: المرتجع P-74 — ورقة عمق (M5.9)",
  "/manage/op/undo-delivery/:saleId": "مانج: إلغاء التسليم P-75 — ورقة عمق (M5.9)",
  "/manage/op/price-correction/:saleId": "مانج: تصحيح السعر P-76 — ورقة عمق (M5.9)",
  "/manage/op/writeoff": "مانج: لن يُحصَّل P-77 — ورقة عمق (M5.9)",
  "/manage/op/write-off": "مانج: لن يُحصَّل P-77 — مسار التصحيح الموحّد (M5.9)",
  "/manage/op/tracker-hide/:saleId": "مانج: حذف من المتتبّع P-78 — ورقة عمق (M5.9)",
  "/manage/op/cancel/:operationId": "مانج: إلغاء حركة P-79/P-80 — ورقة عمق (M5.9)",
  "/manage/boxes/add": "مانج: إضافة صندوق P-38 — ورقة عمق (M5.5)",
  "/manage/boxes/merge": "مانج: دمج الصندوقين P-39 — ورقة تأكيد عمق (M5.5)",
  "/manage/boxes/split": "مانج: فصل الصندوقين P-40 — ورقة عمق (M5.5)",
  /* M6.1 (المرحلة ٦ — جرد الحذف): محررات مانج المالية القديمة حُذفت
   * مع صفحاتها (الطلبات/المسودات/البيع المباشر/الجدولة/المالية القديمة/
   * الموردون/النقد/المخزون/التحصيل/الأصول/القروض) — الباقي أدواتي ومانج-في₂
   * والسوق والتوصيل والسائق. */
  "/tools/calculator": "الحاسبة — أداة تخطيط عميقة تحرس المدخلات",
  /* S10 (UNIT-032): الرابط القديم صار إحالة إلى الحاسبة — لا صفحة مستقلة. */
  "/tools/estimate/:id": "إحالة التقدير القديم إلى الحاسبة — عمق محروس",
  "/tools/hour-value": "T02 قيمة الساعة — أداة عميقة تحرس المدخلات",
  "/tools/sales-quantity": "T03 كمية البيع — أداة عميقة تحرس المدخلات",
  "/tools/invoice-share": "T04 نصيب الفاتورة — أداة عميقة تحرس المدخلات",
  "/tools/idea-review": "T05 فحص الفكرة — أداة عميقة تحرس الإجابات",
  /* UNIT-040 (تنفيذ S15 بالأمر الموحد §5): مسار /share/preview أزيل مع
   * إلغاء المشاركة — لا معاينة مشاركة ولا بديل رسالة؛ التنزيل (016)
   * والنسخ الاحتياطي (044) أبقيان بأدواتهما الخاصة. */
  /* EX-D18 (عقد 26 §8 — بوابة الكود 2026-11-12): محرر السوق عمق —
   * يحرس المدخلات ويعود لمساحة المورد؛ القارئات أسطح. الموجة 8 (سوق
   * Micro — أمر wave-8.md الخطوة 1): محرر العالم القديم /market/vendor/:id
   * حُذفت وصارت إحالة لحظية إلى مساحة المورد (تصنيفها سطح كإحالات v1
   * أدناه — نمط الجزء 4ب نفسه). */
  "/market/vendor/new": "محرر إعلان السوق — عمق",
  /* الموجة 4 (سوق Micro — أمر wave-4.md الخطوة 4، نفس-الـPR 16/12/2026):
   * محرر النشر الجديد S-05 — بوضعيه البداية والتعديل عمق يحرس التغييرات. */
  "/market/vendor/listing/:id/edit": "محرر نشر السوق S-05 — عمق (تعديل الإعلان)",
  /* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4، نفس-الـPR 14/12/2026):
   * M-16 لوحة البحث عمق — المربع الموسّع يخفي الشريط (قرار 21). */
  "/market/search/panel": "لوحة البحث M-16 — عمق (قرار 21: بلا TabBar)",
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): محررات v1 الأربعة
   * سقطت مع صفحاتها المحذوفة (عمقها انتقل إلى نظائرها v2 أدناه
   * في 3أ/3ب: apply وbooking/new والتفاصيل على مسارات v2). */
  /* ديليفري v2 — الجزء 3أ من خطة التسليم (نفس-الـPR 06/12/2026): أوراق
   * عمق ديليفري — نماذج التقديم والخط والأسعار والتعديل تخفي الشريط
   * (UX §1.2: النماذج تخفي الشريط السفلي). */
  "/v2/driver/apply/:step": "ديليفري: التقديم D-02 — معالج الخطوات الثماني، ورقة عمق (3أ)",
  "/v2/driver/route": "ديليفري: الخط الثابت D-15 — ورقة عمق كاملة (3أ)",
  "/v2/driver/prices": "ديليفري: أسعاري D-14 — محرر أسعار، ورقة عمق (3أ)",
  "/v2/driver/edit": "ديليفري: عدّل معلوماتي D-16 — نموذج مراجعة الإدارة، ورقة عمق (3أ)",
  /* ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): نموذج الحجز O-05
   * ورقة عمق كاملة (بوضعيه الجديد والتعديل ص1)، والمشروع السريع V-04
   * نموذج عمق بحقله الواحد — النماذج تخفي الشريط (UX §1.2). */
  "/v2/booking/new": "ديليفري: نموذج الحجز O-05 — ورقة عمق كاملة بوضعيه الجديد والتعديل (3ب)",
  "/v2/quick-project": "ديليفري: مشروع جديد بسرعة V-04 — نموذج عمق بحقله الواحد (3ب)",
};

/** أسطح القراءة/التنقل — تبقي الشريط السفلي (قاعدة U-005: القارئ سطح).
 * M6.1 (المرحلة ٦): أسطح مانج القديمة المحذوفة أزيلت من القائمة. */
const SURFACE_ROUTES: readonly string[] = [
  "/",
  "/orders",
  "/tools",
  "/tools/integrity",
  /* NAV-001 (2026-09-16) + EX-D18 (بوابة الكود 2026-11-12): السوق
   * وامتداداته القارئة أسطح تبقي التنقل السفلي (عقد 26 §8). */
  "/market",
  "/market/review",
  /* الموجة 8 (الخطوة 1 — التبديل): محرر العالم القديم صار إحالة لحظية
   * إلى مساحة المورد — سطح كإحالات v1 الموثقة (لا يبتلعه نمط عمق). */
  "/market/vendor/:id",
  /* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4، نفس-الـPR 14/12/2026):
   * شاشات التصفح الثلاث أسطح قارئة تبقي الشريط السفلي (قرار 21)؛
   * لوحة البحث /market/search/panel عمق في محررات العمق أعلاه. */
  "/market/categories",
  "/market/category/:slug",
  "/market/search",
  /* الموجة 6 (سوق Micro — أمر wave-6.md الخطوة 3، نفس-الـPR 19/12/2026):
   * المحفوظة M-11 ومركز تنبيهات السوق — فرعيتان بشريط سفلي (سطحان
   * قارئان بالمواصفة — جدول الشاشات 11 و22) من بلاطة «المحفوظة» في
   * M-01 والجرس (K1.1). */
  "/market/saved",
  "/market/notifications",
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): المسارات السبعة
   * القديمة بقت حية كإحالات لحظية إلى نظائرها v2 (نمط /finance/more
   * الموثّق: AF-AC09 الروابط القديمة محفوظة بلا صفحاتها) — تصنيفها
   * سطحًا يبقى صحيحاً (لا يبتلعها نمط عمق؛ الإحالة تحل فوراً). */
  "/delivery",
  "/delivery/booking/new",
  "/delivery/booking/:id",
  "/delivery/drivers",
  "/delivery/review",
  "/driver",
  "/driver/booking/:id",
  /* ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): أسطح
   * G-03/G-05 أسطح عادية تُعرض خلف بوابة المفتاح الصادقة — تُظهر حالة
   * الإشعارات/التفعيل وتُبقي الشريط السفلي (نمط أسطح القراءة، عقد 26 §8). */
  "/v2/notifications",
  "/v2/notifications/setup",
  /* ديليفري v2 — الجزء 3أ (نفس-الـPR 06/12/2026): أسطح السائق والإدارة
   * القارئة/ذات الأفعال المؤكدة — تبقي الشريط السفلي (عقد 26 §8). */
  "/v2/choose-role",
  "/v2/driver/apply",
  "/v2/driver/status",
  "/v2/driver/welcome",
  "/v2/driver/profile",
  "/v2/admin/delivery",
  "/v2/admin/delivery/requests",
  "/v2/admin/delivery/requests/:id",
  "/v2/admin/delivery/changes/:id",
  "/v2/admin/delivery/drivers",
  "/v2/admin/delivery/drivers/:id",
  "/v2/admin/delivery/drivers/:id/suspend",
  /* ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): أسطح الجزء القارئة
   * وذات الأفعال المؤكدة — الدليل والبوابة والملف والرابط المشارك /d
   * والحجوزات وتفاصيلها وطلبات السائق وعمله وإيقاف المشروع — تبقي
   * الشريط السفلي (عقد 26 §8 — نمط أسطح 3أ نفسه). */
  "/v2/directory",
  "/v2/directory/login",
  "/v2/directory/driver/:driverProfileId",
  "/d/:driverNo",
  "/v2/bookings",
  "/v2/bookings/:bookingId",
  /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): المبالغ O-15 بصفحتيها
   * وطابور الإدارة A-08/A-09 والمشروع A-15 — أسطح كروم صادقة (لا أوراق
   * عمق: القرارات صفحات حالات لا محررات). */
  "/v2/money",
  "/v2/money/:driverProfileId",
  "/v2/admin/delivery/cases",
  "/v2/admin/delivery/cases/:caseId",
  "/v2/admin/delivery/projects/:projectId",
  "/v2/driver/requests",
  "/v2/driver/requests/:bookingId",
  "/v2/driver/work",
  /* ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): أربعة أسطح قارئة/ذات
   * أفعال مؤكدة تُبقي الشريط السفلي — منتقي السائق O-14 (اختيار سائق من
   * قائمة المرشحين: قراءة وأفعال تأكيد لا محرر مدخلات)، وقوائم الإدارة
   * A-11 الإشارات المتكررة وA-12 الوثائق وA-13 طلبات الطرق (أسطح كروم
   * صادقة بنمط 3ج نفسه: صفحات حالات لا محررات). */
  "/v2/booking/pick",
  "/v2/admin/delivery/flags",
  "/v2/admin/delivery/documents",
  "/v2/admin/delivery/route-requests",
  /* ديليفري v2 — الجزء 3د: D-11 سجلّي — سطح حالة (لا محرر). */
  "/v2/driver/log",
  /* M-17 (أمر 26/12/2026): مسار إيقاف المشروع المستقل حُذف مع شاشته
   * (كانت تسرد مشاريع المدير نفسه فارغةً دائماً) — الإيقاف الآن داخل
   * صفحة المشروع الإدارية نفسها فلا مسار مستقل يصنّف. */
  /* الاستكمال المستمر (G02/Q129 — أمر المالك 7593b9c4، نفس-الـPR 2026-11-22):
   * لوحة المشرف سطح قراءة بأفعال مؤكدة (طوابير/بحث/سجل قرارات) — ليست محرر
   * مدخلات؛ التصنيف يطابق المصنف الحي (ليست في أنماط العمق فتبقي الشريط). */
  "/admin",
  /* المهمة 5 (10/12/2026): شاشة إعدادات الإدارة — سطح إداري بفعل حفظ
   * مؤكد (قائمة مختبِرين)؛ ليست محرر مدخلات عميقًا فتبقي الشريط. */
  "/admin/settings",
  /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): صفحة /admin/control — إعدادات
   * بفعل حفظ مؤكد (ورقة سبب وقبل/بعد) داخل الإطار الإداري؛ سطح بأفعال مؤكدة
   * كنمط «الإعدادات»، لا محرر مدخلات عميق. */
  "/admin/control",
  /* لوحة الإدارة — الخطوة 3 (أ.7): صفحة السجل /admin/audit — قارئ إداري
   * بفلاتر داخل الإطار الإداري المستقل (AdminRouter)؛ سطح قراءة. */
  "/admin/audit",
  /* ح3 (أمر pre-trial-hardening — 28/12/2026): صفحة «الأعطال» /admin/errors —
   * قارئ إداري للأعطال المبلَّغة داخل الإطار الإداري؛ سطح قراءة. */
  "/admin/errors",
  /* أمر «أبلغ عن مشكلة» (30/12/2026): صفحة «بلاغات المستخدمين» — قارئ
   * إداري بأفعال تأكيد داخل الإطار الإداري؛ سطح قراءة. */
  "/admin/problem-reports",
  /* أمر «اسأل مايكرو» (31/12/2026): صفحة إدارة «المساعد الذكي» — إعدادات
   * بفعل حفظ مؤكد (ورقة سبب) داخل الإطار الإداري؛ سطح قراءة بأفعال مؤكدة
   * كنمط «الإعدادات»، لا محرر مدخلات عميق. */
  "/admin/ask",
  /* لوحة الإدارة — الخطوة 4 (أ.4/أ.13): «بانتظارك» وشاشات السوق والتوصيل
   * داخل الإطار بمساراتها الجديدة تحت /admin — الشاشات القائمة نفسها
   * (قارئات وذات أفعال مؤكدة لا محررات مدخلات) تبقي تصنيفها سطحًا؛
   * المسارات القديمة بقت حية كإحالات للمدير إلى نظائرها هنا (نمط
   * إحالات /delivery v1 الموثّق نفسه). */
  /* الموجة 7 (سوق Micro — أمر wave-7.md الخطوة 2، نفس-الـPR 19/12/2026):
   * شاشة مراجعة السوق الجديدة /admin/market — قارئ إداري بأفعال مؤكدة
   * داخل تخطيط قائمة + تفاصيل (أورقة السبب أفعال مؤكدة لا محرر مدخلات
   * مفتوح — سطحًا كإخوتها القائمة؛ التبويب في ?tab= لا يغيّر التصنيف). */
  "/admin/market",
  /* الموجة 8 (الخطوة 1 — التبديل): مسارا المراجعة القديمة إحالتان لحظيتان
   * إلى تبويب الإعلانات — تصنيفهما سطحًا يبقى صحيحاً (نمط إحالات v1
   * الموثّق نفسه — لا يبتلعهما نمط عمق؛ الإحالة تحل فوراً). */
  "/admin/market/review",
  "/admin/market/review/listing/:listingId",
  /* الخطوة 5 (أ.6/أ.13): صفحة الشخص وعرض الحجز للقراءة وعرض الإعلان
   * المركز — أسطح قراءة وأفعال مؤكدة داخل الإطار الإداري؛ أورقة
   * السبب فيها أفعال مؤكدة لا محررات مدخلات مفتوحة — تبقي تصنيفها سطحاً. */
  "/admin/people/:identityId",
  "/admin/delivery/bookings/:bookingNo",
  "/admin/delivery",
  "/admin/delivery/requests",
  "/admin/delivery/requests/:id",
  "/admin/delivery/changes/:id",
  "/admin/delivery/drivers",
  "/admin/delivery/drivers/:id",
  "/admin/delivery/drivers/:id/suspend",
  /* M-17 (أمر 26/12/2026): مسار الإيقاف المستقل حُذف — الإيقاف داخل
   * صفحة المشروع /admin/delivery/projects/:projectId نفسها الآن. */
  "/admin/delivery/cases",
  "/admin/delivery/cases/:caseId",
  "/admin/delivery/projects/:projectId",
  "/admin/delivery/flags",
  "/admin/delivery/documents",
  "/admin/delivery/route-requests",
  "/finance",
  /* UNIT-013 (تنفيذ S15 بالأمر الموحد §5): مسار «المزيد» القديم بقي حيًا
   * كإحالة إلى المالية (AF-AC09: الروابط القديمة محفوظة) — لا صفحة أكثر
   * مستقلة؛ تصنيفه سطحًا يبقى صحيحًا (لا يبتلعه نمط عمق). */
  "/finance/more",
  /* Stage 2 — OPS-005/006 (2026-09-20): «القادم والاستحقاقات» — قارئ موحد
   * للقادم والمتأخر؛ سطح قراءة يبقي الشريط السفلي (قاعدة U-005). */
  /* OPS-003 (عقد ٤١): قائمة وتفصيل المصروف المتكرر — قارئان يبقيان
   * الشريط السفلي؛ التسجيل من لوحة التأكيد داخل التفصيل. */
  /* M5.3 (مانج-في₂ المرحلة 5): أسطح قراءة مانج — المتتبّع P-20 وتفاصيل
   * الطلب P-21 وقائمة منتجاتي P-22 — قارئات يبقين الشريط (U-005). */
  "/manage/tracker",
  "/manage/sale/:id",
  "/manage/products",
  /* أمر «المكونات المحفوظة» (31/12/2026 — م2): «مكوناتي» — قائمة قراءة
   * تُبقي الشريط (U-005)، والمحرر ورقة داخل الصفحة بلا مسار خاص. */
  "/manage/saved-components",
  /* M5.4 (مانج-في₂ المرحلة 5): مالية مانج P-30 في مقعد التبويب وتقاريرها
   * P-31/P-32/P-33 — قارئات يبقين الشريط السفلي (U-005: الرسوم والنماذج
   * وحدها العمق). */
  "/manage/finance",
  "/manage/finance/income",
  "/manage/finance/position",
  "/manage/finance/sources" /* M5.5: الصناديق P-37 — قارئ يبقي الشريط السفلي (U-005). */,
  "/manage/boxes",
  /* M5.6: الحركات والمستحقات — قارئات يبقين الشريط (U-005). */
  "/manage/activity",
  "/manage/activity/:id",
  "/manage/activity/:id/versions" /* P-43 (تدقيق M9): قراءة — يبقي الشريط. */,
  "/manage/balances",
  "/manage/balances/:id",
  "/settings",
  /* ف36 (2/1/2027): الصفحة التقنية الداخلية للإعدادات — سطح قراءة يبقي
   * الشريط السفلي، ورجوعه إلى الإعدادات. */
  "/settings/technical",
  "/profile",
  /* أمر ما قبل الإطلاق 6.3 (SYS-42/45، نفس-الـPR 23/12/2026): مركز
   * إشعارات المالك الموحّد — سطح قراءة يبقي الشريط السفلي (عقد 26 §8). */
  "/notifications",
  /* صفحة الخصوصية (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2):
   * مسار عام قراءة بلا محررات — سطح يبقي الشريط السفلي (U-005). */
  "/privacy",
];

/** مسارات ذات دور خاص: الإقلاع الأول (نوع setup) وحامل التحويل /review. */
const SPECIAL_ROUTES: Readonly<Record<string, string>> = {
  "/setup": "بوابة الإقلاع الأولى — نوع setup لا سطح ولا عمق",
  "/review": "حامل التحويل القديم → /finance — ليس صفحة",
};

/** مسارات خرسانية حرفية إضافية يغطيها النمط البارامتري لكن لها عقد خاص. */
/* M6.1: المسار الحرفي القديم سقط مع محرر المسودة المحذوف. */
const LITERAL_PATHS: readonly string[] = [];

type Violations = string[];

/** الفاحصات — دوال نقية تُعيد قائمة انتهاكاتها (فارغة = متزامن). */
function checkClassificationAgreement(
  routerPatterns: readonly string[],
  editors: Readonly<Record<string, string>>,
  surfaces: readonly string[],
): Violations {
  const violations: Violations = [];
  const classified = new Set([...Object.keys(editors), ...surfaces, ...Object.keys(SPECIAL_ROUTES)]);
  for (const pattern of routerPatterns) {
    if (!classified.has(pattern)) {
      violations.push(
        `route "${pattern}" is not classified in the sync contract (add to EDITOR_ROUTES or SURFACE_ROUTES with the depth decision)`,
      );
    }
  }
  for (const pattern of Object.keys(editors)) {
    if (!routerPatterns.includes(pattern)) {
      violations.push(`declared editor "${pattern}" has no <Route> in MicroRouter`);
    } else if (surfaces.includes(pattern)) {
      violations.push(`route "${pattern}" is classified as both editor and surface`);
    }
  }
  for (const pattern of surfaces) {
    if (!routerPatterns.includes(pattern)) {
      violations.push(`declared surface "${pattern}" has no <Route> in MicroRouter`);
    }
  }
  for (const pattern of routerPatterns) {
    const path = concretePath(pattern);
    const kind = getMicroRouteKind(path);
    const expected = Object.prototype.hasOwnProperty.call(editors, pattern)
      ? "deep"
      : surfaces.includes(pattern)
        ? "surface"
        : null;
    if (expected === null) continue;
    if (expected === "deep" && kind !== "deep") {
      violations.push(
        `editor route "${pattern}" is classified "${kind}" — the classifier lost its deep coverage`,
      );
    }
    if (expected === "surface" && kind === "deep") {
      violations.push(
        `surface route "${pattern}" is swallowed by a deep-flow pattern — navigation would disappear on a reading surface`,
      );
    }
  }
  return violations;
}

function checkDeepPatternLiveness(
  routerPatterns: readonly string[],
  deepPatterns: readonly RegExp[],
): Violations {
  const violations: Violations = [];
  const concretePaths = [...routerPatterns.map(concretePath), ...LITERAL_PATHS];
  for (const pattern of deepPatterns) {
    if (!concretePaths.some(path => pattern.test(path))) {
      violations.push(`deep-flow pattern ${pattern} matches no existing route — stale classifier entry`);
    }
  }
  return violations;
}

function checkFallbackTargets(
  routerPatterns: readonly string[],
  fallbacks: Readonly<Record<string, string>>,
): Violations {
  const violations: Violations = [];
  for (const [from, to] of Object.entries(fallbacks)) {
    if (!routeExists(from, routerPatterns)) {
      violations.push(`canonical fallback key "${from}" is not a route`);
    }
    if (!routeExists(to, routerPatterns)) {
      violations.push(`canonical fallback for "${from}" points to unknown route "${to}"`);
    }
  }
  return violations;
}

function checkEditorReturnCoverage(
  routerPatterns: readonly string[],
  editors: Readonly<Record<string, string>>,
  resolveReturn: (path: string) => string = canonicalReturnFor,
): Violations {
  const violations: Violations = [];
  for (const pattern of Object.keys(editors)) {
    const path = concretePath(pattern);
    const fallback = resolveReturn(path);
    if (fallback === path) {
      violations.push(`editor "${path}" returns to itself (self-loop fallback)`);
    }
    if (!routeExists(fallback, routerPatterns)) {
      violations.push(`editor "${path}" falls back to unknown route "${fallback}"`);
    }
  }
  for (const literal of LITERAL_PATHS) {
    const fallback = resolveReturn(literal);
    if (!routeExists(fallback, routerPatterns)) {
      violations.push(`literal "${literal}" falls back to unknown route "${fallback}"`);
    }
  }
  return violations;
}

const routerPatterns = extractRoutePatterns(routerSource).concat(extractRoutePatterns(adminRouterSource));
if (routerPatterns.length < 40) {
  throw new Error(`route table parse failed: only ${routerPatterns.length} routes extracted`);
}
const deepPatterns = extractDeepPatternLiterals(classifierSource);

describe("route knowledge synchronization (Group 8, STR-010)", () => {
  it("every route is deliberately classified and the classifier agrees (editors deep, surfaces keep chrome)", () => {
    const violations = checkClassificationAgreement(routerPatterns, EDITOR_ROUTES, SURFACE_ROUTES);
    expect(violations).toEqual([]);
    expect(routerPatterns.length).toBeGreaterThanOrEqual(50);
    expect(Object.keys(EDITOR_ROUTES).length).toBeGreaterThanOrEqual(30);
    expect(SURFACE_ROUTES.length).toBeGreaterThanOrEqual(15);
    /* الدور الخاص يبقى كما هو: الإقلاع نوع مستقل، وحامل التحويل سطح بلا عمق. */
    expect(getMicroRouteKind("/setup")).toBe("setup");
    expect(getMicroRouteKind("/review")).toBe("surface");
  });

  it("every deep-flow pattern in the classifier is live against the real route table", () => {
    expect(checkDeepPatternLiveness(routerPatterns, deepPatterns)).toEqual([]);
    /* M6.1: أنماط العمق انكمشت مع حذف محررات مانج القديمة (20 نمطًا حيًا). */
    expect(deepPatterns.length).toBeGreaterThanOrEqual(20);
  });

  it("every canonical fallback key and target resolve to real routes", () => {
    expect(checkFallbackTargets(routerPatterns, canonicalReturnFallbacks)).toEqual([]);
    /* M6.1: المدخل الحرفي القانوني الباقي — محرر المنتج P-23 يعود لقائمته. */
    expect(canonicalReturnFallbacks["/manage/products/new"]).toBe("/manage/products");
    expect(isDeepFlowPath("/manage/products/new")).toBe(true);
  });

  it("every editor resolves a real non-self fallback; the redirect target exists; nav labels never break", () => {
    expect(checkEditorReturnCoverage(routerPatterns, EDITOR_ROUTES)).toEqual([]);
    const redirectTargets = [...routerSource.matchAll(/<Redirect to="([^"]+)"\s*\/>/g)].map(
      match => match[1],
    );
    expect(redirectTargets).toContain("/finance");
    for (const item of primaryNavigation) {
      expect(routeExists(item.href, routerPatterns)).toBe(true);
    }
    for (const pattern of routerPatterns) {
      expect(getNavigationLabel(concretePath(pattern)).length).toBeGreaterThan(0);
    }
  });

  it("negative proof: the checkers catch drift when fed mutated knowledge (no snapshot duplication)", () => {
    /* محرر سقط من الجدول — الاكتمال يفشل (M6.1: استخدمنا محرر الصندوق
     * بدل محرر المادة المزال). */
    const routerMissingEditor = routerPatterns.filter(pattern => pattern !== "/manage/boxes/add");
    expect(
      checkClassificationAgreement(routerMissingEditor, EDITOR_ROUTES, SURFACE_ROUTES).length,
    ).toBeGreaterThan(0);
    /* بديل يشير لمسار غير موجود. */
    expect(checkFallbackTargets(routerPatterns, { "/manage/op/sale": "/does-not-exist" })).not.toEqual([]);
    /* نمط عمق ميت لا يطابق أي مسار قائم. */
    expect(checkDeepPatternLiveness(routerPatterns, [/^\/legacy\/[^/]+$/])).not.toEqual([]);
    /* مسار قائم بلا تصنيف في العقد — الانزلاق الصامت ممنوع. */
    const unclassifiedRouter = [...routerPatterns, "/brand-new-feature"];
    expect(checkClassificationAgreement(unclassifiedRouter, EDITOR_ROUTES, SURFACE_ROUTES)).not.toEqual([]);
    /* سطح يعلن محررًا والمصنّف يخالفه. */
    const catalogAsEditor = { ...EDITOR_ROUTES, "/catalog": "misclassified" };
    const surfacesWithoutCatalog = SURFACE_ROUTES.filter(pattern => pattern !== "/catalog");
    expect(checkClassificationAgreement(routerPatterns, catalogAsEditor, surfacesWithoutCatalog)).not.toEqual(
      [],
    );
    /* بديل محرر يعيد المحرر إلى نفسه (حلقة رجوع). */
    expect(checkEditorReturnCoverage(routerPatterns, EDITOR_ROUTES, path => path)).not.toEqual([]);
  });
});
