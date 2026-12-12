/**
 * لوحة الإدارة — الخطوة 4 (أ.4): عدد «بانتظارك» بجانب بنده في الشريط
 * الجانبي (أ.3) — سياق صغير يقرأ النقطة الخادمية الواحدة مرة على فتح
 * الإطار الإداري، ويمنح الصفحة دالة تحديث العدد بعد كل قرار (القائمة
 * المحدّة تعيد العدد بقراءتها).
 *
 * بلا مزوّد (تصيير مستقل بلا الإطار): القردة ترجع لا-عمل — لا شيء يكسر.
 */
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchAdminAwaiting } from "@/application/admin";
import { useNetworkSession } from "@/app/useNetworkSession";

interface AdminAwaitingCountValue {
  /** عدد عناصر «بانتظارك» — أو null قبل أول قراءة ناجحة. */
  count: number | null;
  /** إعادة قراءة العدد — تستدعيها صفحة «بانتظارك» بعد كل قرار. */
  refreshCount: () => Promise<void>;
}

const FALLBACK: AdminAwaitingCountValue = { count: null, refreshCount: async () => undefined };

const AdminAwaitingCountContext = createContext<AdminAwaitingCountValue>(FALLBACK);

export function AdminAwaitingCountProvider({ children }: { children: ReactNode }) {
  const { session } = useNetworkSession();
  const [count, setCount] = useState<number | null>(null);

  const refreshCount = useCallback(async () => {
    try {
      const body = await fetchAdminAwaiting();
      setCount(body.rows.length);
    } catch {
      /* الفشل الصادق: يبقى آخر عدد معروف — لا رقم مختلق بلا قراءة. */
    }
  }, []);

  useEffect(() => {
    if (session.isAdmin !== true) {
      setCount(null);
      return;
    }
    void refreshCount();
  }, [session.isAdmin, refreshCount]);

  return (
    <AdminAwaitingCountContext.Provider value={{ count, refreshCount }}>
      {children}
    </AdminAwaitingCountContext.Provider>
  );
}

export function useAdminAwaitingCount(): AdminAwaitingCountValue {
  return useContext(AdminAwaitingCountContext);
}
