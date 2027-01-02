/**
 * بوابة الدخول على مستوى التطبيق (أمر المالك — البرومبت الموحّد 2026-12-01،
 * الجزء 2): غلاف واحد يُلفّ أي صفحة تحتاج جلسة Micro موثّقة، بحيث يُطبَّق
 * على أي جزء لاحقًا (السوق أو التوصيل أو غيرهما) بسطر واحد عند مساره:
 *
 *   component={requireSession(SomePage)}
 *
 * هلأ يُطبَّق على أسطح مانج وحدها (MicroRouter — كل مسارات /manage و/finance
 * و/orders و/) ولا يغيّر سلوك السوق والتوصيل وأدواتها شيء: أسطحها كما هي
 * تعرض حالات «تحتاج تسجيل الدخول» الخاصة بها عند حاجتها.
 *
 * حدود صادقة (S12/F-15 — عقد الجلسة القشري): فشل التحقق الشبكي يُميَّز عن
 * «غير مسجّل» — انقطاع الاتصال لا يتحول إلى شاشة دخول أبدًا، بل إعادة
 * محاولة صادقة. لا checkbox ولا أي تخزين للموافقة: سطر «بدخولك بتوافق على
 * سياسة الخصوصية» رابط محض إلى /privacy. الحماية الفعلية تبقى خادمية
 * (كل مسارات مانج-في₂ خلف authedRoute — 401 للضيف)؛ البوابة عرض قارئ صادق
 * لا حدود أمن: منع الوصول الحقيقي عند الخادم.
 */
import { createElement, type ComponentType, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { Button, EmptyState } from "@/components/primitives";
import { useNetworkSession } from "@/app/useNetworkSession";
import { clearFormDrafts, markSessionExpired } from "@/application/manage";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";

/** شاشة الدخول: زر Google + سطر الموافقة تحته — لا checkbox ولا تخزين. */
export function NetworkSessionGate({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const { loading, failed, session, refresh, signIn } = useNetworkSession();
  /* أمر أساس القالب 2/1/2027 (الحالة الخاصة «انتهاء الجلسة»): حين ينتهي
   * الدخول بعد أن كان، تُعلَم العلامة فتستعيد نماذج مانج ما كُتب فيها بعد
   * الدخول مجدداً (الذاكرة وحدها — انظر application/manage/formDraft.ts). */
  const wasAuthenticated = useRef(false);
  const lastIdentity = useRef<string | null>(null);
  useEffect(() => {
    if (session.authenticated) {
      wasAuthenticated.current = true;
      return;
    }
    if (wasAuthenticated.current) {
      wasAuthenticated.current = false;
      markSessionExpired();
    }
  }, [session.authenticated]);
  /* مراجعة الـDiff (وكيل مستقل): المسودات في ذاكرة التبويب، فلا يجوز أن
   * يعود حساب آخر على التبويب نفسه فيرى ما كتبه صاحب الحساب الأول. هنا
   * يُمسح ما في الذاكرة حين يصبح المسجَّل شخصاً آخر — في effect تخطيطي
   * يسبق آثار الأبناء، فلا يستعيد نموذج جديد مسودة الحساب السابق. */
  const identityKey = session.authenticated ? (session.identity?.email ?? "") : null;
  useLayoutEffect(() => {
    if (identityKey === null) return;
    if (lastIdentity.current !== null && lastIdentity.current !== identityKey) clearFormDrafts();
    lastIdentity.current = identityKey;
  }, [identityKey]);

  if (loading) {
    return (
      <div className="micro-route-loading" role="status">
        جارٍ التحقق من الجلسة…
      </div>
    );
  }

  /* فشل التحقق (انقطاع/خادم معطل) ليس «غير مسجّل» — إعادة محاولة صادقة.
   *
   * المرحلة 1 (M-01 خطوة 5 — أمر 25/12/2026): شاشة الفشل تظهر فقط إذا لم
   * توجد جلسة معروفة — مستخدم دخل سابقاً يبقى داخل صفحته عند انقطاع مؤقت
   * فلا يضيع نموذج مفتوح؛ الرد الفعلي authenticated:false وحده يعرض الدخول. */
  if (failed && !session.authenticated) {
    return (
      <ConnectionFailedState
        title="تعذّر التحقق من الجلسة"
        testId="network-session-gate-failed"
        onRetry={() => void refresh()}
      />
    );
  }

  if (!session.authenticated) {
    return (
      <section className="micro-page" data-testid="network-session-gate">
        <div className="micro-page-heading">
          <h1>تسجيل الدخول</h1>
        </div>
        <EmptyState
          title="يتطلب هذا القسم تسجيل الدخول"
          description="بيانات هذا القسم محفوظة في حسابك. سجّل الدخول للوصول إليها."
          action={
            <>
              {/* 6.8 (SYS-57/59): نمط بصري واحد ونفس زر Google في كل البوابات؛
               * و«لاحقًا» تبقى للزائر — تنقله إلى السوق العام بلا إقفال. */}
              <Button action="create" onClick={() => signIn(location)}>
                الدخول عبر Google
              </Button>
              <Button action="quiet" onClick={() => navigate("/market")}>
                لاحقًا
              </Button>
            </>
          }
        />
        <p className="micro-prim-consent-line">
          بتسجيل دخولك، فإنك توافق على{" "}
          <Link className="micro-prim-link" href="/privacy">
            سياسة الخصوصية
          </Link>
        </p>
      </section>
    );
  }

  return <>{children}</>;
}

/**
 * الغلاف القابل لإعادة الاستخدام: يأخذ الصفحة التي تحتاج حماية ويعيدها
 * مغلّفة — سطر واحد أمام أي جزء عند مساره في الموجّه.
 */
export function requireSession<P>(Component: ComponentType<P>): ComponentType<P> {
  function GatedByNetworkSession(props: P) {
    /* تمرير عام بلا قيود JSX: TS لا يتحقق من تمرير الأدوار العامة عبر
     * createElement، فالتحويل الوحيد هنا عند الحد الطبيعي للغلاف نفسه. */
    const renderChild = Component as unknown as ComponentType<object>;
    return <NetworkSessionGate>{createElement(renderChild, props as object)}</NetworkSessionGate>;
  }
  return GatedByNetworkSession;
}
