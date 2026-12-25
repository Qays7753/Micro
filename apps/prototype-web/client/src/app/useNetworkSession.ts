/**
 * EX-D18 — خطاف جلسة الشبكة للصفحات: يقرأ حالة الدخول والقدرات من الخادم
 * (كلها محسوبة خادميًا) ويوفر الدخول/الخروج. لا يخزن أي شيء محليًا.
 *
 * EX-D19 (Phase B — 2026-11-14): داخل القشرة يستهلك الخطاف مزوّد الجلسة
 * القشري (جلب واحد مشترك)؛ بلا مزوّد (الاختبارات المباشرة) يحتفظ بجلب
 * المستقل كما كان. فشل التحقق يُميَّز صادقًا عن «غير مسجل» (S12/F-15).
 *
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): منطق الجلب صار في مكان واحد
 * (networkSessionFetch) — لا تكرار بين هذا الخطاف والمزوّد القشري؛ إعادة
 * محاولة عند خطأ الشبكة أو 5xx ولا إعادة عند 4xx، وعند الفشل الكامل تبقى
 * آخر جلسة معروفة (لا كتابة authenticated:false إلا برد الخادم الفعلي أو
 * بنجاح الخروج)، مع إعادة الفحص التلقائية في المسار المستقل أيضاً.
 */
import { useCallback, useContext, useEffect, useState } from "react";
import { signOut, startGoogleSignIn, type NetworkSession } from "@/application/network";
import { clearServerBackedAccountDataAfterSignout, forgetLastSignedInAccount } from "@/application/session";
import { NetworkSessionProviderContext, type ShellNetworkSessionState } from "@/app/NetworkSessionContext";
import { refreshNetworkSession, useSessionRecheckWhenFailed } from "@/app/networkSessionFetch";

export interface NetworkSessionState extends ShellNetworkSessionState {}

export function useNetworkSession(): NetworkSessionState {
  const shell = useContext(NetworkSessionProviderContext);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [session, setSession] = useState<NetworkSession>({ authenticated: false });

  const refresh = useCallback(async () => {
    try {
      const outcome = await refreshNetworkSession();
      if (outcome.ok) {
        setSession(outcome.session);
        setFailed(false);
      } else {
        /* M-01: الفشل يُعلَّم وتبقى آخر جلسة معروفة — كما في المزوّد القشري. */
        setFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (shell !== null) return; // the shell provider owns the fetch
    void refresh();
  }, [shell, refresh]);

  /* M-01 خطوة 4 في المسار المستقل فقط — داخل القشرة يملكها المزوّد. */
  useSessionRecheckWhenFailed(shell === null ? failed : false, refresh);

  const signIn = useCallback((returnTo: string) => startGoogleSignIn(returnTo), []);
  const signOutAndRefresh = useCallback(async () => {
    try {
      await signOut();
      /* M-01: نجاح الخروج حقيقة قاطعة من الخادم — الدخول يسقط فوراً حتى
       * لو فشل فحص الجلسة بعده (كما في المزوّد القشري).
       * خ2: وبعده تُمسح نسخ بيانات الحساب المحفوظة على الخادم وحدها.
       * خ3: ومعها تُنسى علامة آخر حساب داخل (انتهاء الجلسة وحده لا ينساها). */
      setSession({ authenticated: false });
      setFailed(false);
      await clearServerBackedAccountDataAfterSignout().catch(() => undefined);
      forgetLastSignedInAccount();
    } finally {
      if (shell !== null) await shell.refresh();
      else await refresh();
    }
  }, [shell, refresh]);

  if (shell !== null) return shell;
  return { loading, failed, session, refresh, signIn, signOutAndRefresh };
}
