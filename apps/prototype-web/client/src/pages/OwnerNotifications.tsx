/**
 * مركز إشعارات المالك الموحّد (أمر مركز إشعارات واحد 29/12/2026 — ش4):
 * على /notifications — الصفحة تقرأ من ش1 وحدها (قراءة واحدة من الجدولين
 * بمسار المركز لا نداءَين منفصلين) فلا يسقط أحد المصدرين الصفحة كلها.
 * التجميع «اليوم» و«أمس» و«سابقاً» بالتاريخ المحلي والمجموعة الفارغة لا
 * تظهر، وبلا فلاتر ولا تبويبات ولا قسم «بانتظارك». فوق الجملة سطر صغير:
 * «السوق» أو سطر `deliveryNotificationInterfaceLine` القائم للتوصيل
 * («كسائق في Micro» أو اسم المشروع وإلا «التوصيل») أو «الحساب» لإشعار
 * الأمان — ثم الوقت. «علّم الكل مقروءاً» يظهر إن وُجد غير مقروء ويستعمل
 * upTo وفشل الحفظ يعيد النقاط والعدد كما كانت مع رسالة خطأ. الضغط على
 * صف يعلّمه مقروءاً ويفتح وجهته بلا انتظار الشبكة، وصف وجهته صفحة
 * الإشعارات نفسها أو أحد رابطيها القديمين يُعلَّم ويبقى المستخدم مكانه.
 * «عرض المزيد» يكمل القائمة وفشله يبقي ما ظهر. التحميل بمكوّن التحميل
 * القائم، والفارغ «لا إشعارات بعد.», والخطأ مع «أعد المحاولة». القراءة
 * في الصفحة تنشر العدّين الجديدين فيتغيّر الجرس فوراً دون إعادة تحميل.
 *
 * نصوص الصفوف: السوق من كتالوج السوق (renderMarketNotification)،
 * والتوصيل والأمان من عارض §12 عبر كتالوج dl.* — لا رمز خام في القائمة.
 * الزائر يعبر بوابة الجلسة من المسار (requireSession).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { t } from "@/application/delivery/strings";
import { useLocation } from "wouter";
import { DeliveryLoadingState } from "@/components/delivery/PageStates";
import {
  fetchNotificationCenter,
  markNotificationCenterRead,
  publishNotificationCenterCounts,
  type NotificationCenterPageDto,
  type NotificationCenterRowDto,
} from "@/application/owner";
import { renderMarketNotification } from "@/application/market";
import { t as marketT } from "@/application/market/strings";
import { formatLocalDateTime } from "@/presentation/formatters";
import { Button, EmptyState, InlineError } from "@/components/primitives";
/* بنّاء نصوص إشعارات التوصيل (§12) — صفحة→صفحة بنمط استيراد صفحات
 * ديليفري بعضها بعضًا (DriverProfilePage ← DriverApplicationPage). */
import { deliveryNotificationInterfaceLine, renderDeliveryNotification } from "./delivery/notificationTexts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** وجهات البقاء: صفحة الإشعارات نفسها ورابطاها القديمان — الضغط عليها
 * يعلّم مقروءاً ويبقى المستخدم مكانه (ش4). */
const SELF_TARGETS: ReadonlySet<string> = new Set([
  "/notifications",
  "/market/notifications",
  "/v2/notifications",
]);

/** التجميع بالأيام بالتاريخ المحلي — اليوم/أمس/سابقاً. */
function groupRows(
  items: NotificationCenterRowDto[],
  now: number,
): {
  today: NotificationCenterRowDto[];
  yesterday: NotificationCenterRowDto[];
  earlier: NotificationCenterRowDto[];
} {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStart = startOfToday.getTime();
  const yesterdayStart = todayStart - DAY_MS;
  const today: NotificationCenterRowDto[] = [];
  const yesterday: NotificationCenterRowDto[] = [];
  const earlier: NotificationCenterRowDto[] = [];
  for (const row of items) {
    if (row.createdAt >= todayStart) today.push(row);
    else if (row.createdAt >= yesterdayStart) yesterday.push(row);
    else earlier.push(row);
  }
  return { today, yesterday, earlier };
}

