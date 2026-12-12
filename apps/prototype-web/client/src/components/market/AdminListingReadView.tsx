/**
 * لوحة الإدارة — الخطوة 5 (أ.6): عرض الإعلان من مراجعة السوق للقراءة —
 * بطاقة الإعلان كما يقرأها المراجع (التصنيف والمحافظة والسعر والحد
 * الأدنى والاتصال) مع حالته، وإجراء «أوقف الإعلان» أو «أعد الإعلان» —
 * القرار نفسه عبر نقطة مراجعة السوق القائمة (POST /api/market/review/
 * listing/:id) بسبب إلزامي (3–1000): إيقاف الإعلان الإداري القائم، وإعادته
 * الخطوة 5 على ما نُشر قبل إيقافه (الخادم يرفض غير المنشور بصدق).
 *
 * يُعرض في وضع التركيز من نتائج البحث وصفحة الشخص (كل صف إعلان يفتح عرض
 * الإعلان) — بلا أي نسخ لمنطق القرار.
 */
import { useCallback, useEffect, useState } from "react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError, apiFetch } from "@/application/network";
import { Button, EmptyState, Notice } from "@/components/primitives";
import {
  ADMIN_LISTING_STATUS_LABELS,
  fetchAdminListingView,
  type AdminListingViewResponse,
} from "@/application/admin";

interface ListingWork {
  title?: string;
  category?: string;
  governorate?: string;
  description?: string;
  contactType?: string;
  contactValue?: string;
  pricing?: { mode?: string; priceMicroJod?: string | null };
  quantity?: { unit?: string; minQuantityMilli?: string };
}

export function AdminListingReadView({
  listingId,
  onDecided,
}: {
  listingId: string;
  onDecided?: () => void;
}) {
  const { session, loading: sessionLoading } = useNetworkSession();
  const [view, setView] = useState<AdminListingViewResponse | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "missing">("loading");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const load = useCallback(() => {
    setPhase("loading");
    fetchAdminListingView(listingId)
      .then(body => {
        setView(body);
        setPhase("ready");
      })
      .catch(cause => {
        if (cause instanceof ApiError && cause.status === 404) setPhase("missing");
        else setPhase("error");
      });
  }, [listingId]);

  useEffect(() => {
    if (sessionLoading || !session.authenticated) return;
    load();
  }, [sessionLoading, session.authenticated, load]);

  if (sessionLoading) return null;

  if (phase === "loading") {
    return (
      <p className="micro-route-loading" role="status">
        جارٍ فتح الإعلان…
      </p>
    );
  }

  if (phase === "missing") {
    return <EmptyState title="لا يوجد إعلان بهذا المعرّف." />;
  }

  if (phase === "error" || view === null) {
    return (
      <EmptyState
        title="تعذر فتح الإعلان الآن."
        action={
          <Button action="secondary" onClick={load}>
            أعد المحاولة
          </Button>
        }
      />
    );
  }

  const { listing } = view;
  let work: ListingWork = {};
  try {
    work = JSON.parse(listing.workCopyJson) as ListingWork;
  } catch {
    work = {};
  }

  const canSuspend = listing.status === "approved_for_publish";
  /* الإعادة على ما نُشر قبل إيقافه — غير المنشور يُعاد عبر المراجعة لا هنا. */
  const canUnsuspend = listing.status === "admin_suspended" && listing.publishedAt !== null;

  const decide = async (action: "admin_suspend" | "unsuspend") => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch(
        `/api/market/review/listing/${encodeURIComponent(listing.id)}`,
        {
          method: "POST",
          body: JSON.stringify({ action, reason: reason.trim() || undefined }),
        },
        { idempotencyKey: `review:listing:${listing.id}:${action}` },
      );
      setMessage({ tone: "success", text: "سُجل القرار بفاعله وسببه." });
      setReason("");
      load();
      onDecided?.();
    } catch {
      setMessage({ tone: "error", text: "تعذر تسجيل القرار." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="micro-review-item" data-testid="admin-listing-read">
      <strong>{listing.title}</strong>
      <p className="micro-review-item__meta" data-testid="admin-listing-read-status">
        {ADMIN_LISTING_STATUS_LABELS[listing.status] ?? listing.status}
        {listing.supplierStatus !== null
          ? ` · المورد ${
              listing.supplierStatus === "active"
                ? "فعّال"
                : listing.supplierStatus === "suspended"
                  ? "موقوف"
                  : listing.supplierStatus
            }`
          : ""}
      </p>
      <dl className="micro-review-item__meta" data-testid="admin-listing-read-work">
        <div>
          <dt>التصنيف</dt>
          <dd>{work.category ?? "—"}</dd>
        </div>
        <div>
          <dt>المحافظة</dt>
          <dd>{work.governorate ?? "—"}</dd>
        </div>
        <div>
          <dt>السعر</dt>
          <dd>
            {work.pricing?.mode === "quote_required"
              ? "يحتاج تسعيراً"
              : work.pricing?.mode === "tiered"
                ? "حسب الكمية"
                : work.pricing?.priceMicroJod != null
                  ? `${(BigInt(work.pricing.priceMicroJod) / 1_000_000n).toString()} د.أ`
                  : "—"}
          </dd>
        </div>
        <div>
          <dt>الحد الأدنى</dt>
          <dd>
            {work.quantity?.minQuantityMilli != null
              ? `${(BigInt(work.quantity.minQuantityMilli) / 1000n).toString()} ${work.quantity?.unit ?? ""}`
              : "—"}
          </dd>
        </div>
        <div>
          <dt>الاتصال</dt>
          <dd>
            {work.contactType === "phone"
              ? "هاتف"
              : work.contactType === "chat"
                ? "محادثة"
                : (work.contactType ?? "—")}
          </dd>
        </div>
      </dl>
      {work.description != null ? <p className="micro-dl-body">{work.description}</p> : null}
      {message !== null ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {canSuspend || canUnsuspend ? (
        <div className="micro-review-item__actions">
          <label className="micro-field">
            <span className="micro-field-label">سبب القرار (إلزامي)</span>
            <input
              data-testid="admin-listing-read-reason"
              value={reason}
              maxLength={300}
              onChange={event => setReason(event.target.value)}
            />
          </label>
          {canSuspend ? (
            <Button
              action="destructive"
              disabled={busy || reason.trim().length < 3}
              data-testid="admin-listing-suspend"
              onClick={() => void decide("admin_suspend")}
            >
              أوقف الإعلان
            </Button>
          ) : null}
          {canUnsuspend ? (
            <Button
              action="save"
              disabled={busy || reason.trim().length < 3}
              data-testid="admin-listing-unsuspend"
              onClick={() => void decide("unsuspend")}
            >
              أعد الإعلان
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="micro-review-queue-empty">
          {listing.status === "admin_suspended"
            ? "إعلان موقوف لم يُنشر قبل إيقافه — عودته عبر المراجعة."
            : "عرض للقراءة — هذا الإعلان ليس في طابور قرار."}
        </p>
      )}
    </article>
  );
}
