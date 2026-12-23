/** Anti-vibe chrome: visible brand and contextual route label without a repeated decorative local badge. */
/* Wave 4.3 — P-4.3-1 (D1..D5): منطقة علوية خفيفة ومفتوحة — لا شريط علوي
 * تقليديًا ولا صندوقًا منفصلًا. الشعار زر حقيقي (≥44×44) يفتح قائمة الحساب
 * العمودية. زر الوضع الليلي أُزيل من هنا نهائيًا — مدخله الوحيد:
 * الإعدادات ← المظهر (D4).
 *
 * EX-D21 (Phase B — 2026-11-14): «اسأل Micro» صارت مدخلًا حقيقيًا إلى
 * سطح /ask (بعد أن كانت إعلان «قريبًا» على الطلب) — تبقى بندًا عند الطلب
 * داخل القائمة لا زرًا دائمًا (DEC-SHELL-01 يبقى نافذًا في موضعه).
 * EX-D19: حاملو دور السائق يرون بند «بوابة السائق» الصريح داخل القائمة —
 * تبديل السياق صريح ومصرح به (لا يمنح صلاحيات إضافية).
 *
 * أمر ما قبل الإطلاق 6.3 (SYS-42/45): جرس إشعارات المالك الشخصي بجانب
 * الشعار للمستخدم المسجّل حصراً — شارة عدد غير المقروء الكلي وشارة
 * «يتطلب إجراءك» منفصلة عنها؛ يفتح مركز /notifications الموحّد.
 * «بانتظارك» الإداري طابور إداري بمقصده لا يُمس. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, CircleUserRound, MessageCircleQuestion, Settings, Truck } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { OwnerNotificationsBell } from "@/components/layout/OwnerNotificationsBell";
import { withReturnTo } from "@/app/navigationContract";

type AppHeaderProps = {
  /* §4 بند ٥: التسمية السياقية تُحذف حين تكرر عنوان الصفحة h1 — الاسم وحده */
  contextLabel: string | null;
  /* D5: حالة الحساب تحدد تسمية المدخل — null (غير معروفة بعد) تعرض «الحساب» المحايد. */
  accountComplete: boolean | null;
  /* EX-D19: إظهار بند «بوابة السائق» لحاملي دور السائق (تبديل سياق صريح). */
  hasDriverRole?: boolean;
  /* 6.3 (SYS-42/45): جرس الإشعارات الشخصي للمستخدم المسجّل حصراً —
   * الجلسة المحلية بلا إشعارات منصة (السوق والتوصيل سحابيان). */
  authenticated?: boolean;
  /* 6.5 (SYS-49/92): جملة حفظ البيانات حسب السياق — مشروع مانج محلي؛
   * والحساب والسوق والتوصيل سحابية (من navigation حصراً). */
  storageNote: string;
  /* تنقل قائمة الشعار عبر حارس التغييرات غير المحفوظة في القشرة، لا مباشرة. */
  onNavigate: (href: string) => void;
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
  hasDriverRole = false,
  authenticated = false,
  storageNote,
  onNavigate,
}: AppHeaderProps) {
  /* §4 بند ١٦: حد الترويسة يقوى بلون الفاصل عند التمرير فقط — المنطقة المفتوحة
   * تبقى بلا صندوق في وضع الراحة (D1). */
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const logoButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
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

  /* D3: الإغلاق بالنقر خارج القائمة وبزر Escape — والتركيز يعود للشعار. */
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      if (logoButtonRef.current?.contains(event.target as Node)) return;
      closeMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeMenu(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  /* D3: التنقل بلوحة المفاتيح داخل القائمة — أسهم عمودية دورية + Home/End. */
  const menuOnKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []);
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
        /* EX-D21: المدخل الشامل — سطح حقيقي يعود لأصله؛ وليس مقعدًا سادسًا
         * في الشريط ولا زرًا دائمًا (عقد 26 §7/§9). */
        { id: "assistant", label: "اسأل Micro", icon: MessageCircleQuestion, href: "/ask" },
        ...(hasDriverRole
          ? [
              /* EX-D19: مدخل صريح لبوابة السائق (سياق مستقل — عقد 26 §8).
               * الجزء 4ب (08/12/2026 — ملحق م.2): للسائق شريطه الخاص (9.0)
               * والبوابة المستقلة /driver أُزيلت — المدخل يفتح طلبات السائق v2. */
              { id: "driver-portal", label: "بوابة السائق", icon: Truck, href: "/v2/driver/requests" },
            ]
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
        {/* 6.3 (SYS-42/45): الجرس الشخصي للمسجّل — فتح المركز الموحّد من
         * أي سطح عبر حارس التنقل نفسه (الرجوع يعود لأصله — EXE-016). */}
        {authenticated ? (
          <OwnerNotificationsBell
            onOpen={() => {
              closeMenu(false);
              onNavigate(withReturnTo("/notifications", currentPathname));
            }}
          />
        ) : null}
        {/* DEC-SHELL-01 (UXR-03 — أمر W02): زر «اسأل Micro» الدائم في
         * الترويسة أُزيل — مدخله عند الطلب داخل قائمة «مايكرو» (مجموعة
         * النظام)؛ لا مساحة دائمة لإعلان مستقبلي. */}
      </div>
      {menuOpen ? (
        <div
          ref={menuRef}
          className="micro-logo-menu"
          role="menu"
          aria-label="قائمة Micro"
          data-testid="micro-logo-menu"
          onKeyDown={menuOnKeyDown}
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
    </header>
  );
}
