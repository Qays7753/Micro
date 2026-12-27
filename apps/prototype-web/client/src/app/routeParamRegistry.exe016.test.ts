/**
 * EXE-016 (الموجة ٣ — NAV-003): اختبار تزامن معجم معاملات الوصل العميقة.
 *
 * القاعدة الملزمة (عقد ٢٦ كما عدّلته الموجة ٣): كل معامل استعلامي في الإنتاج
 * له مستهلك موثق واسم معلن — ولا قراءة خام لمعامل خارج المعجم، ولا إنتاج
 * لروابط بالمعاملات المتقاعدة (`from` القديم يُقرأ توافقًا فقط، والمعامل
 * العام `to` تقاعد كليًا). هذا الاختبار هو حارس الانحراف الصامت: معامل جديد
 * بلا تسجيل هنا يفشل البناء، ومعامل مسجل بلا مستهلك حقيقي يفشل أيضًا.
 *
 * (نمط routeKnowledgeSync: يقرأ مصادر الإنتاج حية — لا نسخة ثالثة من القوائم.)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

/** المعجم الموثق (عقد ٢٦ §3 بعد EXE-016): الاسم ← دوره. أي إضافة قرار موثق.
 * M6.1 (المرحلة ٦ — جرد الحذف): معاملات مستهلكوها وحدهم حُذفوا مع
 * صفحات مانج المالية القديمة (entry/source/product/intent/order/created/
 * destinationWalletId/kind/since/until/listing/scope/dates/sort/q/cmode/
 * cday/canchor/propose/setup) — خرجت من المعجم معها؛ والناجي وحده يبقى
 * (المصدر: الاستهلاك الحي في الإنتاج). */
