/**
 * useMarketReturnMemory — سوق-48 (أمر باقي السوق): خطاف صفحات التصفح في
 * السوق — يذكر المسار والتمرير عند مغادرتها ويستعيد التمرير المعلّق بعد
 * رسم القائمة. المنطق النقي (الهدف والاستعادة المعلّقة) في
 * application/market/marketTabReturn.ts؛ الخطاف هنا في طبقة المكوّنات
 * (IMPORT_BOUNDARIES: طبقة التطبيق بلا React — متابعة فحوص ما قبل الـPR).
 */
import { useEffect } from "react";
import { rememberMarketLocation, takeMarketScrollRestore } from "@/application/market";

export function useMarketReturnMemory(path: string, search: string, ready: boolean): void {
  useEffect(() => {
    return () => {
      rememberMarketLocation(path, search, window.scrollY);
    };
  }, [path, search]);
  useEffect(() => {
    if (!ready) return;
    const top = takeMarketScrollRestore();
    if (top === null || top <= 0) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, top));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
}
