/**
 * مركز إشعارات المالك الموحّد (أمر ما قبل الإطلاق 6.3 — SYS-42/45): على
 * /notifications (سطح بشريط سفلي) — المدخل الشخصي الواحد لأحداث المستخدم:
 * يجمع تنبيهات السوق (mk_notification) وإشعارات التوصيل (صندوق G-03) في
 * قائمة واحدة مرتبة زمنياً؛ كل صف يعلّمه مقروءاً في مصدره ويفتح وجهته
 * الأصلية («إبقاء أهداف كل حدث» — حكم SYS-42 على حرفيته). شارة «يتطلب
 * إجراءك» تظهر على الصفوف التي تنتظر إدخال المالك (مجموعة أنواع التوصيل
 * الموثقة في بيت المالك + قرار إشراف السوق «يحتاج تعديلاً» الذي يعكس
 * حالة الإعلان نفسها).
 *
 * «بانتظارك» الإداري طابور عمل إداري بمقصده — لا يُمس هنا (أمر 6.3).
 * نصوص الصفوف من كتالوغي السوق والتوصيل عبر بنّاءَي العرض الكنونيين —
 * والنوع الخام الصادق عند الحمولة الناقصة. الزائر يعبر بوابة الجلسة من
 * المسار (requireSession).
 */
import { useCallback, useEffect, useState } from "react";
import { t } from "@/application/delivery/strings";
import { useLocation } from "wouter";
import {
  fetchDeliveryNotifications,
  markDeliveryNotificationsRead,
  type DeliveryNotification,
} from "@/application/delivery";
import {
  fetchMarketNotifications,
  markMarketNotificationsRead,
  marketNotificationTarget,
  renderMarketNotification,
  type MarketNotificationDto,
} from "@/application/market";
import { isDeliveryOwnerActionType } from "@/application/owner";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, InlineError } from "@/components/primitives";
/* بنّاء نصوص إشعارات التوصيل (§12) — صفحة→صفحة بنمط استيراد صفحات
 * ديليفري بعضها بعضًا (DriverProfilePage ← DriverApplicationPage). */
import { renderDeliveryNotification } from "./delivery/notificationTexts";

type OwnerNotificationSource = "market" | "delivery";

interface OwnerNotificationRow {
  key: string;
  source: OwnerNotificationSource;
  marketId: number | null;
  deliveryId: number | null;
  createdAt: number;
  readAt: number | null;
  title: string;
  targetPath: string;
  needsAction: boolean;
}

/** صف السوق: نص الكتالوج الكنوني ووجهة «يفتح» نفسها؛ قرار الإشراف
 * «يحتاج تعديلاً» يعكس حالة الإعلان نفسها فيحمل شارة الإجراء. */
function marketRow(item: MarketNotificationDto): OwnerNotificationRow {
  const decision = typeof item.params?.decision === "string" ? item.params.decision : "";
  return {
    key: `m:${item.id}`,
    source: "market",
    marketId: item.id,
    deliveryId: null,
    createdAt: item.createdAt,
    readAt: item.readAt,
    title: renderMarketNotification(item.kind, item.params),
    targetPath: marketNotificationTarget(item.kind, item.params, item.listingId) ?? "",
    needsAction: item.kind === "moderation_decision" && decision === "needs_edit",
  };
}

/** صف التوصيل: نص §12 الكنوني (النوع الخام الصادق عند النقص) ووجهة
 * الإشعار نفسها؛ أنواع الإجراء المغلقة غير المقروءة تحمل شارة الإجراء. */
function deliveryRow(item: DeliveryNotification): OwnerNotificationRow {
  const rendered = renderDeliveryNotification(item.type, (item.payload ?? null) as never);
  const unread = item.readAt === null;
  return {
    key: `d:${item.id}`,
    source: "delivery",
    marketId: null,
    deliveryId: item.id,
    createdAt: item.createdAt,
    readAt: item.readAt,
    title: rendered?.title ?? item.type,
    targetPath: item.targetPath,
    needsAction: unread && isDeliveryOwnerActionType(item.type),
  };
}

