/**
 * لوحة الإدارة — الخطوة 4 (أ.3 بقرار D-010): حاوية «قائمة + تفاصيل» —
 * أول استخدام حقيقي لها هو «بانتظارك» (أ.4).
 *
 *  - 1024 فأكثر: القائمة على يمين المحتوى بعرض 360، والتفاصيل إلى
 *    يسارها. الضغط على عنصر يعرض شاشة قراره في جانب التفاصيل بلا
 *    مغادرة القائمة، وبعد القرار تتحدث القائمة (شاشة القرار تُخبر
 *    الحاوية عبر onDecided الذي تمرره الحاوية لها).
 *  - أقل من 1024 والهاتف: عمود واحد — القائمة أولاً، والضغط يفتح شاشة
 *    القرار بالعرض الكامل، و«رجوع» (تقدمه الحاوية) يعيد إلى القائمة.
 *    وبعد أي قرار يعود إلى القائمة محدثة (أ.4).
 *
 * وضع التضمين (أ.3): كل شاشة قرار تستقبل المعرّف كخاصية وتخفي زر
 * «رجوع» ولا تنتقل خارج الشاشة؛ مسارها المستقل يبقى يعمل كما هو. هذا
 * الغلاف وحده يعرف العرض الحالي (matchMedia) — الشاشات المضمّنة لا
 * تتحسس العرض إطلاقاً.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

/** حد سطح المكتب نفسه الذي يقسم الإطار الإداري (أ.3: 1024). */
const DESKTOP_QUERY = "(min-width: 1024px)";

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === "undefined" || window.matchMedia === undefined) return false;
    return window.matchMedia(DESKTOP_QUERY).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia === undefined) return;
    const query = window.matchMedia(DESKTOP_QUERY);
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

/** واجهة جانب القائمة: المعرّف المفتوح الآن (لإبرازه) ودالة الفتح. */
export interface AdminQueueListApi {
  selectedId: string | null;
  open: (targetId: string) => void;
}

export interface AdminQueueLayoutProps {
  /** جانب القائمة (اليمين على الكمبيوتر — 360): الصفوف تستدعي open. */
  list: (api: AdminQueueListApi) => ReactNode;
  /** شاشة القرار في جانب التفاصيل — تستقبل المعرّف وonDecided. */
  details: (targetId: string, onDecided: () => void) => ReactNode;
  /** بعد أي قرار: تُحدَّث القائمة، وعلى الهاتف يعود إليها (أ.4). */
  onDecisionMade: () => void;
  /** بادئة معرّفات الاختبار. */
  testIdPrefix?: string;
}

/** الحاوية الإدارية «قائمة + تفاصيل» (D-010) — أول استخدام: «بانتظارك». */
export function AdminQueueLayout({
  list,
  details,
  onDecisionMade,
  testIdPrefix = "admin-queue",
}: AdminQueueLayoutProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const isDesktop = useIsDesktopViewport();
  /* ص13 (أمر 29/12/2026): فتح التفاصيل يدفع خطوة إلى سجل المتصفح، ورجوع
   * المتصفح يغلق التفاصيل ويعيد القائمة وتبويبها داخل الإدارة (كان يخرج
   * إلى about:blank)، وزر «رجوع إلى القائمة» وبعد القرار يستهلكان الخطوة
   * المدفوعة كي لا يبقى رجوع ميت (نمط أوراق السوق MarketSheet نفسه). */
  const openRef = useRef(false);
  useEffect(() => {
    if (selectedId === null) {
      openRef.current = false;
      return;
    }
    /* فتح من إغلاق: دفع خطوة واحدة — تنقّل داخلي بين عناصر مفتوحة لا خطوة. */
    if (!openRef.current) {
      openRef.current = true;
      window.history.pushState({ adminQueueDetails: true }, "");
    }
    const onPopState = () => {
      /* رجوع المتصفح وأثرنا قد استُهلك: إغلاق التفاصيل بلا تاريخ إضافي. */
      openRef.current = false;
      setSelectedId(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [selectedId]);
  const open = (targetId: string) => setSelectedId(targetId);
  const onBack = () => {
    setSelectedId(null);
    /* إغلاق برمجي: استهلاك الخطوة المدفوعة إن كان أثرنا على قمة السجل
     * — مؤجل كي لا يمس خطوة فُتحت في نفس اللحظة (سوق-3). */
    if (window.history.state?.adminQueueDetails === true) {
      openRef.current = false;
      window.setTimeout(() => {
        if (openRef.current) return;
        if (window.history.state?.adminQueueDetails === true) window.history.back();
      }, 0);
    }
  };
  /* بعد أي قرار: القائمة تتحدث دائماً، وعلى الهاتف يعود إلى القائمة. */
  const handleDecided = () => {
    onDecisionMade();
    if (!isDesktop) onBack();
  };
  return (
    <div
      className="admin-queue-layout"
      data-selected={selectedId !== null ? "true" : "false"}
      data-testid={`${testIdPrefix}-layout`}
    >
      <div className="admin-queue-list" data-testid={`${testIdPrefix}-list`}>
        {list({ selectedId, open })}
      </div>
      <div className="admin-queue-details" data-testid={`${testIdPrefix}-details`}>
        {selectedId !== null ? (
          <>
            {!isDesktop ? (
              <button
                className="admin-queue-back"
                type="button"
                onClick={onBack}
                data-testid={`${testIdPrefix}-back`}
              >
                <ArrowRight aria-hidden="true" /> رجوع إلى القائمة
              </button>
            ) : null}
            {details(selectedId, handleDecided)}
          </>
        ) : isDesktop ? (
          <p className="admin-queue-details-empty" data-testid={`${testIdPrefix}-empty`}>
            اضغط عنصراً من القائمة لعرض شاشة قراره.
          </p>
        ) : null}
      </div>
    </div>
  );
}
