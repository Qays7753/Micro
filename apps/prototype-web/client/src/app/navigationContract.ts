/**
 * عقد التنقل الموحّد (المجموعة ١ — أساس التجربة) + EXE-016 (الموجة ٣ — NAV-003):
 * كل مسار يمكن فتحه من أكثر من سياق يحفظ وجهة رجوعه ويعود إليه بأمان.
 *
 * القواعد الملزمة (وثّقت في docs/contracts/26-navigation-referrer-and-deep-link-contract.md):
 * 1. `?returnTo=<internal-path>` هو وعاء وجهة الرجوع القانوني (EXE-016)؛
 *    قيمته مسار داخلي فقط (لا Open Redirect ولا مخطط خارجي)، وإلا يُهمل
 *    ويُستعمل البديل القانوني الموثّق لكل محرر. الرابط القديم `?from=`
 *    يُقرأ للتوافق الخلفي فقط — الإنتاج الجديد يُنتج `returnTo` حصرًا.
 * 2. معاملات الوصل العميقة معجم محصور وموثق: `focus` / `layer` / `mode` /
 *    `event` / `returnTo` / `purchase` / `material`. أي قيمة مجهولة أو معطوبة
 *    تُهمل بصمت — لا انفجار ولا سلوك غريب. المعامل العام `?to` تقاعد مع
 *    EXE-016 (كان محجوزًا بلا منتج ولا مستهلك)؛ ووجهة المحفظة في التوزيع
 *    صارت `destinationWalletId` الدلالية — لا قيمة متعددة المعاني أبدًا.
 * 3. الوصلة العميقة الصحيحة تفتح القسم أو الفعل المعيّن، لا الصفحة العامة.
 * 4. البدء البارد أو التحديث يحفظ النية (المسار+المعاملات في URL) أو يُخفّضها بأمان.
 */

export type DeepLinkFocus =
  | "capacity" /* جدول المواعيد: افتح طبقة السعة حيث يُقرأ الضغط */
  | "recurrence" /* جدول المواعيد: افتح طبقة التكرار */
  | "guided-import"; /* الإعدادات: افتح بطاقة إدخال الموقف الافتتاحي */

export type DeepLinkMode = "cover"; /* طبقة كاملة فوق الشاشة القائمة */

export type DeepLinkLayer =
  "corrections" /* مالي: سجل التصحيحات */ | "events"; /* مالي: سجل الأحداث المالية */

export type DeepLinkParams = {
  focus: DeepLinkFocus | null;
  layer: DeepLinkLayer | null;
  mode: DeepLinkMode | null;
  event: string | null;
  /* وجهة الرجوع القانونية (EXE-016) — إنتاج جديد حصرًا. */
  returnTo: string | null;
  /* التوافق الخلفي فقط: الرابط القديم `?from=` يُقرأ ولا يُنتج. */
  from: string | null;
  /* المجموعة ٢ (عقد ٢٨ / TR-07): جسر الاستلام — يفتح محرر الاستلام بشراء محدد. */
  purchase: string | null;
  /* المجموعة ٢ (عقد ٢٨): مادة محددة في محررات الحركات — لا افتراض صامت لأول مادة. */
  material: string | null;
};

const KNOWN_FOCUS_VALUES: readonly DeepLinkFocus[] = ["capacity", "recurrence", "guided-import"];
const KNOWN_LAYER_VALUES: readonly DeepLinkLayer[] = ["corrections", "events"];
const KNOWN_MODE_VALUES: readonly DeepLinkMode[] = ["cover"];