/** سطر المصدر فوق الجملة ثم الوقت (ش4). */
function sourceLine(row: NotificationCenterRowDto): string {
  if (row.source === "market") return "السوق";
  if (row.type === "security_new_device_signin" || row.type.startsWith("security_")) return "الحساب";
  // أمر النسخ الليلي 1/1/2027 (WS-279 — بند 5): تحذيرات التشغيل مصدرها «النظام».
  if (row.type.startsWith("ops_")) return t("n.ifc_system");
  const line = deliveryNotificationInterfaceLine(row.type, (row.payload ?? null) as never);
  return line ?? "التوصيل";
}

/** نص الصف: السوق من كتالوج السوق، والتوصيل والأمان من عارض §12 —
 * كل نوع مُرسل له نص (ش3) فلا رمز خام في القائمة. */
function rowTitle(row: NotificationCenterRowDto): string {
  if (row.source === "market") {
    return renderMarketNotification(row.type as never, row.payload);
  }
  return renderDeliveryNotification(row.type, (row.payload ?? null) as never)?.title ?? "";
}

function OwnerNotificationRow({
  row,
  onOpen,
}: {
  row: NotificationCenterRowDto;
  onOpen: (row: NotificationCenterRowDto) => void;
}) {
  const unread = row.readAt === null;
  return (
    <li>
      <button
        type="button"
        className="micro-notification-row"
        data-testid="owner-notification-row"
        data-unread={unread ? "true" : "false"}
        data-source={row.source}
        onClick={() => onOpen(row)}
      >
        <span className="micro-notification-ifc">
          {sourceLine(row)} · {formatLocalDateTime(new Date(row.createdAt).toISOString())}
        </span>
        <span className="micro-notification-title">{rowTitle(row)}</span>
        {row.needsAction ? (
          <span className="micro-notification-action" data-testid="owner-notification-action">
            يتطلب إجراءً
          </span>
        ) : null}
        {unread ? <span className="micro-dot-unread" aria-label="غير مقروء" /> : null}
      </button>
    </li>
  );
}

function NotificationGroup({
  label,
  rows,
  onOpen,
}: {
  label: string;
  rows: NotificationCenterRowDto[];
  onOpen: (row: NotificationCenterRowDto) => void;
}) {
  /* المجموعة الفارغة لا تظهر — لا رأس بلا صفوف. */
  if (rows.length === 0) return null;
  return (
    <ul className="micro-notification-group" aria-label={label} data-testid="owner-notification-group">
      <h2 className="micro-notification-group-title">{label}</h2>
      {rows.map(row => (
        <OwnerNotificationRow key={`${row.source}:${row.id}`} row={row} onOpen={onOpen} />
      ))}
    </ul>
  );
}