const DOCUMENTED_PARAMS: Readonly<Record<string, string>> = {
  returnTo: "وجهة الرجوع القانونية (EXE-016) — إنتاج جديد حصرًا",
  from: "توافق خلفي فقط — يُقرأ ولا يُنتج",
  focus: "فتح قسم/فعل داخل الصفحة الهدف",
  layer: "فتح طبقة عرض داخل مالي",
  /* M5.8 (مانج-في₂ المرحلة 5) + M5.3: وضع المتتبّع وقفل نوع إيداع/سحب
   * المالك P-65 — قيمة واحدة موثقة لمستهلكين حيين (TrackerPage وOpOwnerPage
   * وعقد التنقل)؛ كانت مكررة في المعرّفين القديمين فوحّدت مع M6.1. */
  mode: "وضع عرض المتتبّع P-20 (M5.3: list/calendar) وقفل نوع إيداع/سحب المالك P-65 (M5.8: withdraw/withdraw_loan/deposit/deposit_borrowed)",
  event: "تركيز حدث مالي محدد",
  estimate: "التقدير المصدر للمسودة/لحاسبة التعديل",
  sale: "سياق بيع مانج في محرر الحركة (M5.6/M5.9)",
  purchase: "جسر الاستلام: محرر الاستلام بشراء محدد",
  material: "مادة محددة في محررات حركة المخزون",
  /* المجموعة ٢ (Scope C — §9.3): خط الرصيد المستهدف في تأكيد التسوية P-14
   * (تدفق العودة بعد الانقطاع §7.2) — مستهلكه ReturnConfirmPage حصرًا؛
   * M5.6: وخط الرصيد المقفول عليه نموذج تحصيل/سداد P-63 من P-45. */
  line: "خط الرصيد المستهدف في تأكيد التسوية P-14 (مانج-في₂ M5.2)؛ والمقفول عليه نموذج P-63 من P-45 (M5.6)",
  /* EX-D18 (عقد 26 §8 — بوابة الكود 2026-11-12): سائق مختار مسبقًا من دليل
   * السائقين يصل محرر الحجز الموجه اختيارًا ظاهرًا قابلًا للتغيير — يُستهلك
   * عند الفتح مرة واحدة ولا يدخل أي حالة محفوظة. */
  driver: "التوسعة (2026-11-12): السائق المختار مسبقًا في محرر حجز التوصيل من دليل السائقين",
  /* M5.3 (مانج-في₂ المرحلة 5): اليوم المختار في متتبّع مانج P-20
   * (YYYY-MM-DD) — وصول «عرض الكل (اليوم والغد)» من مشروعي الآن إلى
   * يومه؛ مستهلكه TrackerPage حصرًا. */
  day: "M5.3 (مانج-في₂): اليوم المختار في متتبّع مانج P-20 (YYYY-MM-DD) — وصول «عرض الكل» من مشروعي الآن إلى يومه",
  /* M5.4 (مانج-في₂ المرحلة 5): الفترة المختارة في قائمة الدخل P-31 —
   * تصل من بطاقة صافي الربح في P-30 (لتغيير الفترة يرجع إليه — عقد P-31)؛
   * M5.6: وفلترة فترة سجل الحركات P-41 (مستهلكاه IncomePage وActivityPage). */
  period:
    "M5.4 (مانج-في₂): الفترة المختارة في قائمة الدخل P-31 — تصل من P-30 (لتغييرها يرجع إليه)؛ وفلترة فترة سجل الحركات P-41 (M5.6)",
  /* M5.6 (مانج-في₂ المرحلة 5): معاملات سجل الحركات والمستحقات. */
  search: "M5.6 (مانج-في₂): بحث بالاسم في سجل الحركات P-41 (بحث الخادم)",
  type: "M5.6 (مانج-في₂): مجموعة فلتر النوع في سجل الحركات P-41 (ج-١)",
  tab: "M5.6 (مانج-في₂): جهة المستحقات والالتزامات P-44 (to_me/by_me — تفتح على الجهة التي جاء منها النداء)؛ والموجة 5 (سوق Micro — أمر wave-5.md الخطوة 4): تبويب إعلاناتي S-01 (?tab= — إغلاق المحرر إلى تبويب الحالة الجديدة: مسودات/قيد المراجعة/منشورة، ومن نداءات التنبيه)",
  direction: "M5.6 (مانج-في₂): جهة إضافة السابق P-46 (to_me/by_me — من نص الزر الذي فتحها)",
  /* M5.8 (مانج-في₂ المرحلة 5): معاملات نماذج العمليات P-60–P-68 — كلها
   * قراءة عرض/قفل عند الفتح ولا تدخل أي حالة محفوظة. */
  id: "M5.8 (مانج-في₂): معرّف الطلب في وضع تعديل P-60 من P-21 (?id=)",
  recon: "M5.8 (مانج-في₂): قفل وضع المطابقة في نماذج العمليات (من أسئلة P-52 — G-21)",
  box: "M5.8 (مانج-في₂): صندوق الفرق في وضع المطابقة (cash/account — من P-52)",
  amount: "M5.8 (مانج-في₂): نص |Δ| الخادم في وضع المطابقة (تعبة أولية للمبلغ/السعر)",
  refund: "M5.8 (مانج-في₂): معرّف الطلب في تحصيل رد لعميل P-63 (قفل على خط الرد)",
  correct: "M5.8 (مانج-في₂): معرّف الحركة في وضع التصحيح (OP-CORRECT من P-42)",
  /* تدقيق ما بعد التنفيذ (المرحلة 7+) — رحلة المطابقة G-21 (الالتزام
   * 8e92d90c): الرجوع من نموذج الإجابة إلى أسئلة P-52 بالموجود المحفوظ
   * بلا إعادة إدخال (?step=questions&c=&a=) والفرق محسوب من جديد. */
  step: "تدقيق ما بعد التنفيذ: رجوع أسئلة P-52 بنموذج الإجابة (step=questions — ReconcilePage)",
  context:
    "تدقيق ما بعد التنفيذ: سياق تدفق العودة بعد الانقطاع يصل OP-RECONCILE (context=return_after_absence §7.2-5)",
  c: "تدقيق ما بعد التنفيذ: نص العدة الصندوقية المحفوظة في رجوع P-52 (ReconcilePage)",
  a: "تدقيق ما بعد التنفيذ: نص العدة الحسابية المحفوظة في رجوع P-52 (ReconcilePage)",
  /* ديليفري v2 — الجزء 3أ من خطة التسليم (نفس-الـPR 06/12/2026): رقاقة
   * فلتر قوائم إدارة التوصيل (A-02 طلبات السائقين: new/resubmitted/edits،
   * وA-05 كل السائقين بالحالة) — قيمة عرض واحدة تُقرأ عند الفتح فقط. */
  filter:
    "ديليفري v2 3أ: رقاقة فلتر طابور A-02 (new/resubmitted/edits) وقائمة A-05 (approved/in_review/rejected/suspended/paused)",
  /* ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): المشروع الموحد صاحب
   * الحجز في نموذج O-05 (مع الحجز الجديد)، والحجز القائم في وضع التعديل
   * ص1 (O-05 بوضع التعديل قبل الرد). */
  project: "ديليفري v2 3ب: المشروع الموحد صاحب الحجز في نموذج O-05 (من الرابط أو الملف)",
  booking: "ديليفري v2 3ب: الحجز القائم في وضع التعديل ص1 (زر «عدّل الطلب» من O-10)",
  /* تدقيق ما بعد التنفيذ (الالتزام d3365fdc): جملة مقدمة P-13 تظهر فقط
   * إذا جاء الزائر من تتبّع طلبات P-12 (?seen=1). */
  seen: "تدقيق ما بعد التنفيذ: جملة مقدمة P-13 الشرطية من P-12 (seen=1 — ReturnBalancesPage)",
  /* #46 (المرحلة 2-أ — أمر المالك 26/12/2026): فشل خطوة بعد نجاح إنشاء
   * الطلب ينقل المستخدم لصفحة الطلب المحفوظ بالخطوة الناقصة وسبب الخطأ
   * ليكملها من هناك بالنص المعتمد — قيمتا عرض تُقرآن عند الفتح فقط. */
  incomplete:
    "#46 (المرحلة 2-أ): الخطوة الناقصة بعد إنشاء الطلب (deliver/prepayment/delivery-cost — SaleDetailPage)",
  error: "#46 (المرحلة 2-أ): سبب فشل الخطوة الناقصة تحت النص المعتمد S-SALE-INCOMPLETE (SaleDetailPage)",
  /* #1 (المرحلة 2-ب — أمر المالك 26/12/2026): رصيد البدء المحفوظ في رابط
   * رجوع P-52 من نماذج الأسئلة (rc/ra مع c/a) — الصفحة تنبنى من جديد
   * بعد الإجابة والإجابة حرّكت المسجَّل، فلا يُعاد حسابه من رد فروق لاحق
   * (§3.10 و§7.2-5 — مدخل complete الصادق). الفارغ = مجهول الافتتاح. */
  rc: "#1 (المرحلة 2-ب): رصيد النقد المسجَّل لحظة أول «التالي» محفوظاً في رجوع P-52 (ReconcilePage — الفارغ = مجهول)",
  ra: "#1 (المرحلة 2-ب): رصيد الحساب المسجَّل لحظة أول «التالي» محفوظاً في رجوع P-52 (ReconcilePage — الفارغ = مجهول)",
  /* ديليفري v2 — الجزء 4أ (نفس-الـPR 07/12/2026): معاملات سياق O-13/O-14 —
   * قيم عرض تُقرأ عند الفتح فقط ولا تدخل أي حالة محفوظة. */
  rebook:
    "ديليفري v2 4أ/O-13: وضع «احجز الطلب نفسه» — تعبئة O-05 من الحجز القائم وإرساله طلبًا جديدًا (rebook=1 مع booking=)",
  name: "ديليفري v2 4أ/O-14: اسم عميل طلب مانج يُعبّأ في مستلم نموذج O-05 (الاسم والعنوان فقط — 0.6)",
  address: "ديليفري v2 4أ/O-14: عنوان تسليم طلب مانج يُعبّأ في «إلى أين» بنموذج O-05 (بلا أي مبلغ — 0.6)",
  /* لوحة الإدارة — الخطوة 5 (أ.6): فلتر الشخص في السجل — يصل من رابط
   * «سجله» في صفحة الشخص ويُقرأ عند الفتح مرة واحدة. */
  person: "لوحة الإدارة الخطوة 5 (أ.6): فلتر الشخص في السجل من رابط «سجله» في صفحة الشخص (identityId)",
  /* الموجة 1 (سوق Micro — أمر docs/market/orders/wave-1.md الخطوتان 3-4،
   * نفس-الـPR 14/12/2026): معاملات التصفح الأربعة — q وscope عادا للمعجم
   * بمستهلكين أحياء جدد بعد خروجهما في جرد حذف M6.1، ومعها معاملا سياق
   * القسم category وsub. كلها قيم عرض تُقرأ عند الفتح مرة واحدة ولا تدخل
   * أي حالة محفوظة. */
  q: "الموجة 1 (سوق Micro): نص البحث في M-04 (/market/search?q= — يصل من لوحة M-16)",
  scope: "الموجة 1 (سوق Micro): وضع نتائج M-04 (scope=latest من «عرض الكل» في M-01؛ وإلا بحث)",
  category: "الموجة 1 (سوق Micro): سياق القسم في M-04 ولوحة M-16 (بحث داخل قسم — categoryId)",
  sub: "الموجة 1 (سوق Micro): القسم الفرعي المحدد مسبقاً في M-03 وM-16 وM-04 (subcategoryId)",
  /* الموجة 2 (سوق Micro — أمر docs/market/orders/wave-2.md الخطوة 3،
   * نفس-الـPR 14/12/2026): حالة الفلاتر المطبقة في رابط الصفحة (§10.2-7
   * — تبقى عند الرجوع من التفاصيل وتُمسح عند الخروج من السوق) — قيم عرض
   * تُقرأ وتُكتب من marketFilters.ts وحده ولا تدخل أي حالة محفوظة.
   * قائمة كاملة بمفاتيح الربط القصيرة حرفياً كما في الأمر. */
  cat: "الموجة 2 (سوق Micro): الأقسام الرئيسية المطبقة في M-04 (categoryIds مفصولة بفواصل)",
  city: "الموجة 2 (سوق Micro): مدن فلتر الموقع الكاملة في M-03/M-04 (cityIds)",
  area: "الموجة 2 (سوق Micro): مناطق فلتر الموقع المحددة في M-03/M-04 (areaIds)",
  deliver: "الموجة 2 (سوق Micro): مدن «يوصّل إلى» المطبقة في M-03/M-04 (deliverCityIds)",
  pay: "M5.8 (مانج-في₂): قفل نموذج P-63 على السداد من P-45 (pay=1)؛ والموجة 2 (سوق Micro): طرق الدفع المطبقة في M-03/M-04 (paymentMethods مفصولة بفواصل)",
  price: "الموجة 2 (سوق Micro): طرق التسعير المطبقة في M-03/M-04 (priceModes مفصولة بفواصل)",
  cond: "الموجة 2 (سوق Micro): الحالة المطبقة في M-03/M-04 (new/used مفصولة بفواصل)",
  avail: "الموجة 2 (سوق Micro): التوفر المطبق في M-03/M-04 (availabilities مفصولة بفواصل)",
  since: "الموجة 2 (سوق Micro): نافذة وقت النشر المطبقة في M-03/M-04 (24h/week/month — قيمة واحدة)",
  prop: "الموجة 2 (سوق Micro): قيم خصائص القسم المطبقة في M-03 (propertyValueIds مفصولة بفواصل)",
  verified: "الموجة 2 (سوق Micro): مفتاح «موثّق فقط» مفعّل في M-03/M-04 (verified=1)",
  jordan: "الموجة 2 (سوق Micro): مفتاح «صنع في الأردن» مفعّل في M-03/M-04 (jordan=1)",
  sort: "الموجة 2 (سوق Micro): الترتيب المطبق في M-03/M-04 (newest/nearest/most_contacted — §10.4)",
  my: "الموجة 2 (سوق Micro): «منطقتي» للزائر في رابط الصفحة (my=cityId[,areaId] — MK-13؛ للمسجل في الخادم)",
  /* سوق-30 (أمر market-part1، مراجعة PR #477): «إعلانات أخرى من المورد» —
   * فلتر المورد الخفي في شاشة النتائج (?vendor=mk_vendor.id) وعنوان
   * الشاشة «إعلانات {الاسم}» (?vendorName= الاسم المشفّر في الرابط —
   * بطاقة التصفح لا تحمل اسم المورد). */
  vendor: "سوق-30: معرّف مورد نصي لشاشة إعلانات مورد واحد (vendorId)",
  vendorName: "سوق-30: اسم المورد لعنوان «إعلانات {الاسم}» من رابط المشاركة",
  /* الموجة 4 (سوق Micro — أمر docs/market/orders/wave-4.md الخطوة 4،
   * نفس-الـPR 16/12/2026): وضع المعاينة S-06 — «اعرض الإعلان كما سيظهر»
   * من المحرر يفتح M-09 بمسودة مالكه (?preview=1): يُكرَّم للمالك حصراً
   * (الشريط معطل بسطر «للمعاينة فقط.») وقيمة عرض تُقرأ عند الفتح فقط
   * ولا تدخل أي حالة محفوظة. */
  preview:
    "الموجة 4 (سوق Micro): وضع المعاينة S-06 في M-09 (?preview=1 — من «اعرض الإعلان كما سيظهر» في المحرر؛ للمالك حصراً)",
  /* الموجة 6 (سوق Micro — أمر docs/market/orders/wave-6.md الخطوة 3،
   * نفس-الـPR 19/12/2026): فتح ورقة S-4 فوق S-1 — وجهة صف قرار التوثيق
   * المرفوض في مركز التنبيهات (مشتق العرض النقي marketNotificationTarget
   * يرسل /market/vendor?verify=1)؛ قيمة عرض تُقرأ عند الفتح مرة واحدة
   * من MarketMyListings ولا تدخل أي حالة محفوظة. */
  verify:
    "الموجة 6 (سوق Micro): فتح ورقة S-4 فوق S-1 (?verify=1 — من مركز التنبيهات عند قرار التوثيق المرفوض)",
};

