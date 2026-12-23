/**
 * ورقتا الموجة 6 فوق S-01 (سوق Micro — أمر docs/market/orders/wave-6.md
 * الخطوة 3؛ المواصفة S-04 وS-10 والكونسبت §14.4 و§19.1): توثيق النشاط
 * يفتح من صف التوثيق ومن ورقة S-3 ومن مركز التنبيهات (?verify=1 — معجم
 * EXE-016 يُقرأ مرة واحدة عند الفتح)، والدعوة فوق أول فتح بعد أول إعلان
 * منشور (الخادم يحسم بالعرض؛ standalone لا تُعرض له؛ القرارات الثلاث
 * تُسجَّل). فصل DOC-034 عن الصفحة (راتشة الحجم — نمط الأجزاء نفسه).
 */

import { useEffect, useState, type ReactNode } from "react";
/* 6.5 (SYS-58): تمرير ملكية عنوان الصفحة — لا سطر استيراد إضافي في إعلاناتي فوق حد المراقبة. */
export { claimPageTitle } from "@/app/navigation";
import { askInstallNotificationPermissionOnce } from "@/application/market";
import { fetchInstallInvite, recordInstallInviteOutcome } from "@/application/market";
import { isStandaloneMode } from "@/pwa/install";
import { VerificationSheet } from "./marketVerificationSheet";
import { InstallInviteSheet } from "./marketInstallInviteSheet";

/** حالة التوثيق المعروضة من الصفحة (بعد الإرسال يصير «قيد المراجعة»). */
export interface Wave6VendorStatus {
  verifiedStatus: "none" | "pending" | "verified" | "rejected";
  verifiedReason: string | null;
}

/** ورقتا الموجة 6 وفتح ?verify=1 — قاعدة واحدة للصفحة: فتح التوثيق من
 * أي مدخل، والورقتان تُرسمان هنا. */
export function useWave6VendorSheets(
  search: string,
  authenticated: boolean,
  vendor: Wave6VendorStatus | null,
  onVerificationSubmitted: () => void,
): { openVerification: () => void; sheets: ReactNode } {
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [installChecked, setInstallChecked] = useState(false);

  /* ?verify=1 (EXE-016) — من مركز التنبيهات (قرار التوثيق المرفوض يفتح
   * وجهته S-04 فوق S-01)؛ تُقرأ مرة واحدة عند الفتح. */
  useEffect(() => {
    if (!authenticated || verifyOpen) return;
    if (new URLSearchParams(search).get("verify") === "1") setVerifyOpen(true);
  }, [authenticated, verifyOpen, search]);

  /* S-10: أول فتح لـ S-01 بعد أول إعلان منشور — الخادم يحسم (GET
   * install-invite)؛ التطبيق المضاف (standalone) لا تُعرض له؛ والعرض
   * يُسجَّل فور فتحها (والقرارات الثلاث تسدّ إعادة العرض).
   * الموجة 8 (الخطوة 5 — §19.1/G-05، أمر wave-8.md): في أول فتح
   * standalone بعد «أُضيف» (الحالة added المسجلة) يُطلب إذن إشعارات
   * المتصفح مرة واحدة بنمط G-05 في التوصيل نفسه (لا ورقة ولا نص —
   * حوار المتصفح ذاته؛ «رفض» المتصفح الدائم يسدّ إعادة السؤال). */
  useEffect(() => {
    if (!authenticated || installChecked) return;
    setInstallChecked(true);
    if (isStandaloneMode()) {
      fetchInstallInvite()
        .then(result => {
          if (result.state === "added") void askInstallNotificationPermissionOnce();
        })
        .catch(() => undefined);
      return;
    }
    fetchInstallInvite()
      .then(result => {
        if (result.show) {
          setInstallOpen(true);
          void recordInstallInviteOutcome("shown").catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, [authenticated, installChecked]);

  const sheets = (
    <>
      {vendor !== null ? (
        <VerificationSheet
          open={verifyOpen}
          status={vendor.verifiedStatus}
          rejectedReason={vendor.verifiedReason}
          onDismiss={() => setVerifyOpen(false)}
          onSubmitted={onVerificationSubmitted}
        />
      ) : null}
      <InstallInviteSheet
        open={installOpen}
        onDismiss={() => setInstallOpen(false)}
        onNotNow={() => {
          setInstallOpen(false);
          void recordInstallInviteOutcome("not_now").catch(() => undefined);
        }}
        onAdded={() => {
          setInstallOpen(false);
          void recordInstallInviteOutcome("added").catch(() => undefined);
        }}
      />
    </>
  );
  return { openVerification: () => setVerifyOpen(true), sheets };
}
