/**
 * ذاكرة الرجوع إلى السوق (سوق-48 — أمر باقي السوق 27/12/2026؛ المواصفة
 * 3.9): زر تبويب السوق من خارج السوق يفتح آخر مسار سوق (مع نص استعلامه
 * وموضع تمريره) كما تركه المستخدم، ومن داخل السوق يفتح الرئيسية ويمسح
 * الذاكرة. الذاكرة في الذاكرة وحدها لا التخزين — فإغلاق التطبيق يبدأ من
 * الرئيسية، وبعد الخروج من الحساب لا يُستعاد مسار «إعلاناتي» أو المحرر
 * (مسارات الحساب لا تُذكر أصلاً). رجوع الهاتف لا يمر من هنا إطلاقاً.
 */
import { useEffect } from "react";

interface MarketReturnEntry {
  path: string;
  search: string;
  scrollTop: number;
}

/** مسارات التصفح وحدها تُذكر — لا مقعد الحساب (إعلاناتي/المحرر) ولا التنبيهات. */
const REMEMBERED_MARKET_PATH = /^\/market(\/categories|\/category\/[^/]+|\/search(\/panel)?)?$/;

let marketReturn: MarketReturnEntry | null = null;
let pendingScroll: number | null = null;

function remember(entry: MarketReturnEntry): void {
  if (!REMEMBERED_MARKET_PATH.test(entry.path)) return;
  marketReturn = entry;
}

/** هدف زر التبويب: داخل السوق → الرئيسية مع مسح الذاكرة؛ خارجَه →
 * المحفوظ (مع تعليق التمرير لاستعادته بعد رسم القائمة) أو الرئيسية. */
export function marketTabTarget(currentPath: string): string {
  if (currentPath === "/market" || currentPath.startsWith("/market/")) {
    marketReturn = null;
    pendingScroll = null;
    return "/market";
  }
  if (marketReturn === null) return "/market";
  pendingScroll = marketReturn.scrollTop;
  return marketReturn.search === "" ? marketReturn.path : `${marketReturn.path}?${marketReturn.search}`;
}

/** موضع التمرير المعلّق — يُستهلك مرة واحدة بعد رسم القائمة. */
export function takeMarketScrollRestore(): number | null {
  const value = pendingScroll;
  pendingScroll = null;
  return value;
}

/** خطاف صفحات التصفح: يذكر المسار والتمرير عند مغادرتها، ويستعيد التمرير
 * المعلّق بعد جاهزية قائمتها. */
export function useMarketReturnMemory(path: string, search: string, ready: boolean): void {
  useEffect(() => {
    return () => {
      remember({ path, search, scrollTop: window.scrollY });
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
