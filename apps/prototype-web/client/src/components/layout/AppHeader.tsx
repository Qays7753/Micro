/** Anti-vibe chrome: visible brand and contextual route label without a repeated decorative local badge. */
/* Wave 4.3 — P-4.3-1 (D1..D5): منطقة علوية خفيفة ومفتوحة — لا شريط علوي
 * تقليديًا ولا صندوقًا منفصلًا. الشعار زر حقيقي (≥44×44) يفتح قائمة الحساب
 * العمودية. زر الوضع الليلي أُزيل من هنا نهائيًا — مدخله الوحيد:
 * الإعدادات ← المظهر (D4).
 *
 * EX-D21 (Phase B — 2026-11-14): «اسأل مايكرو» صارت مدخلًا حقيقيًا إلى سطح
 * /ask. أمر «شاشة اسأل مايكرو» 31/12/2026 (ح1): مدخله زر بشعار مايكرو أعلى
 * يسار الترويسة في صفحات المالية وحدها (askEntry)، وبند القائمة أُزيل.
 * EX-D19: حاملو دور السائق يرون بند «بوابة السائق» الصريح داخل القائمة —
 * تبديل السياق صريح ومصرح به (لا يمنح صلاحيات إضافية).
 * M-11 (أمر 26/12/2026): البوابة بالحالة الصادقة (المُزال بلا مدخل)،
 * و«إعلاناتي» للمورد، وزر تبديل الواجهة (G-04) لمن له أكثر من واجهة.
 *
 * أمر ما قبل الإطلاق 6.3 (SYS-42/45): جرس إشعارات المالك الشخصي بجانب
 * الشعار للمستخدم المسجّل حصراً — شارة عدد غير المقروء الكلي وشارة
 * «يتطلب إجراءك» منفصلة عنها؛ يفتح مركز /notifications الموحّد.
 * «بانتظارك» الإداري طابور إداري بمقصده لا يُمس. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, CircleUserRound, Settings, Store, Truck } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { OwnerNotificationsBell } from "@/components/layout/OwnerNotificationsBell";
import { Button } from "@/components/primitives";
import { withReturnTo } from "@/app/navigationContract";
import { type ActiveSurface } from "@/application/session";

type AppHeaderProps = {
  /* §4 بند ٥: التسمية السياقية تُحذف حين تكرر عنوان الصفحة h1 — الاسم وحده */
  contextLabel: string | null;
  /* D5: حالة الحساب تحدد تسمية المدخل — null (غير معروفة بعد) تعرض «الحساب» المحايد. */
  accountComplete: boolean | null;
  /* EX-D19: إظهار بند «بوابة السائق» لحاملي دور السائق (تبديل سياق صريح). */
  /* M-11 (أمر 26/12/2026): البوابة بالحالة الصادقة — null = لا مدخل (لا
   * سجل سائق أو دوره مُزال)؛ الوجهة محسوبة في القشرة من حالة السائق. */
  driverPortalHref?: string | null;
  /* M-11: مدخل «إعلاناتي» في قائمة الشعار للمورد (قسم داخل السوق —
   * ليس واجهة منفصلة في المواصفة). */
  vendorPortal?: boolean;
  /* M-11: زر تبديل الواجهة (G-04) — null = بلا زر (واجهة واحدة فقط). */
  surfaceSwitch?: {
    current: ActiveSurface;
    projectName: string | null;
    onSwitch: (target: ActiveSurface) => void;
  } | null;
  /* 6.3 (SYS-42/45): جرس الإشعارات الشخصي للمستخدم المسجّل حصراً (جلسة
   * الخادم) — إشعارات السوق والتوصيل تُقرأ من الخادم لا من الجهاز
   * (تصحيح M-24 أمر phase4-final: كان يصف الجلسة بأنها محلية). */
  authenticated?: boolean;
  /* 6.5 (SYS-49/92 — تصحيح M-24 أمر phase4-final): جملة حفظ البيانات
   * حسب السياق — بيانات مشروع مانج المالية في الحساب على خادم Micro
   * (ومحفوظات الحاسبة وحدها على الجهاز)، والحساب والسوق والتوصيل سحابية
   * (من navigation حصراً). كان التعليق يقول «مانج محلي» والمخطط صار
   * خادمياً مربوطاً بالحساب. */
  storageNote: string;
  /* تنقل قائمة الشعار عبر حارس التغييرات غير المحفوظة في القشرة، لا مباشرة. */
  onNavigate: (href: string) => void;
  /* أمر «شاشة اسأل مايكرو» 31/12/2026 (DOC-079/WS-277 — ح1): زر «اسأل مايكرو»
   * بشعار مايكرو أعلى يسار الترويسة، في صفحات المالية وحدها؛ null = لا زر
   * (السوق والتوصيل والإدارة وغيرها). الوجهة يحسبها مركز التنقل في القشرة
   * (بعائد الرجوع إلى الصفحة التي جاء منها). */
  askEntry?: { onOpen: () => void } | null;
};

