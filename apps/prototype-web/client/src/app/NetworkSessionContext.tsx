/**
 * EX-D19 (Phase B — 2026-11-14): مزوّد جلسة على مستوى القشرة. جلب واحد
 * لحساب Micro المشترك تستهلكه القشرة (تسميات السياق/مدخل بوابة السائق/
 * Ask Micro) بدل جلب مستقل في كل صفحة؛ الخطاف القائم useNetworkSession
 * يستهلك هذا المزوّد عند توفره ويحتفظ بسلوكه المستقل بدونه (الاختبارات).
 *
 * فشل الجلب يُميَّز صادقًا (failed=true) عن «غير مسجل» — انقطاع الشبكة لا
 * يتحول إلى «تحتاج تسجيل الدخول» (S12/F-15). لا يُخزن أي شيء محليًا.
 *
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): منطق الجلب صار في مكان واحد
 * (networkSessionFetch) — إعادة محاولة عند خطأ الشبكة أو 5xx (مرتين: بعد
 * نصف ثانية ثم ثانية ونصف) ولا إعادة عند 4xx؛ وعند الفشل الكامل تبقى آخر
 * جلسة معروفة كما هي (لا تُكتب authenticated:false إلا برد الخادم الفعلي
 * أو بنجاح الخروج)، مع إعادة فحص تلقائية عند عودة الاتصال أو عودة
 * المستخدم إلى التطبيق ما دام الفحص الأخير فاشلاً.
 */
import { createContext, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { signOut, startGoogleSignIn, type NetworkSession } from "@/application/network";
import { clearServerBackedAccountDataAfterSignout, forgetLastSignedInAccount } from "@/application/session";
import { refreshNetworkSession, useSessionRecheckWhenFailed } from "@/app/networkSessionFetch";

export interface ShellNetworkSessionState {
  loading: boolean;
  /** true فقط عند تعذر التحقق من الجلسة (انقطاع/خادم معطل) — ليس «غير مسجل». */
  failed: boolean;
  session: NetworkSession;
  refresh: () => Promise<void>;
  signIn: (returnTo: string) => void;
  signOutAndRefresh: () => Promise<void>;
}

const NetworkSessionContext = createContext<ShellNetworkSessionState | null>(null);

export const NetworkSessionProviderContext = NetworkSessionContext;

export function NetworkSessionProvider({ children }: { children: ReactNode }) {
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
        /* M-01: الفشل يُعلَّم ولا يُمس آخر جلسة معروفة — الخروج من الدخول
         * لا يكون إلا برد الخادم الفعلي (outcome.ok أعلاه) أو بنجاح الخروج. */
        setFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useSessionRecheckWhenFailed(failed, refresh);

  const signIn = useCallback((returnTo: string) => startGoogleSignIn(returnTo), []);

  const signOutAndRefresh = useCallback(async () => {
    try {
      await signOut();
      /* M-01: نجاح الخروج حقيقة قاطعة من الخادم — الدخول يسقط فوراً حتى
       * لو فشل فحص الجلسة بعده (الأمر: تسجيل الخروج الناجح يُخرج فعلاً).
       * خ2: وبعده تُمسح من الهاتف نسخ بيانات الحساب المحفوظة على الخادم
       * وحدها (الطابور والأسماء) — محفوظات الأدوات تبقى بقرار المالك.
       * خ3: ومعها تُنسى علامة آخر حساب داخل فلا يبقى بريده على الهاتف
       * بعد الخروج (انتهاء الجلسة وحده لا ينساها — للكشف عن انتقال الحساب). */
      setSession({ authenticated: false });
      setFailed(false);
      await clearServerBackedAccountDataAfterSignout().catch(() => undefined);
      forgetLastSignedInAccount();
    } finally {
      await refresh();
    }
  }, [refresh]);

  const value = useMemo<ShellNetworkSessionState>(
    () => ({ loading, failed, session, refresh, signIn, signOutAndRefresh }),
    [loading, failed, session, refresh, signIn, signOutAndRefresh],
  );

  return <NetworkSessionContext.Provider value={value}>{children}</NetworkSessionContext.Provider>;
}
