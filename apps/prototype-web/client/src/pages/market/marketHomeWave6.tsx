/**
 * أجزاء الموجة 6 لرئيسية السوق M-01 (سوق Micro — أمر
 * docs/market/orders/wave-6.md الخطوة 3؛ المواصفة M-01 والقرار 2 وK1.1
 * و§19.1): بلاطة
 * «المحفوظة» للزائر (ورقة M-12 بعنوان «سجّل دخولك لترى المحفوظة» ثم
 * M-11 بعد الدخول). فصل DOC-034 عن الصفحة (راتشة الحجم — نمط
 * marketMyListingsParts نفسه).
 */

import { useEffect, useState } from "react";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";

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
