/**
 * جرس إشعارات المالك (أمر مركز إشعارات واحد 29/12/2026 — ش4): المدخل
 * الشخصي الواحد في الترويسة للمستخدم المسجّل — يقرأ مسار counts وحده
 * (ش1) بدل القائمتين المنفصلتين، وعدده يتغيّر فور القراءة في الصفحة
 * عبر اشتراك ناشر العدّين، ويُعاد طلبه عند الرجوع إلى التطبيق
 * (visibilitychange)، وفشله يبقي الجرس بلا رقم صادقًا لا رقمًا مخترعًا.
 *
 * «بانتظارك» الإداري لا يُمس (طابور إداري بمقصده) — هذا الجرس شخصي
 * للمستخدم وحده.
 */
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import {
  fetchNotificationCenterCounts,
  subscribeNotificationCenterCounts,
  type NotificationCenterCountsDto,
} from "@/application/owner";

export function OwnerNotificationsBell({ onOpen }: { onOpen: () => void }) {
  const [counts, setCounts] = useState<NotificationCenterCountsDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    /* مسار counts وحده — فشل الطلب يُسكت بصدق: الجرس بلا شارة أفضل من
     * رقم مخترع (ش4). */
    const load = () => {
      void fetchNotificationCenterCounts()
        .then(result => {
          if (!cancelled) setCounts(result);
        })
        .catch(() => undefined);
    };
    load();
    /* القراءة في الصفحة تنشر العدّين الجديدين — الجرس يتغيّر فوراً. */
    const unsubscribe = subscribeNotificationCenterCounts(result => {
      if (!cancelled) setCounts(result);
    });
    /* الرجوع إلى التطبيق — الطلب يُعاد (ش4). */
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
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
          يتطلب إجراءً
        </span>
      ) : null}
    </button>
  );
}
