/**
 * جرس إشعارات المالك (أمر ما قبل الإطلاق 6.3 — SYS-42/45): المدخل الشخصي
 * الواحد في الترويسة للمستخدم المسجّل — شارة عدد غير المقروء الكلي
 * (السوق + التوصيل) وشارة «يتطلب إجراءك» منفصلة عنها بصرياً ومفهوماً؛
 * النقر يفتح مركز إشعارات المالك الموحّد.
 *
 * «بانتظارك» الإداري لا يُمس (طابور إداري بمقصده) — هذا الجرس شخصي
 * للمستخدم وحده. القراءة من بابي السوق والتوصيل حصراً (نفس نداءَي
 * مركزيهما)؛ فشل أي مصدر يُسكت بصدق: الجرس بلا شارة أفضل من رقم مخترع.
 */
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { fetchDeliveryNotifications } from "@/application/delivery";
import { fetchMarketNotifications } from "@/application/market";
import { ownerBellCounts } from "@/application/owner";

export function OwnerNotificationsBell({ onOpen }: { onOpen: () => void }) {
  const [counts, setCounts] = useState<{ unreadCount: number; needsActionCount: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    /* مصدران مستقلان — نجاح أحدهما لا ينتظر الآخر؛ الفشل الصامت يترك الجرس
     * بلا شارة (قراءة صادقة لا رقم مخترع). */
    void Promise.all([
      fetchMarketNotifications().catch(() => null),
      fetchDeliveryNotifications().catch(() => null),
    ]).then(([market, delivery]) => {
      if (cancelled || market === null || delivery === null) return;
      setCounts(
        ownerBellCounts({ unreadCount: market.unreadCount, needsAction: market.needsAction }, delivery),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <button
      type="button"
      className="micro-owner-bell"
      aria-label="إشعاراتك"
      onClick={onOpen}
      data-testid="owner-notifications-bell"
    >
      <Bell size={22} strokeWidth={1.5} aria-hidden="true" />
      {counts !== null && counts.unreadCount > 0 ? (
        <span className="micro-owner-bell__badge" data-testid="owner-notifications-count">
          {String(counts.unreadCount)}
        </span>
      ) : null}
      {counts !== null && counts.needsActionCount > 0 ? (
        <span className="micro-owner-bell__action" data-testid="owner-notifications-action">
          يتطلب إجراءك
        </span>
      ) : null}
    </button>
  );
}
