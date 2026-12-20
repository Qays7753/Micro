/**
 * أجزاء الموجة 6 لرئيسية السوق M-01 (سوق Micro — أمر
 * docs/market/orders/wave-6.md الخطوة 3؛ المواصفة M-01 والقرار 2 وK1.1
 * و§19.1): الجرس بشارة غير المقروء (قراءة واحدة صامتة الفشل — المصدر
 * mk_notification وحده، وعدد «تحتاج إجراء» يُرفع للبلاطة)، وبلاطة
 * «المحفوظة» للزائر (ورقة M-12 بعنوان «سجّل دخولك لترى المحفوظة» ثم
 * M-11 بعد الدخول). فصل DOC-034 عن الصفحة (راتشة الحجم — نمط
 * marketMyListingsParts نفسه).
 */

import { useEffect, useState } from "react";
import { t } from "@/application/market/strings";
import { fetchMarketNotifications } from "@/application/market";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";

/** الجرس (K1.1) — يفتح مركز التنبيهات؛ قراءة واحدة عند الدخول لشارة
 * غير المقروء (الفشل صامت: الشارة تخفى فقط) ويرفع عددي القراءة للصفحة
 * (شارة بلاطة «إعلاناتي» — §19.1 مستقلة عن قراءة التنبيه). */
export function MarketBell({
  onOpen,
  onCounts,
}: {
  onOpen: () => void;
  onCounts?: (counts: { unreadCount: number; needsAction: number }) => void;
}) {
  const [unread, setUnread] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMarketNotifications()
      .then(result => {
        if (!cancelled) {
          setUnread(result.unreadCount);
          onCounts?.({ unreadCount: result.unreadCount, needsAction: result.needsAction });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <button
      type="button"
      className="market-bell"
      aria-label={t("mk.a11y.bell")}
      onClick={onOpen}
      data-testid="market-bell"
    >
      <MARKET_ICONS.bell size={22} strokeWidth={1.5} aria-hidden="true" />
      {unread !== null && unread > 0 ? (
        <span className="market-bell__badge" data-testid="market-bell-badge">
          {String(unread)}
        </span>
      ) : null}
    </button>
  );
}

/** بلاطة «المحفوظة» للزائر: ورقة M-12 بعنوان «سجّل دخولك لترى المحفوظة»
 * وبعد الدخول يذهب إلى M-11 (النية تُسجَّل عند زر الدخول وتُنفَّذ عند
 * عودة الجلسة؛ الصفحة تفتحها بترقيم طلب فتح يتصاعد). */
export function SavedTileGate({
  openRequest,
  authenticated,
  location,
  signIn,
  navigate,
}: {
  openRequest: number;
  authenticated: boolean;
  location: string;
  signIn: (returnTo: string) => void;
  navigate: (to: string) => void;
}) {
  const [loginOpen, setLoginOpen] = useState(false);
  const [intent, setIntent] = useState(false);
  useEffect(() => {
    if (openRequest > 0) setLoginOpen(true);
  }, [openRequest]);
  useEffect(() => {
    if (intent && authenticated) {
      setIntent(false);
      navigate("/market/saved");
    }
  }, [intent, authenticated, navigate]);
  return loginOpen ? (
    <LoginSheet
      open
      action="saved"
      onDismiss={() => setLoginOpen(false)}
      onSignIn={() => {
        setLoginOpen(false);
        setIntent(true);
        signIn(location);
      }}
    />
  ) : null;
}
