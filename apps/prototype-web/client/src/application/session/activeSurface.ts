/**
 * M-11 (أمر حماية البيانات والتوصيل 26/12/2026): «الواجهة النشطة» —
 * مكان واحد يعرّفها ويحلّها ويحفظ آخر اختيار. الواجهتان: owner (شريط
 * صاحب المشروع) وdriver (شريط السائق). المورد ليس واجهة منفصلة في
 * المواصفة بل قسم داخل السوق.
 *
 * الترتيب حرفياً كما في الأمر: المسار الحالي أولاً (/v2/driver/* تعني
 * سائقاً)، ثم آخر اختيار محفوظ — يُتحقق منه مقابل الجلسة عند كل فتح
 * ويُمسح عند الخروج (داخل دورة خروج بيت الجلسة)، ثم الدور الوحيد
 * الموجود (سائق بلا مشروع محلي وبلا دور مورد)، وإلا فواجهة المالك.
 *
 * الصلاحيات تُحسم على الخادم كما هي — الواجهة النشطة تنقّل فقط ولا
 * تُستعمل لمنح صلاحية (نص البند حرفياً).
 *
 * التخزين localStorage مباشرة بسابقة موثقة (نمط recentSearches نفسه):
 * قيمة عرض واحدة بلا أي أثر مالي ولا دخول في تصدير أو لقطة، والفشل
 * (خصوصية/امتلاء) صامت إلى حالة فارغة صادقة.
 */

/** الواجهتان المعرفتان في المواصفة (9.0/G-04) — لا ثالث لهما. */
export type ActiveSurface = "owner" | "driver";

const STORAGE_KEY = "micro.shell.activeSurface.v1";

/** الشكل البنيوي الذي تحتاجه الحل من الجلسة — بلا استيراد عابر بين بيوت
 * التطبيق (الحقول نفسها في NetworkSession الحقيقي). */
export interface SurfaceSessionShape {
  authenticated?: boolean;
  driver?: { status: string } | null;
  vendor?: { status: string } | null;
}

export interface ActiveSurfaceInput {
  /** المسار المجرد الحالي (بلا استعلام). */
  pathname: string;
  /** جلسة الشبكة الحية (قد تكون بلا أدوار بعد — كلها اختيارية). */
  session: SurfaceSessionShape;
  /** هل في هذا الجهاز مشروع مانيج محلي؟ (null = غير معروف بعد). */
  hasLocalProject: boolean | null;
}

/** آخر اختيار محفوظ — null إن لم يُحفظ شيء أو فسدت القراءة. */
export function readSavedActiveSurface(): ActiveSurface | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === "owner" || raw === "driver") return raw;
    return null;
  } catch {
    return null;
  }
}

/** حفظ آخر اختيار (خروجه الصامت عند فشل التخزين لا يغير شيئاً حياً). */
export function saveActiveSurface(surface: ActiveSurface): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, surface);
  } catch {
    /* الخصوصية الممنوعة أو الامتلاء — الاختيار يعود للترتيب العام. */
  }
}

/** مسح آخر اختيار — يُستدعى عند الخروج الناجح (دورة بيت الجلسة). */
export function clearSavedActiveSurface(): void {
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* لا شيء يُحفظ أصلاً عند فشل الوصول. */
  }
}

/** واجهة السائق متاحة للجلسة؟ سجل سائق موجود ودوره لم يُزَل (الموقوف
 * يكمل ما معه — M-38، والمسودة/قيد المراجعة/المرفوض حالته تُعرض). */
export function driverSurfaceAvailable(session: SurfaceSessionShape): boolean {
  return session.driver != null && session.driver.status !== "removed";
}

/** حلّ الواجهة النشطة بالمكان الواحد — الترتيب حرفياً كما في الأمر:
 * المسار، ثم المحفوظ المتحقق ضد الجلسة، ثم الدور الوحيد، وإلا المالك. */
export function resolveActiveSurface(input: ActiveSurfaceInput): ActiveSurface {
  /* 1. المسار الحالي أولاً: /v2/driver/* تعني واجهة السائق. */
  if (input.pathname.startsWith("/v2/driver/")) return "driver";
  /* 2. آخر اختيار محفوظ — يُتحقق منه مقابل الجلسة عند كل فتح (إزالة الدور
   * تعيد المستخدم إلى واجهة صالحة: المحفوظ سائق لا قيمة له بلا سائق). */
  const saved = readSavedActiveSurface();
  if (saved === "driver" && driverSurfaceAvailable(input.session)) return "driver";
  if (saved === "owner") return "owner";
  /* 3. الدور الوحيد الموجود: سائق بلا مشروع محلي وبلا دور مورد — واجهة
   * السائق (المشروع المحلي غير المعروف بعد يُعامل كمالك مؤقتاً فلا يومض
   * الشريط لحظة الإقلاع — نمط «لا يومض إخفاء» نفسه). */
  if (
    input.hasLocalProject === false &&
    driverSurfaceAvailable(input.session) &&
    input.session.vendor == null
  ) {
    return "driver";
  }
  /* 4. غير ذلك: واجهة المالك — الافتراض للجميع. */
  return "owner";
}