/* D3: مجموعات قائمة الشعار — قصيرة ومرتبة: الحساب والمشروع ثم النظام.
 * كل بند يفتح السطح الرسمي القائم نفسه ويحفظ مصدر رجوعه (EXE-016). */
type LogoMenuItem = {
  id: string;
  label: string;
  icon: typeof Settings;
  href: string;
};
type LogoMenuGroup = { id: string; label: string; items: readonly LogoMenuItem[] };

export function AppHeader({
  contextLabel,
  accountComplete,
  driverPortalHref = null,
  vendorPortal = false,
  surfaceSwitch = null,
  authenticated = false,
  storageNote,
  onNavigate,
  askEntry = null,
}: AppHeaderProps) {
  /* §4 بند ١٦: حد الترويسة يقوى بلون الفاصل عند التمرير فقط — المنطقة المفتوحة
   * تبقى بلا صندوق في وضع الراحة (D1). */
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const logoButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /* M-11 (أمر 26/12/2026): ورقة التبديل (G-04) — تُغلق بالنقر خارجها
   * وبـ Escape كما قائمة الشعار نفسها. */
  const [switchOpen, setSwitchOpen] = useState(false);
  const switchButtonRef = useRef<HTMLButtonElement>(null);
  const switchRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => setIsScrolled(window.scrollY > 4);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setMenuOpen(false);
    if (restoreFocus) logoButtonRef.current?.focus();
  }, []);

  /* D3: الإغلاق بالنقر خارج القائمة وبزر Escape — والتركيز يعود للشعار.
   * M-11: ورقة التبديل بالنقر خارجها وبـ Escape كما القائمة نفسها. */
  useEffect(() => {
    if (!menuOpen && !switchOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      if (logoButtonRef.current?.contains(event.target as Node)) return;
      if (switchRef.current?.contains(event.target as Node)) return;
      if (switchButtonRef.current?.contains(event.target as Node)) return;
      closeMenu(false);
      setSwitchOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (switchOpen) {
          setSwitchOpen(false);
          switchButtonRef.current?.focus();
        } else {
          closeMenu(true);
        }
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, switchOpen, closeMenu]);

  /* D3: التنقل بلوحة المفاتيح داخل القائمة — أسهم عمودية دورية + Home/End.
   * M-11: المعالجة نفسها تخدم ورقة التبديل (تحتوى للمرة الثانية). */
  const menuOnKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, container: HTMLElement | null) => {
    const items = Array.from(container?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []);
    if (items.length === 0) return;
    const currentIndex = items.findIndex(item => item === document.activeElement);
    let nextIndex = currentIndex;
    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1 + items.length) % items.length;
    else if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    items[nextIndex]?.focus();
  };

  /* D5: تسمية مدخل الحساب حسب الحالة — «الحساب» للمكتمل وغير المعروف بعد،
   * «أكمل إعداد الحساب» للفارغ؛ الوجهة السطح الرسمي نفسه دائمًا. */
  const accountLabel = accountComplete === false ? "أكمل إعداد الحساب" : "الحساب";
  /* M-11 (أمر 26/12/2026): زر التبديل يعرض الواجهة الحالية (G-04 —
   * «{اسم_المشروع}» أو «سائق») وورقته «بدّل إلى» صفّان: اسم المشروع
   * و«كسائق» والمختار عليه علامة. الاسم المحلي المجهول يظهر «مشروعي». */
  const switchProjectLabel = surfaceSwitch?.projectName?.trim() || "مشروعي";
  const menuGroups: readonly LogoMenuGroup[] = [
    {
      id: "account-project",
      label: "الحساب والمشروع",
      items: [
        { id: "account", label: accountLabel, icon: CircleUserRound, href: "/profile" },
        /* M6.1 (المرحلة ٦): مدخل «بيانات المشروع» إلى صفحة الأساس المحذوفة
         * أزيل — بيانات المشروع تجد مكانها في الإعدادات ومانج-في₂. */
      ],
    },
    {
      id: "system",
      label: "النظام",
      items: [
        { id: "settings", label: "الإعدادات", icon: Settings, href: "/settings" },
        /* أمر «شاشة اسأل مايكرو» 31/12/2026 (ح1): بند «اسأل Micro» أُزيل من
         * القائمة لأن له زرًا الآن أعلى صفحات المالية (askEntry أدناه). */
        /* M-11 (أمر 26/12/2026): بوابة السائق بالحالة الصادقة — null (لا
         * سجل أو دوره مُزال) لا مدخل أصلاً؛ كان يظهر لكل سجل سائق. */
        ...(driverPortalHref !== null
          ? [
              /* EX-D19: مدخل صريح لبوابة السائق (سياق مستقل — عقد 26 §8).
               * M-11: المعتمد (والموقوف يكمل ما معه — M-38) يفتح الطلبات
               * والمسودة/قيد المراجعة/المرفوض يفتح صفحة الحالة — الوجهة
               * محسوبة في القشرة ومُمرّرة هنا. */
              {
                id: "driver-portal",
                label: "بوابة السائق",
                icon: Truck,
                href: driverPortalHref,
              },
            ]
          : []),
        /* M-11 (أمر 26/12/2026): «إعلاناتي» للمورد في قائمة الشعار —
         * المورد قسم داخل السوق لا واجهة منفصلة (نص البند حرفياً). */
        ...(vendorPortal
          ? [{ id: "vendor-ads", label: "إعلاناتي", icon: Store, href: "/market/vendor" }]
          : []),
      ],
    },
  ];
  const currentPathname = window.location.pathname;
  const menuNavigate = (href: string) => {
    closeMenu(true);
    /* القائمة تفتح الأسطح من أي مكان — الرجوع يعود إلى حيث كان المالك (EXE-016). */
    onNavigate(withReturnTo(href, currentPathname));
  };

  return (
    <header className="micro-app-header" data-scrolled={isScrolled} data-menu-open={menuOpen}>
      <div className="micro-header-inner">
        {/* D2: الشعار زر حقيقي — منطقة لمس ≥44×44 وaria-label واضح وقائمة مرتبطة. */}
        <div className="micro-brand-lockup">
          <button
            ref={logoButtonRef}
            className="micro-logo-button"
            type="button"
            aria-label="قائمة Micro"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid="micro-logo-menu-button"
            onClick={() => {
              if (menuOpen) closeMenu(true);
              else setMenuOpen(true);
            }}
            onKeyDown={event => {
              if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
                if (!menuOpen) return;
                event.preventDefault();
                menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']")[0]?.focus();
              }
            }}
          >
            <BrandMark size={32} className="micro-brand-mark" />
            <span className="micro-wordmark" lang="ar">
              مايكرو
            </span>
            <ChevronDown aria-hidden="true" className="micro-logo-menu-chevron" data-open={menuOpen} />
          </button>
          {contextLabel ? <span className="micro-header-context">{contextLabel}</span> : null}
        </div>
        {/* M-11 (أمر 26/12/2026): زر تبديل الواجهة (G-04) — لمن له أكثر
         * من واجهة فقط؛ يعرض الواجهة الحالية وورقته «بدّل إلى» صفّان
         * (اسم المشروع و«كسائق») والمختار عليه ✓، وبعد التبديل تفتح
         * الواجهة على رئيستها ويتذكرها التطبيق (يُحفظ في القشرة). */}
        {surfaceSwitch !== null ? (
          <div className="micro-header-actions">
            <Button
              action="quiet"
              data-testid="surface-switch"
              aria-haspopup="menu"
              aria-expanded={switchOpen}
              aria-label="تبديل الواجهة"
              ref={switchButtonRef}
              onClick={() => setSwitchOpen(open => !open)}
            >
              {surfaceSwitch.current === "driver" ? "كسائق" : switchProjectLabel}
            </Button>
          </div>
        ) : null}
        {/* 6.3 (SYS-42/45): الجرس الشخصي للمستجّل — فتح المركز الموحّد من
         * أي سطح عبر حارس التنقل نفسه (الرجوع يعود لأصله — EXE-016). */}
        {authenticated ? (
          <OwnerNotificationsBell
            onOpen={() => {
              closeMenu(false);
              onNavigate(withReturnTo("/notifications", currentPathname));
            }}
          />
        ) : null}
        {/* أمر «شاشة اسأل مايكرو» 31/12/2026 (ح1): الزر بشعار مايكرو في آخر
         * سطر الترويسة — على اليسار في الاتجاه من اليمين إلى اليسار — وفي
         * صفحات المالية وحدها. اسمه للقارئ الصوتي «اسأل مايكرو». */}
        {askEntry !== null ? (
          <button
            type="button"
            className="micro-ask-entry"
            aria-label="اسأل مايكرو"
            data-testid="ask-entry"
            onClick={askEntry.onOpen}
          >
            <BrandMark size={28} compact />
          </button>
        ) : null}
      </div>
      {menuOpen ? (
        <div
          ref={menuRef}
          className="micro-logo-menu"
          role="menu"
          aria-label="قائمة Micro"
          data-testid="micro-logo-menu"
          onKeyDown={event => menuOnKeyDown(event, menuRef.current)}
        >
          {menuGroups.map(group => (
            <div className="micro-logo-menu-group" key={group.id} role="presentation">
              <p className="micro-logo-menu-group-label">{group.label}</p>
              {group.items.map(item => {
                const ItemIcon = item.icon;
                return (
                  <button
                    key={item.id}
                    className="micro-logo-menu-item"
                    type="button"
                    role="menuitem"
                    data-account-state={item.id === "account" ? accountComplete : undefined}
                    onClick={() => menuNavigate(item.href)}
                  >
                    <ItemIcon aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <p className="micro-logo-menu-note">{storageNote}</p>
        </div>
      ) : null}
      {surfaceSwitch !== null && switchOpen ? (
        <div
          ref={switchRef}
          className="micro-logo-menu"
          role="menu"
          aria-label="بدّل الواجهة"
          data-testid="surface-switch-sheet"
          onKeyDown={event => menuOnKeyDown(event, switchRef.current)}
        >
          <div className="micro-logo-menu-group" role="presentation">
            <p className="micro-logo-menu-group-label">بدّل إلى</p>
            {(
              [
                ["owner", switchProjectLabel],
                ["driver", "كسائق"],
              ] as const
            ).map(([target, label]) => (
              <button
                key={target}
                className="micro-logo-menu-item"
                type="button"
                role="menuitem"
                aria-checked={surfaceSwitch.current === target}
                data-testid={`surface-switch-${target}`}
                onClick={() => {
                  setSwitchOpen(false);
                  switchButtonRef.current?.focus();
                  surfaceSwitch.onSwitch(target);
                }}
              >
                <span>{label}</span>
                {surfaceSwitch.current === target ? (
                  <span aria-hidden="true" data-testid={`surface-switch-${target}-check`}>
                    ✓
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}