export function OwnerNotificationsPage() {
  const [, navigate] = useLocation();
  const [page, setPage] = useState<NotificationCenterPageDto | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const [markAllPhase, setMarkAllPhase] = useState<"idle" | "error">("idle");

  const load = useCallback(() => {
    setPhase("loading");
    setMore("idle");
    setMarkAllPhase("idle");
    void fetchNotificationCenter()
      .then(result => {
        setPage(result);
        /* العدّان يُنشران للجرس من التحميل نفسه. */
        publishNotificationCenterCounts(result.counts);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, []);

  const loadMore = useCallback(() => {
    if (page === null || page.nextCursor === null || more === "loading") return;
    setMore("loading");
    void fetchNotificationCenter(page.nextCursor)
      .then(result => {
        setPage(prev =>
          prev === null
            ? result
            : /* المؤشر من الخادم — ما بعده حصراً فلا تكرار ولا إسقاط. */
              {
                items: [...prev.items, ...result.items],
                counts: result.counts,
                nextCursor: result.nextCursor,
              },
        );
        publishNotificationCenterCounts(result.counts);
        setMore("idle");
      })
      /* فشل «عرض المزيد» يبقي ما ظهر مع رسالة الخطأ (ش4). */
      .catch(() => setMore("error"));
  }, [page, more]);

  useEffect(() => {
    void load();
  }, [load]);

  const onOpen = useCallback(
    (row: NotificationCenterRowDto) => {
      if (row.readAt === null) {
        /* علّمه مقروءاً محليًا فورًا ثم أرسل لمصدره — الضغط لا ينتظر الشبكة؛
         * فشل الحفظ يعيد النقطة كما كانت (الشاشة لا تقول شيئاً لم يُحفظ). */
        setPage(current =>
          current === null
            ? current
            : {
                ...current,
                items: current.items.map(item =>
                  item.source === row.source && item.id === row.id ? { ...item, readAt: Date.now() } : item,
                ),
              },
        );
        void markNotificationCenterRead({ items: [{ source: row.source, id: row.id }] })
          .then(counts => publishNotificationCenterCounts(counts))
          .catch(() => {
            setPage(prev =>
              prev === null
                ? prev
                : {
                    ...prev,
                    items: prev.items.map(item =>
                      item.source === row.source && item.id === row.id ? { ...item, readAt: null } : item,
                    ),
                  },
            );
          });
      }
      /* وجهة الصفحة نفسها أو رابطاها القديمان: يُعلَّم ويبقى المستخدم مكانه. */
      if (!SELF_TARGETS.has(row.targetPath)) navigate(row.targetPath);
    },
    [navigate],
  );

  const onMarkAll = useCallback(() => {
    if (page === null || page.items.length === 0 || page.counts.unreadCount === 0) return;
    const snapshot = page;
    /* upTo = createdAt لأحدث صف ظهر — يعلّم ما لم يُحمَّل أيضاً (ش2/ش4). */
    const upTo = Math.max(...page.items.map(row => row.createdAt));
    const loadedUnread = page.items.filter(row => row.readAt === null);
    const loadedUnreadAction = loadedUnread.filter(row => row.needsAction).length;
    setPage({
      items: page.items.map(row => (row.readAt === null ? { ...row, readAt: Date.now() } : row)),
      counts: {
        unreadCount: Math.max(0, page.counts.unreadCount - loadedUnread.length),
        needsActionCount: Math.max(0, page.counts.needsActionCount - loadedUnreadAction),
      },
      nextCursor: page.nextCursor,
    });
    void markNotificationCenterRead({ upTo })
      .then(counts => {
        /* العدّان الحقيقيان من الخادم — ما وصل بعد فتح الصفحة يبقى غير
         * مقروء فيهما كما هو. */
        publishNotificationCenterCounts(counts);
        setPage(prev => (prev === null ? prev : { ...prev, counts }));
        setMarkAllPhase("idle");
      })
      .catch(() => {
        /* الفشل يعيد النقاط والعدد كما كانت مع رسالة خطأ (ش4). */
        setPage(snapshot);
        setMarkAllPhase("error");
      });
  }, [page]);

  const groups = useMemo(() => (page === null ? null : groupRows(page.items, Date.now())), [page]);

  if (phase === "error") {
    return (
      <section className="micro-page" data-testid="owner-notifications-error">
        <h1>{t("g03.title")}</h1>
        <InlineError role="alert">
          {t("v2.nc.load_error")}{" "}
          <Button action="outline" onClick={load}>
            أعد المحاولة
          </Button>
        </InlineError>
      </section>
    );
  }
  /* التحميل بمكوّن التحميل القائم — لا شاشة بيضاء (ش4). */
  if (phase === "loading" || page === null || groups === null) return <DeliveryLoadingState />;
  if (page.items.length === 0) {
    return (
      <section className="micro-page" data-testid="owner-notifications">
        <h1>{t("g03.title")}</h1>
        /* ف35 (أمر «أقسام خارج نماذج المال» 2/1/2027): الفارغة تشرح ما سيظهر * فيها — كان العنوان وحده بلا
        شرح. */
        <EmptyState
          title={t("v2.nc.empty")}
          description={marketT("mk.nc.empty_hint")}
          data-testid="owner-notifications-empty"
        />
      </section>
    );
  }

  return (
    <section className="micro-page" data-testid="owner-notifications">
      <h1>{t("g03.title")}</h1>
      {page.counts.unreadCount > 0 ? (
        <div className="owner-notifications-markall">
          <Button action="ghost" onClick={onMarkAll} data-testid="owner-notifications-mark-all">
            {t("g03.mark_all_read")}
          </Button>
          {markAllPhase === "error" ? (
            <p role="alert" className="micro-field-error">
              {t("v2.nc.mark_all_error")}
            </p>
          ) : null}
        </div>
      ) : null}
      {groups !== null && groups.today.length > 0 ? (
        <NotificationGroup label={t("g03.today")} rows={groups.today} onOpen={onOpen} />
      ) : null}
      {groups !== null && groups.yesterday.length > 0 ? (
        <NotificationGroup label={t("g03.yesterday")} rows={groups.yesterday} onOpen={onOpen} />
      ) : null}
      {groups !== null && groups.earlier.length > 0 ? (
        <NotificationGroup label={t("g03.earlier")} rows={groups.earlier} onOpen={onOpen} />
      ) : null}
      {page.nextCursor !== null ? (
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
