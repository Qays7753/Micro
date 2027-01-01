/** Micro design reminder: amounts visibility is a local UI preference saved through Application/LocalStore, never a financial value. */
/**
 * د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): مزوّد إخفاء
 * المبالغ — القراءة قبل أول رسم للأبناء (فلا يومض مبلغ عند فتح التطبيق
 * لمن فعّل الإخفاء)، والعَلم يُثبَّت في lib/moneyVisibility قبل رسم أي
 * نص مال (نفس اللحظة لا أثر بعدها)، والتبديل فوري بلا إعادة تحميل.
 *
 * نمط ThemeContext نفسه: القراءة عند التركيب ومع كل دورة بيانات
 * (dataVersion — نافذة أخرى بدّلت المفتاح؟ يُعاد قرؤه هنا أيضاً)، والحفظ
 * جزئي عبر بوابة الدمج فلا يُسقط أي تفضيل آخر.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePrototypeServices } from "@/app/PrototypeServicesContext";
import { setAmountsHidden } from "@/lib/moneyVisibility";

interface MoneyVisibilityContextType {
  /** هل الإخفاء مفعّل الآن؟ (قبل أول قراءة: الإظهار الافتراضي داخل المزوّد، والأبناء لا تُرسم قبل اكتمالها). */
  hidden: boolean;
  /** التبديل الفوري: يحدّث العَلم والعرض حالاً ثم يحفظ على الجهاز. */
  toggleAmountsHidden: () => void;
}

const MoneyVisibilityContext = createContext<MoneyVisibilityContextType | undefined>(undefined);

export function MoneyVisibilityProvider({ children }: { children: ReactNode }) {
  const { preferences, dataVersion } = usePrototypeServices();
  const [hidden, setHidden] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void preferences.readAmountsHidden().then(result => {
      if (!active) return;
      if (result.ok) setHidden(result.hidden);
      /* فشل القراءة = الإظهار الافتراضي الصادق (نفس عقد المظهر) — لا
       * إخفاء صامت ولا منع للتطبيق. */
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [preferences, dataVersion]);
  /* العَلم يُثبَّت قبل رسم الأبناء في نفس المرور — ليس أثراً لاحقاً — فلا
   * يُرسم نص مال بعلم قديم (idempotent: نفس القيمة في كل رسم). */
  setAmountsHidden(hidden);
  const toggleAmountsHidden = useCallback(() => {
    const next = !hidden;
    setHidden(next);
    setAmountsHidden(next);
    void preferences.saveAmountsHidden(next);
  }, [hidden, preferences]);
  const value = useMemo(() => ({ hidden, toggleAmountsHidden }), [hidden, toggleAmountsHidden]);
  /* البوابة: نص الإقلاع المعتمد نفسه (StartupGate) قبل القراءة الأولى —
   * قراءة محلية واحدة سريعة، وثمنها مرة واحدة، وهي التي تمنع ومضة المبلغ
   * عند الفتح؛ الانتقال سلس لأن نص الإقلاع نفسه يتولى القشرة بعدها. */
  if (!ready)
    return (
      <div className="micro-route-loading" role="status">
        جارٍ فتح مشروعك…
      </div>
    );
  return <MoneyVisibilityContext.Provider value={value}>{children}</MoneyVisibilityContext.Provider>;
}

/** مثل useMoneyVisibility لكنه null خارج المزوّد — لصفحة تُركَّب وحدها في الاختبارات
 * أو في سطح لا يحمله المزوّد؛ تقرأ عندها العَلم العرضي من lib/moneyVisibility. */
export function useOptionalMoneyVisibility(): MoneyVisibilityContextType | null {
  return useContext(MoneyVisibilityContext) ?? null;
}

export function useMoneyVisibility() {
  const context = useContext(MoneyVisibilityContext);
  if (!context) throw new Error("useMoneyVisibility must be used within MoneyVisibilityProvider");
  return context;
}
