/*
 * بوابة الدخول (أمر المالك — البرومبت الموحّد 2026-12-01، الجزء 2): حارس
 * ميكانيكي لمزامنة بوابة الجلسة مع الموجّه الحي — بأسلوب RouterSmokeSync
 * نفسه: يقرأ مصدر MicroRouter.tsx مباشرة فيفشل بالاسم عند أي انجراف صامت:
 *  - كل مسار من عائلة مانج (/manage* و/finance و/orders و/) محاط بـ
 *    requireSession(…) بسطر واحد عند مساره؛
 *  - ولا مسار آخر يُحاط (سلوك السوق والتوصيل والسائق واسأل والمشرف
 *    والأدوات والإعدادات وملف المالك والتأسيس والخصوصية كما هو)؛
 *  - ومسار /privacy موجود وعام (بلا بوابة) — رابط سطر الموافقة يعمل.
 * التطبيق على جزء جديد لاحقًا = السطر نفسه: component={requireSession(X)}.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROUTER_SOURCE = resolve(import.meta.dirname, "MicroRouter.tsx");

interface RouteLine {
  path: string;
  component: string;
}

function routerComponentRoutes(): RouteLine[] {
  const source = readFileSync(ROUTER_SOURCE, "utf8");
  const matches = [...source.matchAll(/<Route\s+path="([^"]+)"\s+component=\{([^}]+)\}\s+\/>/g)];
  return matches.map(match => ({ path: match[1], component: match[2].trim() }));
}

/** عائلة مانج المحمية: كل أسطح مانج-في₂ وأفواهها في الشريط (P-10/P-20/P-30).
 * ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): أسطح
 * G-03/G-05 (/v2/notifications*) محاطة بـ requireSession عمدًا — الإشعارات
 * والاشتراكات تُقرأ وتُكتب بجلسة موثّقة فقط (12.1)، وهي خارج عائلة مانج
 * فتُضاف هنا للسماح بغلفها المقصود دون كسر العقد الميكانيكي. */
function isManageFamilyRoute(path: string): boolean {
  return (
    path.startsWith("/manage") ||
    path === "/finance" ||
    path === "/orders" ||
    path === "/" ||
    path === "/v2/notifications" ||
    path === "/v2/notifications/setup" ||
    /* ديليفري v2 — الجزء 3أ (نفس-الـPR 06/12/2026): كل أسطح السائق
     * D-01…D-16 ولوحة الإدارة A-01…A-07 محاطة بـ requireSession عمدًا —
     * التقديم والملف والمراجعة كلها بجلسة موثّقة فقط (12.1). */
    path.startsWith("/v2/driver") ||
    path.startsWith("/v2/admin/delivery") ||
    path === "/v2/choose-role" ||
    /* ديليفري v2 — الجزء 3ب (نفس-الـPR 06/12/2026): أسطح صاحب المشروع
     * المحجوزة بجلسة عمدًا — الحجز ونموذجه وتفاصيله ومشروعه السريع
     * كلها بجلسة موثّقة فقط (O-05/O-07/O-09/O-10/V-04)، وهي خارج عائلة
     * مانج فتُضاف هنا للسماح بغلفها المقصود دون كسر العقد الميكانيكي. */
    path === "/v2/quick-project" ||
    path.startsWith("/v2/booking") ||
    /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026): المبالغ لدى السائقين
     * O-15 بصفحتيها — مال المشروع وجلسة موثّقة فقط (ر-ص9). */
    path.startsWith("/v2/money") ||
    /* أمر ما قبل الإطلاق 6.3 (SYS-42/45، نفس-الـPR 23/12/2026): مركز
     * إشعارات المالك الموحّد /notifications خلف الجلسة عمدًا — الإشعارات
     * شخصية تُقرأ وتُعلّم بجلسة موثّقة فقط، وهو خارج عائلة مانج فيُضاف
     * هنا للسماح بغلفه المقصود (نمط G-03 نفسه). */
    path === "/notifications"
  );
}

/* M-50 (أمر phase3-general — 27/12/2026، DOC-054): الإرساء على مستوى
 * الملف غيّر الشكل الحرفي من component={requireSession(X)} عند المسار إلى
 * ثابت معرّف مرة واحدة على مستوى الملف (const GatedX = requireSession(X)
 * يُستعمل عند المسار) — لأن الاستدعاء داخل الرسم كان يهدم الشاشة المحمية
 * ويعيد بناءها في كل رسم. البرهان هنا يبقى ميكانيكياً كاملاً: كل مكون
 * Gated* يستعمله مسار من عائلة مانج يجب أن يكون معرّفاً فعلاً بـ
 * requireSession( على مستوى الملف (وLegacy*Route بـ adminLegacyRoute التي
 * تحمل requireSession لغير المدير) — وإلا فشل الاختبار بالاسم. */
function hoistedGatedComponents(source: string): {
  gated: Set<string>;
  legacy: Set<string>;
} {
  const gated = new Set([...source.matchAll(/^const (Gated\w+) = requireSession\(/gm)].map(m => m[1]));
  const legacy = new Set([...source.matchAll(/^const (Legacy\w+) = adminLegacyRoute\(/gm)].map(m => m[1]));
  return { gated, legacy };
}

describe("بوابة الدخول — مزامنة ميكانيكية مع الموجّه الحي", () => {
  it("كل مسار من عائلة مانج محاط بـ requireSession", () => {
    const routes = routerComponentRoutes();
    const { gated: hoistedGated, legacy: hoistedLegacy } = hoistedGatedComponents(
      readFileSync(ROUTER_SOURCE, "utf8"),
    );
    /* لوحة الإدارة — الخطوة 4 (أ.13، نفس-الـPR): مسارات /v2/admin/delivery*
     * القديمة صارت إحالات للمدير إلى نظائرها داخل /admin عبر adminLegacyRoute
     * — والغلاف نفسه يحمل requireSession لغير المدير (الشاشة كما كانت)،
     * فالقبول بالبادئتين يحفظ العقد: البوابة موجودة في كل حال. */
    const ungated = routes.filter(
      route =>
        isManageFamilyRoute(route.path) &&
        !route.component.startsWith("requireSession(") &&
        !route.component.startsWith("adminLegacyRoute(") &&
        !hoistedGated.has(route.component) &&
        !hoistedLegacy.has(route.component),
    );
    expect(
      ungated,
      `مسارات مانج بلا بوابة: ${ungated.map(route => route.path).join("، ")} — اغلّفها بـ requireSession على مستوى الملف (const GatedPage = requireSession(Page))`,
    ).toEqual([]);
  });

  it("لا مسار خارج عائلة مانج يُحاط — سلوك السوق والتوصيل وغيرهما كما هو", () => {
    const routes = routerComponentRoutes();
    const wronglyGated = routes.filter(
      route => !isManageFamilyRoute(route.path) && route.component.startsWith("requireSession("),
    );
    expect(
      wronglyGated,
      `مسارات محاطة خطأً خارج مانج: ${wronglyGated.map(route => route.path).join("، ")}`,
    ).toEqual([]);
  });

  it("مسار /privacy موجود وعام (بلا بوابة)", () => {
    const privacy = routerComponentRoutes().find(route => route.path === "/privacy");
    expect(privacy, 'أضف <Route path="/privacy" component={Privacy} /> للموجّه').toBeTruthy();
    expect(privacy?.component).toBe("Privacy");
  });
});