const PRODUCTION_DIRS = ["../pages", "../app", "../components", "../application"];
const PARAM_READ_PATTERN = /\.get\("([A-Za-z][A-Za-z0-9]*)"\)/g;

function listProductionFiles(): string[] {
  const files: string[] = [];
  for (const dir of PRODUCTION_DIRS) {
    const absolute = fileURLToPath(new URL(dir, import.meta.url));
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = `${dir}/${entry}`;
        const stat = statSync(full);
        if (stat.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) files.push(full);
      }
    };
    walk(absolute);
  }
  return files;
}

describe("EXE-016 — معجم معاملات الوصل العميقة (تزامن القراءة والإنتاج)", () => {
  it("لا قراءة خام لمعامل خارج المعجم الموثق", () => {
    const files = listProductionFiles();
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      /* القراءات المرتبطة بـURLSearchParams فقط: نتجاهل قراءات Map/مفاتيح
       * أخرى غير الاستعلام بتحديد أنماط الاستعلام حولها. */
      for (const match of content.matchAll(PARAM_READ_PATTERN)) {
        const param = match[1];
        if (!(param in DOCUMENTED_PARAMS)) {
          const line = content.slice(0, match.index).split("\n").length;
          offenders.push(`${file.split("client/src/")[1]}:${line} يقرأ معامل غير موثق: ${param}`);
        }
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("لا معامل موثق بلا مستهلك حقيقي في الإنتاج", () => {
    const contents = listProductionFiles().map(file => readFileSync(file, "utf8"));
    const allProduction = contents.join("\n");
    const unconsumed: string[] = [];
    for (const param of Object.keys(DOCUMENTED_PARAMS)) {
      if (!allProduction.includes(`.get("${param}")`)) {
        unconsumed.push(param);
      }
    }
    expect(unconsumed, `معاملات بلا مستهلك: ${unconsumed.join(", ")}`).toEqual([]);
  });

  it("لا إنتاج لروابط بالمعاملات المتقاعدة: from يُقرأ توافقًا فقط وto تقاعد كليًا", () => {
    const files = listProductionFiles();
    const offenders: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const path = file.split("client/src/")[1];
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        /* السطور الإنتاجية (لا تعليقات) التي تُنتج from=/to= داخل URL حرفيًا. */
        if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
        if (/[`"'](\?|&)from=/.test(line) || /[`"'](\?|&)to=/.test(line)) {
          offenders.push(`${path}: ${trimmed.slice(0, 90)}`);
        }
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("قيم focus المعجمية الحية فقط (الميتة حُذفت مع EXE-016)", () => {
    const contract = readRepoFile("../app/navigationContract.ts");
    expect(contract).toContain('"capacity"');
    expect(contract).toContain('"recurrence"');
    expect(contract).toContain('"guided-import"');
    expect(contract).not.toContain('"export"');
    expect(contract).not.toContain('"today"');
    expect(contract).not.toContain('"priority"');
  });
});
