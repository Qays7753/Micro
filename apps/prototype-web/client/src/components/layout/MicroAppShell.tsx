/*
 * Micro design reminder: the shell keeps phone-first context persistent and sends
 * future financial actions to the application layer, never to UI state.
 */
/* مبدأ Micro: يبقى السياق وحارس الرجوع مركزيين، ويظهر الكروم العام في الأسطح لا النماذج العميقة.
 * NAV-001 (2026-09-16): ورقة «سجّل» العامة انتقلت إلى «مشروعي الآن» — أزرار
 * التسجيل السريع وورقة البيع/المصروف يملكها سطح الرئيسية، فلا زر مركزي ولا
 * نموذج تنقل مزدوج في القشرة. */
import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import {
  driverNavigation,
  getNavigationLabel,
  primaryNavigation,
  shellDocumentTitleFor,
  showsAskEntry,
  storageTruthNoteFor,
} from "@/app/navigation";
import { withReturnTo } from "@/app/navigationContract";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { useNetworkSession } from "@/app/useNetworkSession";
import { AnnouncementBar } from "@/components/controlCenter/AnnouncementBar";
import { resolveActiveSurface, saveActiveSurface, type ActiveSurface } from "@/application/session";
import { driverSurfaceHome } from "@/application/delivery";
import { getMicroRouteKind, pathnameOnly, showsGlobalChrome } from "@/app/routeClassifier";
import { UnsavedChangesProvider, useUnsavedChangesNavigation } from "@/components/forms/UnsavedChangesGuard";
import { AppHeader } from "@/components/layout/AppHeader";
import { BottomNav } from "@/components/layout/BottomNav";
import { marketTabTarget } from "@/application/market";
import { PwaInstallControl } from "@/pwa/PwaInstallControl";
import { PwaRuntimeNotice } from "@/pwa/PwaRuntimeNotice";
import { Button } from "@/components/primitives";
import { isNetworkFailure, undoReviewAnswer, undoSaleSave } from "@/application/manage/api";
import { manageErrorText } from "@/application/manage/presentation";
import { t } from "@/application/manage/strings";
import {
  beginSaveNoticeUndo,
  clearSaveNotice,
  readSaveNotice,
  resolveSaveNoticeUndo,
  subscribeSaveNotice,
  type SaveNoticeState,
} from "@/application/manage";

/* §4 بند ٥: مسارات عنوانها h1 هو نفسه تسمية التنقل — الترويسة تعرض الاسم وحده.
 * الموجة 1 (سوق Micro): شاشات التصفح M-01 إلى M-04 وM-16 تحمل مربعها h1
 * داخل الصفحة فتُخفى تسمية الترويسة عنها (بادئة القسم الديناميكي معها). */
const CONTEXT_REPEATS_H1_PREFIXES = ["/market/category/", "/market/search"];
const CONTEXT_REPEATS_H1 = new Set([
  "/finance",
  /* M5.4: صفحة المالية القديمة تقاعدت من المقعد — صفحة مانج P-30 تحمل
   * h1ها الخفي (التبويب هو العنوان الظاهر). */
  "/manage/finance",
  "/schedule",
  "/settings",
  "/inventory",
  "/suppliers",
  "/cash",
  "/market",
  "/market/categories",
  "/market/search",
  "/market/search/panel",
  "/market/vendor",
  /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): /market/review صار
   * إحالة لحظية إلى /admin/market فسقط من هنا بنمط v1 نفسه (لا ترويسة). */
  /* الجزء 4ب (08/12/2026 — ملحق م.2): مدخلات عدم تكرار v1 الثلاثة
   * (/delivery و/delivery/drivers و/delivery/review) سقطت مع صفحاتها —
   * مساراتها صارت إحالات لحظية إلى v2 فلا تُعرض ترويسة لها أبدًا. */
]);

export function MicroAppShell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  return (
    <UnsavedChangesProvider navigate={navigate}>
      <ShellContent location={location}>{children}</ShellContent>
    </UnsavedChangesProvider>
  );
}

