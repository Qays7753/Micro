/**
 * G-03 — الإشعارات (خطة التسليم 2أ بند 6، المواصفة §6/G-03): صندوق
 * الإشعارات داخل التطبيق لكل مستخدم.
 *
 * المنطق المبني الآن (§0.1 — الشكل لاحقاً):
 *  - التجميع: «اليوم»، و«أمس»، و«سابقاً» (بالتاريخ المحلي).
 *  - «علّم الكل مقروءاً» أعلى القائمة — يختفي إن لم يكن هناك غير مقروء.
 *  - غير المقروء: نقطة + عنوان أثقل.
 *  - الضغط على صف: يعلّمه مقروءاً ويفتح الشاشة المعنية (targetPath).
 *  - فارغ: «لا توجد إشعارات.»
 *  - مدة البقاء: الخادم يحذف الأقدم من 30 يوماً [اقتراح] في المهمة
 *    المجدولة (delivery.v2 scheduledTask) — الصندوق هنا يعرض ما بقي.
 *  - سطر اسم الواجهة فوق النص («{اسم_المشروع}» أو «كسائق في Micro»):
 *    يُعرض من حمولة الإشعار `ifc` إن وُجدت؛ الإدارة لا ترى السطر.
 *
 * إشعار عن حجز لم يعد متاحاً: نص g03.unavailable في الكتالوج؛ ورقة
 * التأكيد المرافقة تُبنى مع شاشات الحجز (3ب) حيث تعرف «غير متاح».
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import { useLocation } from "wouter";
import {
  fetchDeliveryNotifications,
  markDeliveryNotificationsRead,
  type DeliveryNotification,
} from "@/application/delivery";
import { t } from "@/application/delivery/strings";
import { Button, EmptyState, InlineError } from "@/components/primitives";

const DAY_MS = 24 * 60 * 60 * 1000;

interface NotificationRowProps {
  notification: DeliveryNotification;
  onOpen: (notification: DeliveryNotification) => void;
}

/** نص صف الإشعار: من الكتالوج حصراً عبر عارض §12 (ديليفري v2 — الجزء
 * 3ج): نصوص 12.2/12.3/12.4 الحرفية بمتغيرات الحمولة؛ والنوع الذي تنقص
 * حمولته متغيراته يبقى بنوعه الخام الصادق (لا نص مُخترع). */
import { deliveryNotificationInterfaceLine, renderDeliveryNotification } from "./notificationTexts";

function rowTitle(notification: DeliveryNotification): string {
  const rendered = renderDeliveryNotification(notification.type, (notification.payload ?? null) as never);
  return rendered?.title ?? notification.type;
}

function interfaceLine(notification: DeliveryNotification): string | null {
  return deliveryNotificationInterfaceLine(
    notification.type,
    (notification.payload ?? null) as { ifc?: unknown; project?: unknown } | null,
  );
}

function NotificationRow({ notification, onOpen }: NotificationRowProps) {
  const unread = notification.readAt === null;
  const ifcName = interfaceLine(notification);
  return (
    <button
      type="button"
      className="micro-notification-row"
      data-testid="notification-row"
      data-unread={unread ? "true" : "false"}
      onClick={() => onOpen(notification)}
    >
      {ifcName !== null ? <span className="micro-notification-ifc">{ifcName}</span> : null}
      <span className="micro-notification-title">{rowTitle(notification)}</span>
      {unread ? <span className="micro-dot-unread" aria-label={t("g03.unread")} /> : null}
    </button>
  );
}

/** مجموعة تجميع واحدة (اليوم/أمس/سابقاً) بترتيب العرض. */
function NotificationGroup({
  label,
  notifications,
  onOpen,
}: {
  label: string;
  notifications: DeliveryNotification[];
  onOpen: (notification: DeliveryNotification) => void;
}) {
  if (notifications.length === 0) return null;
  return (
    <section className="micro-notification-group" data-testid="notification-group">
      <h2 className="micro-notification-group-title">{label}</h2>
      {notifications.map(notification => (
        <NotificationRow key={notification.id} notification={notification} onOpen={onOpen} />
      ))}
    </section>
  );
}

export function DeliveryNotificationsPage() {
  const [notifications, setNotifications] = useState<DeliveryNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, navigate] = useLocation();

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      setNotifications(await fetchDeliveryNotifications(signal));
    } catch {
      if (signal?.aborted !== true) setError(t("v2.error.title"));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const onOpen = useCallback(
    async (notification: DeliveryNotification) => {
      if (notification.readAt === null) {
        // علّمه مقروءاً محليًا فورًا ثم أرسل — الضغط لا ينتظر الشبكة.
        setNotifications(
          current =>
            current?.map(row => (row.id === notification.id ? { ...row, readAt: Date.now() } : row)) ??
            current,
        );
        try {
          await markDeliveryNotificationsRead([notification.id]);
        } catch {
          /* الصندوق محليًا صادق؛ المحاولة تفشل بصمت وتُعاد عند فتح الصفحة */
        }
      }
      if (notification.targetPath !== "") navigate(notification.targetPath);
    },
    [navigate],
  );

  const onMarkAllRead = useCallback(async () => {
    const unread = (notifications ?? []).filter(row => row.readAt === null);
    if (unread.length === 0) return;
    setNotifications(
      current => current?.map(row => (row.readAt === null ? { ...row, readAt: Date.now() } : row)) ?? current,
    );
    try {
      await markDeliveryNotificationsRead(unread.map(row => row.id));
    } catch {
      /* نفس المعالجة أعلاه */
    }
  }, [notifications]);

  const groups = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayStart = startOfToday.getTime();
    const yesterdayStart = todayStart - DAY_MS;
    const today: DeliveryNotification[] = [];
    const yesterday: DeliveryNotification[] = [];
    const earlier: DeliveryNotification[] = [];
    for (const row of notifications ?? []) {
      if (row.createdAt >= todayStart) today.push(row);
      else if (row.createdAt >= yesterdayStart) yesterday.push(row);
      else earlier.push(row);
    }
    return { today, yesterday, earlier };
  }, [notifications]);

  const unreadCount = (notifications ?? []).filter(row => row.readAt === null).length;

  if (error !== null) {
    return (
      <InlineError role="alert">
        {error}{" "}
        <Button action="outline" onClick={() => void load()}>
          {t("v2.error.action")}
        </Button>
      </InlineError>
    );
  }
  /* M-23 (أمر phase4-final): التحميل ليس شاشة بيضاء — مكوّن التحميل القائم. */
  if (notifications === null) {
    return <DeliveryLoadingState />;
  }
  if (notifications.length === 0) {
    return <EmptyState title={t("g03.empty")} data-testid="notifications-empty" />;
  }

  return (
    <div className="micro-notifications" data-testid="delivery-notifications">
      <h1>{t("g03.title")}</h1>
      {unreadCount > 0 ? (
        <Button action="ghost" onClick={() => void onMarkAllRead()} data-testid="mark-all-read">
          {t("g03.mark_all_read")}
        </Button>
      ) : null}
      <NotificationGroup label={t("g03.today")} notifications={groups.today} onOpen={onOpen} />
      <NotificationGroup label={t("g03.yesterday")} notifications={groups.yesterday} onOpen={onOpen} />
      <NotificationGroup label={t("g03.earlier")} notifications={groups.earlier} onOpen={onOpen} />
    </div>
  );
}

export default DeliveryNotificationsPage;
