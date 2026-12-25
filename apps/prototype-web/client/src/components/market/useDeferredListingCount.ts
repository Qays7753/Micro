/**
 * useDeferredListingCount — العدد المتأخر (سوق Micro — الموجة 2، أمر
 * docs/market/orders/wave-2.md الخطوة 3؛ §M-05 «السلوك»): عدّاد «عرض {N}
 * إعلاناً» في ورقة الفلتر يتحدث بعد 300ms من آخر اختيار، مع إلغاء الطلب
 * السابق عند كل تغيير (لا تكدس نداءات ولا نتائج متسابقة). أثناء الطلب:
 * loading=true والرقم القديم ظاهر؛ وعند الفشل: failed=true ويبقى الرقم
 * القديم (الزر يعرض «عرض النتائج» بلا رقم — يحسمه المكوّن). الرقم الأولي
 * من الشبكة الحالية (total) يُعرض قبل أول تحديث.
 */

import { useEffect, useRef, useState } from "react";
import { browseV2Listings, type BrowseListingsParams } from "@/application/market";

const DEFER_MS = 300;

export interface DeferredCountState {
  /** العدد المعروض — آخر قيمة ناجحة (لا يُصفَّر أثناء الطلب). */
  count: number | null;
  /** طلب جارٍ (الرقم القديم ظاهر). */
  loading: boolean;
  /** آخر طلب فشل — يبقى الرقم القديم. */
  failed: boolean;
}

/** عدد النتائج المتأخر بمعاملات الشبكة كاملة (يستدعي بlimit=1 للعدد وحده).
 *
 * سوق-2 (أمر المرحلة 1-ب): أثر التأثير كان `[params]` والمستدعون
 * (AllFiltersSheet وFilterSheet وLocationSheet) يمرون كائناً جديداً في كل
 * رسم، وكل رد يغيّر الحالة فيُعاد الرسم فيبدأ طلب جديد — حلقة لا تتوقف
 * (نحو 6 طلبات/ثانية بلا لمس) حتى حد الـIP فيُحظر كل من خلفه. المفتاح
 * صار JSON.stringify للمعاملات: نفس القيم = نفس المفتاح = لا طلب جديد،
 * وparamsRef يحمل آخر قيمة لحظة التنفيذ. */
export function useDeferredListingCount(
  params: BrowseListingsParams | null,
  initial: number | null,
): DeferredCountState {
  const [count, setCount] = useState<number | null>(initial);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  /* تتبع آخر نداء مقبول: الرد المتأخر لطلب أُلغي لا يكتب فوق الجديد. */
  const requestId = useRef(0);
  const key = params === null ? null : JSON.stringify(params);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    const active = paramsRef.current;
    if (key === null || active === null) return;
    const current = requestId.current + 1;
    requestId.current = current;
    setFailed(false);
    setLoading(true);
    const timer = setTimeout(() => {
      browseV2Listings({ ...active, limit: 1 })
        .then(result => {
          if (requestId.current !== current) return;
          setCount(result.total);
          setFailed(false);
          setLoading(false);
        })
        .catch(() => {
          if (requestId.current !== current) return;
          setFailed(true);
          setLoading(false);
        });
    }, DEFER_MS);
    return () => {
      clearTimeout(timer);
      /* إلغاء الطلب السابق: الطلب القادم (أو الإغلاق) يبطل أثر هذا الرد. */
      requestId.current = current + 1;
    };
  }, [key]);

  return { count, loading, failed };
}