export function OwnerNotificationsPage() {
  const [, navigate] = useLocation();
  const [rows, setRows] = useState<OwnerNotificationRow[] | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  /* سوق-77 (أمر phase4-final): تنبيهات السوق مقسمة 30 بالمؤشر — «عرض
   * المزيد» يمد القائمة بصفحة سوق تالية (إشعارات التوصيل كاملة أصلاً). */
  const [marketNextCursor, setMarketNextCursor] = useState<string | null>(null);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");

  const mergeWith = (marketRows: ReturnType<typeof marketRow>[], delivery: OwnerNotificationRow[]) =>
    [...marketRows, ...delivery].sort((left, right) => right.createdAt - left.createdAt);

  const load = useCallback(() => {
    setPhase("loading");
    setMore("idle");
    void Promise.all([
      fetchMarketNotifications().catch(() => null),
      fetchDeliveryNotifications().catch(() => null),
    ]).then(([market, delivery]) => {
      /* أي مصدر فشل ⇒ خطأ صادق واحد — لا قائمة ناقصة تُقرأ اكتمالاً. */
      if (market === null || delivery === null) {
        setPhase("error");
        return;
      }
      setMarketNextCursor(market.nextCursor);
      setRows(mergeWith(market.items.map(marketRow), delivery.map(deliveryRow)));
      setPhase("ready");
    });
  }, []);

  const loadMore = useCallback(() => {
    if (marketNextCursor === null || more === "loading") return;
    setMore("loading");
    fetchMarketNotifications(marketNextCursor)
      .then(page => {
        setMarketNextCursor(page.nextCursor);
        setRows(current => {
          const fresh = page.items.map(marketRow);
          if (current === null) return mergeWith(fresh, []);
          /* سوق-77 (إصلاح مراجعة الكود): الدمج مع الجديد وحده — إشعارات
           * التوصيل موجودة في current أصلاً فإعادة تمريرها مع كل «عرض
           * المزيد» كانت تكررها؛ المفاتيح فريدة فلا تكرار ولا إسقاط. */
          const seen = new Set(current.map(row => row.key));
          return [...current, ...fresh.filter(row => !seen.has(row.key))].sort(
            (left, right) => right.createdAt - left.createdAt,
          );
        });
        setMore("idle");
      })
      .catch(() => {
        setMore("error");
      });
  }, [marketNextCursor, more]);

  useEffect(() => {
    void load();
  }, [load]);

  const onOpen = useCallback(
    (row: OwnerNotificationRow) => {
      if (row.readAt === null) {
        /* علّمه مقروءاً محليًا فورًا ثم أرسل لمصدره — الضغط لا ينتظر الشبكة. */
        setRows(
          current =>
            current?.map(item => (item.key === row.key ? { ...item, readAt: Date.now() } : item)) ?? current,
        );
        const mark =
          row.source === "market"
            ? markMarketNotificationsRead(row.marketId === null ? null : [row.marketId])
            : markDeliveryNotificationsRead(row.deliveryId === null ? [] : [row.deliveryId]);
        void mark.catch(() => undefined);
      }
      if (row.targetPath !== "") navigate(row.targetPath);
    },
    [navigate],
  );

  if (phase === "error") {
    return (
      <section className="micro-page" data-testid="owner-notifications-error">
        <InlineError role="alert">
          تعذّر تحميل الإشعارات.{" "}
          <Button action="outline" onClick={load}>
            أعد المحاولة
          </Button>
        </InlineError>
      </section>
    );
  }
  if (rows === null) return null;
  if (rows.length === 0) {
    return (
      <section className="micro-page" data-testid="owner-notifications">
        <h1>الإشعارات</h1>
        <EmptyState title="لا إشعارات بعد." data-testid="owner-notifications-empty" />
      </section>
    );
  }

  return (
    <section className="micro-page" data-testid="owner-notifications">
      <h1>الإشعارات</h1>
      <ul className="micro-owner-notifications" aria-label="إشعاراتك">
        {rows.map(row => {
          const unread = row.readAt === null;
          return (
            <li key={row.key}>
              <button
                type="button"
                className="micro-notification-row"
                data-testid="owner-notification-row"
                data-unread={unread ? "true" : "false"}
                data-source={row.source}
                onClick={() => onOpen(row)}
              >
                <span className="micro-notification-ifc">
                  {row.source === "market" ? "السوق" : "التوصيل"} ·{" "}
                  {formatLocalDateTime(new Date(row.createdAt).toISOString())}
                </span>
                <span className="micro-notification-title">{row.title}</span>
                {row.needsAction ? (
                  <span className="micro-notification-action" data-testid="owner-notification-action">
                    يتطلب إجراءك
                  </span>
                ) : null}
                {unread ? <span className="micro-dot-unread" aria-label="غير مقروء" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {marketNextCursor !== null ? (
        <div className="owner-notifications-more">
          <Button action="outline" disabled={more === "loading"} onClick={() => void loadMore()}>
            {t("v2.nc.more")}
          </Button>
          {more === "error" ? (
            <p role="alert" className="micro-field-error">
              {t("v2.nc.more_error")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default OwnerNotificationsPage;