/* R10-B4/OD-12 (قرار المالك مقبول ٢٠٢٦-١٠-١٣): ردّ المرجع الوحدوي لاستقبال
 * التركيز عند كل انتقال مسار — نمط RC-3 نفسه: يشتعل عند تركيب عنصر main
 * الجديد ذاته (بمفتاح المسار) فيغطي الدخول المباشر وكل انتقال أمامي/رجوعي،
 * وكونه دالة وحدوية خارج المكوّن يجعل هويته ثابتة بنيويًا فلا يعاد اشتعاله
 * عند إعادة رسم القشرة العادية أبدًا (لا سرقة تركيز). الهدف قابل للتوجيه
 * البرمجي بلا دخول ترتيب الجدولة، وبلا أي قاعدة CSS تلمسه فالتركيز عليه
 * محايد بصريًا، وpreventScroll يبقي سلوك التمرير كما هو بالضبط. */
function receiveRouteFocus(element: HTMLElement | null): void {
  element?.focus({ preventScroll: true });
}

/* تصحيح المالك (أمر «تم الحفظ» مع «تراجع»): مسارات النماذج التي لا تظهر
 * فيها رسالة الحفظ (/manage/op/* و/manage/balances/add-prior) — قد تغطي زر
 * الحفظ، وإعادة تركيب main بعد «تراجع» تمسح ما كُتب فيها. */
const SAVE_NOTICE_HIDDEN_ON_FORM = /^\/manage\/op(?:\/|$)|^\/manage\/balances\/add-prior(?:\/|$|\?|$)/;

/* أمر «تم الحفظ» مع «تراجع» 30/12/2026 (ت2): رسالة واحدة لكل النماذج —
 * مكوّن واحد في القشرة يقرأ مخزن الذاكرة (client/src/application/manage/
 * saveNotice.ts) ويعرضها في الصفحة التي يرجع إليها المستخدم. لا تغطي
 * الشريط السفلي (تعلو فوق ارتفاعه حيث يظهر) ولا زر الحفظ (النموذج قد
 * أُغلق بالانتقال)، وrole="status" تعلنها لقارئ الشاشة، وزر «تراجع» زر
 * حقيقي يعمل بلوحة المفاتيح. ضغطة واحدة بمعرّف ثابت: يتعطل أثناء التنفيذ
 * ولا تختفي الرسالة قبل الجواب؛ النجاح يعرض «تم التراجع» ويعيد الصفحة
 * الظاهرة قراءة أرقامها (إعادة تركيب main لا إعادة تحميل)، والفشل يعرض
 * رسالة السيرفر أو الانقطاع ويبقي المحاولة بالمعرّف نفسه. */
function SaveNoticeBar({
  hasNav,
  hiddenOnForm,
  onUndone,
  onNext,
}: {
  hasNav: boolean;
  hiddenOnForm: boolean;
  onUndone: () => void;
  onNext: (to: string) => void;
}) {
  const notice = useSyncExternalStore(subscribeSaveNotice, readSaveNotice, readSaveNotice);
  /* تصحيح المالك (أمر «تم الحفظ»): لا تظهر على مسارات النماذج — قد تغطي زر
   * الحفظ، وإعادة تركيب main بعد «تراجع» تمسح ما كُتب. المؤقت يستمر في
   * المخزن، فإن رجع المستخدم قبل انتهاء المهلة تظهر في الصفحة التي رجع
   * إليها. */
  if (notice === null || hiddenOnForm) return null;
  const current: SaveNoticeState = notice;

  /* بطاقة بعمليات عدة تقول ما أعاده «تراجع» («تم التراجع عن البيع والتحصيل»)؛ وغيرها النص العام. */
  const text =
    current.phase === "undone"
      ? (current.undo?.undoneText ?? t("a.undone"))
      : current.phase === "failed"
        ? (current.error ?? "")
        : current.text === "delivered"
          ? t("a.deliver")
          : current.text === "payment"
            ? t("r.payment_recorded")
            : t("a.saved");

  async function onUndo(): Promise<void> {
    await runSaveNoticeUndo(current, onUndone);
  }

  /* الخطوة التالية تُلتقط في متغير كي يضيّقها TypeScript داخل معالج الضغطة. */
  const next = current.phase === "idle" ? current.next : null;
  return (
    <section
      className="micro-save-notice"
      data-testid="save-notice"
      role="status"
      data-has-nav={hasNav ? "true" : "false"}
    >
      <span className="micro-save-notice__text">{text}</span>
      {next !== null ? (
        /* أمر أساس القالب (البند 8): الخطوة التالية الواحدة بعد الحفظ. */
        <Button action="quiet" data-testid="save-notice-next" onClick={() => onNext(next.to)}>
          {next.label}
        </Button>
      ) : null}
      {current.undo !== null && current.phase !== "undone" ? (
        <Button
          action="quiet"
          data-testid="save-notice-undo"
          disabled={current.phase === "undoing"}
          onClick={() => void onUndo()}
        >
          {t("a.undo")}
        </Button>
      ) : null}
      {current.detail !== null && current.phase === "idle" ? (
        <span className="micro-save-notice__detail">{current.detail}</span>
      ) : null}
    </section>
  );
}