/** مسار داخلي آمن: يبدأ بـ/، بلا فراغات، وبلا مخطط خارجي — يُهمل ما عداه. */
export function isSafeInternalPath(value: string): boolean {
  if (!value.startsWith("/") || value.length > 256) return false;
  if (/[\s"'<>\0]/.test(value)) return false;
  if (value.startsWith("//")) return false; // بروتوكول-نسبي خارجي
  return true;
}

function firstKnown<T extends string>(value: string | null, known: readonly T[]): T | null {
  if (value === null) return null;
  return (known as readonly string[]).includes(value) ? (value as T) : null;
}

/** قراءة دفاعية لسلسلة الاستعلام (search فقط، بلا hash) — القيم المجهولة تصبح null. */
export function parseDeepLink(search: string | null | undefined): DeepLinkParams {
  let query: URLSearchParams;
  try {
    query = new URLSearchParams(search ?? "");
  } catch {
    return {
      focus: null,
      layer: null,
      mode: null,
      event: null,
      returnTo: null,
      from: null,
      purchase: null,
      material: null,
    };
  }
  /* EXE-016: returnTo هو الإنتاج القانوني؛ from يُقرأ للتوافق الخلفي فقط.
   * المعامل العام `to` تقاعد ولا يُقرأ أبدًا — الرابط القديم الغامض يُهمل
   * بأمان (لا يختار وجهة ولا محفظة عشوائية). */
  const returnTo = query.get("returnTo");
  const from = query.get("from");
  /* المجموعة ٢ (عقد ٢٨): معرّفات الشراء والمادة كقيد الحدث — شكل معرّف آمن مقيد. */
  const idShape = /^[A-Za-z0-9_-]{1,64}$/;
  const purchase = query.get("purchase");
  const material = query.get("material");
  return {
    focus: firstKnown(query.get("focus"), KNOWN_FOCUS_VALUES),
    layer: firstKnown(query.get("layer"), KNOWN_LAYER_VALUES),
    mode: firstKnown(query.get("mode"), KNOWN_MODE_VALUES),
    /* معرّف الحدث المالي حر الشكل لكنه مقصور ومقيد بالطول ومحارف آمنة. */
    event:
      query.get("event") && idShape.test(query.get("event") as string)
        ? (query.get("event") as string)
        : null,
    returnTo: returnTo && isSafeInternalPath(returnTo) ? returnTo : null,
    from: from && isSafeInternalPath(from) ? from : null,
    purchase: purchase && idShape.test(purchase) ? purchase : null,
    material: material && idShape.test(material) ? material : null,
  };
}

/** إلحاق معاملات بالمسار مع الحفاظ على الاستعلام القائم — بلا ازدواج. */
export function appendQueryParams(path: string, params: Record<string, string | null | undefined>): string {
  const [pathname, existingSearch = ""] = path.split("?", 2);
  const query = new URLSearchParams(existingSearch);
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (query.get(key) === value) continue;
    query.set(key, value);
  }
  const search = query.toString();
  return search ? `${pathname}?${search}` : pathname;
}

/** وصلة تحفظ وجهة الرجوع: `withReturnTo(target, source)` — الوجهة مسار داخلي فقط.
 * (EXE-016) المُسلسِل القانوني الوحيد لمعامل الرجوع — يُنتج `?returnTo=`
 * حصرًا ولا يُنتج `?from=` ولا `?to=` أبدًا؛ قراءة `from` القديمة توافقٌ لا إنتاج. */
export function withReturnTo(target: string, source: string): string {
  if (!isSafeInternalPath(source)) return target;
  return appendQueryParams(target, { returnTo: source });
}

/**
 * حل مسار الرجوع: `?returnTo` (القانوني) ثم `?from` (توافق قديم) إن وُجدا
 * وصالحين، وإلا البديل القانوني الموثّق. الوجهة التي تساوي المسار الحالي
 * نفسه (حلقة) تُهمل — رجوع للأصل لا دوران.
 */
export function resolveReturnPath(
  search: string | null | undefined,
  canonicalFallback: string,
  currentPathname?: string,
): string {
  const { returnTo, from } = parseDeepLink(search);
  const source = returnTo ?? from;
  if (source && source !== currentPathname && isSafeInternalPath(source)) return source;
  return canonicalFallback;
}

/**
 * (EXE-016) مصدر الرجوع الفعّال لسلسلة استعلام — `returnTo` ثم `from` القديم.
 * لأسطح تعيد نشر المصدر في روابطها (الكشف/النشاط) بدل قراءة خام مزدوجة.
 */
export function referrerPath(search: string | null | undefined): string | null {
  const { returnTo, from } = parseDeepLink(search);
  return returnTo ?? from;
}

/**
 * البديل القانوني لكل مسار عميق — سجل واحد، لا أهداف رجوع ثابتة مبعثرة في الصفحات.
 * عند غياب `?returnTo` هذه هي الوجهة الموثّقة (نفس سلوك ما قبل المجموعة ١ حيث وُجد).
 */
export const canonicalReturnFallbacks: Readonly<Record<string, string>> = {
  "/direct-sales/new": "/orders",
  "/orders/new": "/orders",
  "/orders/draft/new": "/orders",
  "/finance/withdraw": "/finance",
  "/finance/owner-entitlement": "/finance",
  "/finance/g5/declaration": "/finance",
  "/cash/wallet/new": "/cash",
  "/cash/transfer": "/cash",
  "/cash/distribute": "/cash",
  "/cash/count": "/cash",
  "/inventory/material/new": "/inventory",
  "/schedule": "/",
  "/parties": "/finance",
  "/profile": "/",
  /* المجموعة ٢ (Scope B): ورقة التحصيل — البديل القانوني هو الرئيسية (المركز). */
  "/collect": "/",
  /* المجموعة ٢ (§9.2): كشف الفترة — يفتح من مالي والرئيسية؛ البديل مالي. */
  "/finance/statement": "/finance",
  /* المجموعة ٥ (عقد ٣٠): القارئ الكامل للنشاط — بيته مالي؛ يُفتح من الرئيسية
   * («افتح السجل الكامل») ومن مالي؛ البديل القانوني مالي. */
  "/finance/activity": "/finance",
  /* UNIT-040 (تنفيذ S15 بالأمر الموحد §5): بديل مسار معاينة المشاركة أزيل
   * مع القدرة الملغاة — لا مسار مشاركة ولا بديل قانوني له. */
  /* المجموعة ٤ (عقد ٢٩): الأصول والقروض تُفتح من مالي — البديل القانوني مالي. */
  "/assets": "/finance",
  "/assets/new": "/assets",
  "/loans": "/finance",
  "/loans/new": "/loans",
  /* المجموعة ٣ (Scope C — §9.3): الحاسبة وصفحة التقدير — البديل القانوني أدواتي (بيتهما). */
  "/tools/calculator": "/tools",
  /* S10 (UNIT-030): أدوات التخطيط T02–T05 — بديلها الكنوني مقعد أدوات المشروع. */
  "/tools/hour-value": "/tools",
  "/tools/sales-quantity": "/tools",
  "/tools/invoice-share": "/tools",
  "/tools/idea-review": "/tools",
  /* S17 (DOC-026 / UNIT-033 — قرار المالك «فحص البيانات» داخل الإعدادات):
   * المسار المستقل القديم يوجه إلى الإعدادات (بيت الفحص الجديد)؛ بديله
   * الكنوني المالية صار للسطح المتقاعد، والقسم الحي داخل الإعدادات. */
  "/tools/integrity": "/settings",
  /* F01: سطح «المزيد من المالية» — بديله الكنوني المستوى الأول للمالية. */
  "/finance/more": "/finance",
  /* F04 (قرار المالك — Wave 4.2): البديل الكنوني للكتالوج صار الرئيسية —
   * بيت قسم «منتجاتي وخدماتي» المعلن بعد تنظيف أدواتي (تحديث موثق واحد مع
   * عقد ٢٦ §2.2 واختباره). */
  "/catalog": "/",
  /* EX-D18 (عقد 26 §8 — بوابة الكود 2026-11-12): بدائل رجوع السوق —
   * المحررات تعود لمساحة المورد، والتفاصيل للسوق؛ عقد 26 §2.2. */
  "/market/vendor": "/market",
  "/market/review": "/market",
  "/market/listing/:id": "/market",
  "/market/vendor/new": "/market/vendor",
  "/market/vendor/:id": "/market/vendor",
  /* EX-D18 (عقد 26 §8): بدائل رجوع التوصيل وبوابة السائق. */
  "/delivery/booking/new": "/delivery",
  "/delivery/booking/:id": "/delivery",
  "/delivery/drivers": "/delivery",
  /* طابور مراجعة التوصيل (OD17/OD22/OD28–OD31) يعود إلى بيت التوصيل. */
  "/delivery/review": "/delivery",
  /* جذر بوابة السائق وجهتها نفسها؛ البديل هنا للبدء البارد بلا سياق فقط
   * (رابط خارجي) — داخل البوابة كل رجوع يعود لأصلها /driver. */
  "/driver": "/",
  "/driver/booking/:id": "/driver",
  /* EX-D21 (Phase B): Ask Micro تعود لأصل سياقها عبر ?returnTo القياسي؛
   * بديل البدء البارد بلا سياق هو الرئيسية. */
  "/ask": "/",
  /* M5.3 (مانج-في₂ المرحلة 5): محرر المنتج P-23/P-24 يعود لقائمة منتجاتي
   * P-22 (بيته — فُتح منها) بلا سياق. */
  "/manage/products/new": "/manage/products",
  "/manage/products/:id": "/manage/products",
  /* M5.5 (مانج-في₂ المرحلة 5): أوراق الصناديق P-38/P-39/P-40 تعود إلى
   * P-37 (بيتها). */
  "/manage/boxes/add": "/manage/boxes",
  "/manage/boxes/merge": "/manage/boxes",
  "/manage/boxes/split": "/manage/boxes",
  /* M5.6: إضافة مستحق/التزام سابق P-46 تعود إلى P-44 (بيتها). */
  "/manage/balances/add-prior": "/manage/balances",
  /* M5.8: نماذج العمليات P-60–P-68 — بداية باردة بلا مصدر تعود لبيتها:
   * الأزرار السريعة من P-10/P-30 والتحويل من P-37. */
  "/manage/op/sale": "/",
  "/manage/op/collect": "/",
  "/manage/op/expense": "/",
  "/manage/op/owner": "/",
  "/manage/op/transfer": "/manage/boxes",
};

/** البديل القانوني لمسار بمعرّف: يُستخرج من نمط المسار لا من قائمة مغلقة. */
export function canonicalReturnFor(pathname: string): string {
  const exact = canonicalReturnFallbacks[pathname];
  if (exact) return exact;
  if (pathname.startsWith("/orders/draft/")) return "/orders";
  if (pathname.startsWith("/orders/")) return "/orders";
  if (pathname.startsWith("/direct-sales/")) return "/orders";
  if (pathname.startsWith("/schedule/")) return "/schedule";
  /* M5.4: تقارير المالية P-31/P-32/P-33 تعود إلى P-30 (بيتها). */
  if (pathname.startsWith("/manage/finance/")) return "/manage/finance";
  /* M5.8: نموذجا الطلب المرتبطان (توصيل/دفعة) بمعرفهما يعودان إلى متتبّع
   * الطلبات (بيت الطلب P-20)؛ بلا معرف (وضع التصحيح) يعودان إلى السجل. */
  if (pathname.startsWith("/manage/op/sale-delivery")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/prepayment")) return "/manage/tracker";
  /* M5.9: نوافذ المواقف المرتبطة بطلب تعود إلى طلبه؛ وإلغاء الحركة إلى
   * تفاصيلها؛ «لن يُحصَّل» بلا سياق إلى المستحقات. */
  if (pathname.startsWith("/manage/op/deliver/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/cancel-sale/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/return/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/undo-delivery/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/price-correction/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/tracker-hide/")) return "/manage/tracker";
  if (pathname.startsWith("/manage/op/cancel/")) return "/manage/activity";
  if (pathname.startsWith("/manage/op/write")) return "/manage/balances";
  if (pathname.startsWith("/finance/")) return "/finance";
  if (pathname.startsWith("/suppliers/")) return "/suppliers";
  if (pathname.startsWith("/cash/")) return "/cash";
  if (pathname.startsWith("/inventory/")) return "/inventory";
  /* المجموعة ٤ (تصحيح مراجعة 4-c): تفاصيل الأصل/القرض بلا مصدر تعود لقائمتها
   * لا للرئيسية — نفس نمط الطلبات والمحافظ. */
  if (pathname.startsWith("/assets/")) return "/assets";
  if (pathname.startsWith("/loans/")) return "/loans";
  if (pathname.startsWith("/catalog")) return "/catalog";
  if (pathname.startsWith("/market/vendor/")) return "/market/vendor";
  if (pathname.startsWith("/market/listing/")) return "/market";
  if (pathname.startsWith("/delivery/")) return "/delivery";
  if (pathname.startsWith("/driver")) return "/driver";
  if (pathname.startsWith("/ask")) return "/";
  if (pathname.startsWith("/tools")) return "/tools";
  if (pathname === "/profile") return "/";
  return "/";
}