/** تنفيذ «تراجع» مرة واحدة بالمعرّف الثابت: العمليات المفردة (ت1) عبر
 *  review-answer-undo، والبيع الكامل (ت3) عبر sale-save-undo. النجاح يعيد
 *  الصفحة الظاهرة قراءة أرقامها؛ والفشل يبقي الرسالة والمحاولة ممكنة. */
async function runSaveNoticeUndo(notice: SaveNoticeState, onUndone: () => void): Promise<void> {
  const { requestId } = notice;
  if (!beginSaveNoticeUndo(requestId)) return;
  try {
    if (notice.undo?.type === "operations") {
      await undoReviewAnswer({ requestId, operationIds: notice.undo.operationIds });
    } else if (notice.undo !== null) {
      await undoSaleSave({
        requestId,
        saleId: notice.undo.saleId,
        requestIds: notice.undo.requestIds,
        ...(notice.undo.operationIds === undefined ? {} : { operationIds: notice.undo.operationIds }),
      });
    }
    resolveSaveNoticeUndo(requestId, { ok: true });
    onUndone();
  } catch (error) {
    resolveSaveNoticeUndo(requestId, {
      ok: false,
      error: isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error),
    });
  }
}

function ShellContent({ location, children }: { location: string; children: ReactNode }) {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  /* ت2 (أمر «تم الحفظ» مع «تراجع»): عدّد إعادة التركيب — بعد «تراجع» ناجح
   * يعاد تركيب main فتقرأ الصفحة الظاهرة أرقامها من جديد بلا إعادة تحميل
   * (لا صفحة تُلمس ولا قراءة تُستحدث هنا: التركيب نفسه يقرأ عند ولادته).
   * تصحيح المالك: في مسارات النماذج لا إعادة تركيب (تمسح ما كُتب)، ولا
   * تظهر الرسالة أصلاً هناك؛ والمرجع يُقرأ حين يكتمل «تراجع» لا حين يبدأ. */
  const [remountToken, setRemountToken] = useState(0);
  const noticeHiddenOnForm = SAVE_NOTICE_HIDDEN_ON_FORM.test(pathnameOnly(location));
  const noticeHiddenOnFormRef = useRef(noticeHiddenOnForm);
  noticeHiddenOnFormRef.current = noticeHiddenOnForm;
  const requestNavigation = useUnsavedChangesNavigation();
  /* EX-D19/EX-D21 (Phase B): جلسة قشرية واحدة تخدم القشرة — بند بوابة
   * السائق لحاملي الدور، ومدخل Ask Micro داخل ترويسة السائق المستقلة. */
  const { session, loading: sessionLoading, failed } = useNetworkSession();
  const pathname = pathnameOnly(location);
  /* NAV-001/R1-15 (أمر المالك 2026-11-14 — Workstream A): مقاعد المالية
   * والطلبات وجهات المالك وحده — تُخفى عن الضيف غير الموثق الذي لا مشروع
   * محليًا على هذا الجهاز. القرار فتحًا لا غلقًا: الحالة المجهولة (إقلاع/
   * تحميل) تعرض المقاعد الخمسة كاملة فلا يُحجب شيء عن المالك المحلي ولا
   * يومض الإخفاء — المالك بعد التأسيس مباشرة يقرأ المشروع من المصدر نفسه
   * الذي تقرأه بوابة الإقلاع فتعود مقاعده فورًا. المستخدم الموثق يبقى له
   * كل المداخل (أمر المالك: لا تُزال المداخل المشتركة عن الموثقين)؛
   * والإنكار الخادمي للمال بنيوي أصلًا: لا مسار مالي شبكي واحد موجود
   * (foundation.isolation) — الإخفاء هنا تنقّل لا تخويل. */
  const { ownerProfile, profiles, dataVersion } = usePrototypeServices();
  const [hasLocalProject, setHasLocalProject] = useState<boolean | null>(null);
  /* M-11 (أمر 26/12/2026): اسم المشروع المحلي لزر التبديل (G-04) —
   * القراءة نفسها التي تقرأ وجود المشروع؛ المجهول يعرض «مشروعي». */
  const [localProjectName, setLocalProjectName] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    profiles
      .load()
      .then(result => {
        if (!active || !result.ok) return;
        setHasLocalProject(result.value !== null);
        setLocalProjectName(result.value !== null ? result.value.activityName : null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [profiles, dataVersion]);
  /* المرحلة 1 (M-01 — أمر 25/12/2026): الفحص الفاشل ليس «ضيفاً» — أثناء
   * فشل التحقق لا تُخفى مقاعد المالية والطلبات عن مستخدم قد يكون داخلاً. */
  const isGuest = hasLocalProject === false && !sessionLoading && !failed && session.authenticated === false;
  /* M-11 (أمر 26/12/2026): الواجهة النشطة بالمكان الواحد (المسار ثم
   * المحفوظ المتحقق ضد الجلسة ثم الدور الوحيد وإلا المالك) — الشريط
   * يُختار بها: واجهة السائق = شريط السائق الأربع تبويبات (المالية
   * والطلبات ومشروعي والسوق مخفية — مقاعدها ليست له)، والمالك = الخمسة
   * (مع إخفاء ضيف كما كان). التنقّل فقط — الصلاحيات على الخادم كما هي. */
  const surface = resolveActiveSurface({ pathname, session, hasLocalProject });
  /* M-10 (أمر 26/12/2026): الشريط للسائق المعتمد فقط (والموقوف يكمل ما
   * معه — M-38 فالشريط طريقه إلى «عملي»)، وقيد المراجعة/المرفوض دخوله
   * صفحة حالته بلا شريط سائق؛ فتبقى مقاعد المالك أو مخفاة للضيف. */
  const driverBarVisible =
    surface === "driver" &&
    session.driver != null &&
    (session.driver.status === "approved" || session.driver.status === "suspended_new");
  const navItems = driverBarVisible
    ? driverNavigation
    : isGuest
      ? primaryNavigation.filter(item => item.href !== "/manage/finance" && item.href !== "/orders")
      : primaryNavigation;
  const routeKind = getMicroRouteKind(location);
  const isSetup = routeKind === "setup";
  const showGlobalChrome = showsGlobalChrome(location);
  /* M-11/M-10: التبديل الصريح (G-04) — يحفظ آخر اختيار (يتذكرها التطبيق)
   * ويفتح الواجهة على رئيستها (السائق: الطلبات إن وُجد جديد وإلا عملي —
   * M-10 يوحّد القاعدة في driverSurfaceHome). يظهر لمن له أكثر من واجهة
   * فقط (سجل سائق حي). */
  const switchSurface = useCallback(
    (target: ActiveSurface) => {
      saveActiveSurface(target);
      if (target === "owner") {
        requestNavigation("/");
        return;
      }
      void driverSurfaceHome(session.driver?.status ?? "").then(href => requestNavigation(href));
    },
    [requestNavigation, session.driver],
  );
  /* M-11: بوابة السائق بالحالة الصادقة — معتمد (وموقوف يكمل ما معه — M-38)
   * يفتح الطلبات، والمسودة/قيد المراجعة/المرفوض صفحة الحالة، والمُزال
   * لا يظهر له المدخل أصلاً (كان يظهر لأي سجل سائق). */
  const driverPortalHref =
    session.driver != null && session.driver.status !== "removed"
      ? session.driver.status === "approved" || session.driver.status === "suspended_new"
        ? "/v2/driver/requests"
        : "/v2/driver/status"
      : null;
  /* F-015 (UXR-02 — أمر UXR-W01): حاوية التمرير الفعلية هي المستند
   * (document.scrollingElement === documentElement) — تعويض التمرير
   * (scroll-padding) لا يصرف إلا على حاوية التمرير، فالإعلان عليه داخل
   * .micro-main كان بلا أثر والتركيز البرمجي/scrollIntoView يهبط خلف
   * الشريط السفلي الثابت. القيم تُعلن على html الآن (index.css) ويتخصص
   * سطر الأسطح حسب نوع المسار الذي تزامنه القشرة هنا على وسم المستند —
   * نفس سابقة ThemeContext في كتابة documentElement (بلا قواعد CSS تلمس
   * التركيز وبلا قيم جمالية جديدة ولا padding أعمى). */
  useEffect(() => {
    document.documentElement.dataset.microRouteKind = routeKind;
    return () => {
      delete document.documentElement.dataset.microRouteKind;
    };
  }, [routeKind]);
  /* Wave 4.3 — P-4.3-1 (D5): حالة اكتمال الحساب لقائمة الشعار — قراءة رسمية
   * واحدة من خدمة هوية المالك (لا Store جديد ولا كتابة). المجهول المؤقت
   * يعرض المدخل المحايد «الحساب» حتى تصل القراءة. */
  const [accountComplete, setAccountComplete] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    ownerProfile
      .read()
      .then(result => {
        if (!active || !result.ok) return;
        const owner = result.value;
        setAccountComplete(Boolean(owner?.displayName?.trim() || owner?.email?.trim()));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ownerProfile, dataVersion]);
  /* §4 بند ١٨: الكروم العام يختفي ولوحة المفاتيح مفتوحة — المحتوى لا يختفي تحتها */
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setIsKeyboardOpen(viewport.height < window.innerHeight - 120);
    update();
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);
  /* R10-B4/OD-12 (قرار المالك مقبول ٢٠٢٦-١٠-١٣): نظام انتقال المسار الواحد
   * المركزي — التركيز يستقبل عبر ردّ المرجع الوحدوي أدناه على عنصر main
   * الذي يعيد الموجّه تركيبه بمفتاح المسار، والعنوان يُضبط من التسمية
   * الكنونية للمسار ذاته (أسلم اشتقاق وأدقّه: عنوان المسار = تسميته
   * الكنونية — لا سجلّ عناوين ثانٍ ولا معالجات مبعثرة في الصفحات؛ صيغة
   * «التسمية — العلامة» قيست في الموجة ورُفضت: كلفتها gzip فوق السقف
   * المحمي ١٥٥٬٣٠٠). العنوان يشتق من المسار المجرد وحده — الاستعلام لا يمسه. */
  useEffect(() => {
    document.title = shellDocumentTitleFor(pathname);
  }, [pathname]);
  /* ت2 (أمر «تم الحفظ» مع «تراجع»): الرسالة تُمسح عند الخروج من الحساب —
   * حالة الذاكرة وحدها ولا تُحفظ في الهاتف ولا تظهر بعد إعادة التحميل. */
  const signedOut = session.authenticated === false;
  useEffect(() => {
    if (signedOut) clearSaveNotice();
  }, [signedOut]);
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): فرع بوابة السائق v1
   * المستقلة (/driver بترويستها micro-driver-shell-header) سقط كاملاً مع
   * مساره المحذوف — /driver صار إحالة لحظية إلى /v2/driver/requests.
   * M-11 (أمر 26/12/2026): شريط السائق (9.0 — أربعة تبويبات) صار يُختار
   * هنا في القشرة نفسها حسب الواجهة النشطة، والترويسة المشتركة (AppHeader)
   * هي الـ«كروم» الموحد لكل الأسطح الحية. */
  return (
    <div className="micro-app" data-route-kind={routeKind} data-keyboard-open={isKeyboardOpen} dir="rtl">
      <AppHeader
        contextLabel={
          isSetup
            ? "تأسيس محلي"
            : CONTEXT_REPEATS_H1.has(pathname) ||
                CONTEXT_REPEATS_H1_PREFIXES.some(prefix => pathname.startsWith(prefix))
              ? null
              : getNavigationLabel(location)
        }
        accountComplete={accountComplete}
        /* M-11 (أمر 26/12/2026): بوابة السائق بالحالة الصادقة بدل وجود أي
         * سجل سائق — والوجهة محسوبة في القشرة من حالة السائق. */
        driverPortalHref={driverPortalHref}
        /* M-11: مدخل «إعلاناتي» في قائمة الشعار للمورد (قسم داخل السوق —
         * ليس واجهة منفصلة). */
        vendorPortal={session.vendor != null}
        /* M-11: زر التبديل (G-04) — لمن له أكثر من واجهة فقط (سجل سائق
         * حي): يعرض اسم المشروع و«كسائق» ويحفظ آخر اختيار. */
        surfaceSwitch={
          session.driver != null && session.driver.status !== "removed"
            ? {
                current: surface,
                projectName: localProjectName,
                onSwitch: switchSurface,
              }
            : null
        }
        /* 6.3 (SYS-42/45): الجرس الشخصي للمستخدم المسجّل حصراً. */
        authenticated={session.authenticated === true}
        /* 6.5 (SYS-49/92): جملة حفظ البيانات حسب السياق. */
        storageNote={storageTruthNoteFor(pathname)}
        onNavigate={requestNavigation}
        /* أمر «شاشة اسأل مايكرو» 31/12/2026 (ح1): الزر في صفحات المالية
         * وحدها، ويفتح /ask راجعًا إلى الصفحة التي جاء منها عبر حارس
         * التنقل نفسه. */
        /* مركز التحكم (أمر 2/1/2027 — البند 3ج): «اسأل مايكرو» متوقف عن
         * الخادم فلا زر له (والخادم يرفض مساراته كذلك). */
        askEntry={
          showsAskEntry(pathname) && session.switches?.ask?.enabled !== false
            ? {
                onOpen: () => requestNavigation(withReturnTo("/ask", pathname)),
              }
            : null
        }
      />
      {/* مركز التحكم (أمر 2/1/2027 — البند 4): رسالة المستخدمين مرة واحدة
          أعلى التطبيق؛ نصها ونشاطها من الخادم وإغلاقها على هذا الجهاز. */}
      <AnnouncementBar />
      <main
        className="micro-main"
        data-route-kind={routeKind}
        key={`${location}|${remountToken}`}
        ref={receiveRouteFocus}
        tabIndex={-1}
      >
        <PwaInstallControl />
        <PwaRuntimeNotice />
        {children}
      </main>
      {/* ت2 (أمر «تم الحفظ» مع «تراجع»): رسالة الحفظ وزر «تراجع» — خارج main
          فلا يعاد تركيبها مع الصفحة، وتعلو فوق الشريط السفلي حيث يظهر. */}
      <SaveNoticeBar
        hasNav={showGlobalChrome}
        hiddenOnForm={noticeHiddenOnForm}
        onUndone={() => {
          if (noticeHiddenOnFormRef.current) return;
          setRemountToken(token => token + 1);
        }}
        onNext={requestNavigation}
      />
      {showGlobalChrome ? (
        /* سوق-48 (أمر باقي السوق): سطر السوق وحده — المنطق في
         * application/market/marketTabReturn.ts. */
        <BottomNav
          activePath={location}
          items={navItems}
          onNavigate={href => requestNavigation(href === "/market" ? marketTabTarget(location) : href)}
        />
      ) : null}
    </div>
  );
}
