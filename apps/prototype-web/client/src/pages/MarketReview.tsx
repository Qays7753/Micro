/**
 * طابور مراجعة السوق (OD-10، عقد 22 + الموجة 2 للقرارات النهائية
 * 2026-11-21): للمراجع المخول فقط — قيس بالبداية. لا مراجعة ملفات موردين
 * بعد اليوم (Q4/Q28 — التفعيل بإكمال الملف والشروط)؛ يبقى الإيقاف/الرفع
 * الإداري للموردين، ومراجعة كل إعلان قبل النشر مع تسجيل اتصال التحقق
 * لأول إعلان (ب-قواعد)، وإدارة التصنيفات الهرمية (Q146)، والأعداد
 * التشغيلية (Q154) — قرارات موثقة بفاعل وسبب دائمًا.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ApiError, apiFetch } from "@/application/network";
import {
  fetchMarketMeta,
  fetchMarketOpsCounts,
  putMarketCategories,
  type MarketCategoryNode,
} from "@/application/market";
import { Button, EmptyState, Field, Notice } from "@/components/primitives";
/* الخطوة 5 (أ.6): عرض الإعلان من مراجعة السوق للقراءة — يُعرض في وضع التركيز على
 * إعلان ليس قيد المراجعة (من البحث وصفحة الشخص) مع إجراءي إيقافه وإعادته. */
import { AdminListingReadView } from "@/components/market/AdminListingReadView";

const LISTING_STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  submitted: "قيد المراجعة",
  changes_requested: "يحتاج تعديلًا",
  rejected: "مرفوض",
  approved_for_publish: "منشور",
  paused: "موقوف من المورد",
  archived: "مؤرشف",
  admin_suspended: "موقوف من الإدارة",
};

const REVISION_STATUS_LABELS: Record<string, string> = {
  none: "",
  submitted: "نسخة معدلة قيد المراجعة",
  changes_requested: "التعديل يحتاج استكمالًا",
  content_approved: "المحتوى مقبول — بانتظار بقية البوابة",
  renewal_requested: "طلب تجديد قيد المراجعة",
};

const REPORT_REASON_LABELS: Record<string, string> = {
  misleading: "مضلل",
  out_of_scope: "خارج نطاق السوق",
  spam: "إزعاج",
  contact_issue: "مشكلة تواصل",
  other: "أخرى",
};

interface ReviewQueue {
  profiles: { id: string; status: string; work_copy_json: string; activated_at: number | null }[];
  listings: { id: string; title: string; status: string; revision_status: string; work_copy_json: string }[];
  media: { id: string; listing_id: string | null }[];
  reports: { id: number; object_id: string; reason: string; details: string | null }[];
}

interface OpsCounts {
  activeSuppliers: number;
  activeDrivers: number;
  weeklyBookings: number;
  launchThreshold: { suppliers: number; drivers: number; governorates: number };
}

/** لوحة الإدارة — الخطوة 4 (أ.5/أ.3): وضع التضمين والتركيز.
 *  - embedded: تُعرض داخل الإطار الإداري — يختفي زر «رجوع» فقط (ما يكرر
 *    الإطار — أ.3)؛ محتواها وأزرارها كما هي.
 *  - focus: تُفتح من «بانتظارك» على عنصر واحد: الإعلان في مراجعته (بصوره
 *    داخله)، أو صور إعلان منشور، أو بلاغات إعلان — تُعرض الشاشة مركّزة
 *    عليه بلا أقسام اللوحة، ولا تنتقل خارجها، ومسارها المستقل كما هو.
 *  - onDecided/onStale: بعد أي قرار تُحدّث قائمة «بانتظارك»، وعلى قرار
 *    عنصر لم يعد ينتظر (409) تعرض رسالة الصدق (أ.5). */
export interface MarketReviewFocus {
  kind: "listing" | "media" | "report";
  id: string;
}

export default function MarketReview({
  embedded = false,
  focus = null,
  onDecided,
  onStale,
}: {
  embedded?: boolean;
  focus?: MarketReviewFocus | null;
  onDecided?: () => void;
  onStale?: () => void;
} = {}) {
  const [, navigate] = useLocation();
  const { session, signIn, loading: sessionLoading, failed: sessionFailed, refresh } = useNetworkSession();
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "forbidden">("loading");
  const [message, setMessage] = useState<{ tone: "neutral" | "error" | "success"; text: string } | null>(
    null,
  );
  const [reasons, setReasons] = useState<Record<string, string>>({});
  /* الموجة 2 (ب-قواعد): تسجيل اتصال التحقق مع قبول أول إعلان للمورد —
   * مربع صريح لكل إعلان؛ الخادم يرفض قبول أول إعلان بدونه برسالة صادقة. */
  const [verificationCalls, setVerificationCalls] = useState<Record<string, boolean>>({});
  /* أ.5 (الخطوة 4 — الجزء 15 البند 1): علامات الصور المعلقة داخل مراجعة
   * الإعلان — الكل «مقبولة» افتراضياً، ورفض صورة يحوّل «اقبل الإعلان» إلى
   * «اطلب تعديلاً» وسبب القرار يذكر أرقام الصور. */
  const [mediaMarks, setMediaMarks] = useState<Record<string, "approved" | "rejected">>({});
  const [opsCounts, setOpsCounts] = useState<OpsCounts | null>(null);
  const [categories, setCategories] = useState<MarketCategoryNode[] | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const result = await apiFetch<ReviewQueue>("/api/market/review/queue");
      setQueue(result);
      setState("ready");
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setState("forbidden");
        return;
      }
      setState("error");
    }
  }, []);

  useEffect(() => {
    if (session.authenticated) void load();
    else if (!sessionLoading) setState("forbidden");
  }, [session.authenticated, sessionLoading, load]);

  /* Q154: الأعداد التشغيلية — تُعرض كما هي بلا أي ادعاء استيفاء عتبة
   * الإطلاق (قرار المالك التشغيلي على حسابات حقيقية فقط). */
  useEffect(() => {
    if (!session.authenticated) return;
    void fetchMarketOpsCounts()
      .then(setOpsCounts)
      .catch(() => setOpsCounts(null));
    void fetchMarketMeta()
      .then(meta => setCategories(meta.categories))
      .catch(() => setCategories(null));
  }, [session.authenticated, queue]);

  /* Stage C (S13/R4-15): قرار واحد قيد التنفيذ في كل لحظة — يمنع سباق
   * قرارين متتاليين على العنصر نفسه أثناء تحديث الطابور. */
  const [pendingDecision, setPendingDecision] = useState<string | null>(null);
  const decide = async (
    kind: "profile" | "listing" | "media" | "report",
    id: string,
    action: string,
    extra?: Record<string, unknown>,
  ) => {
    const key = `${kind}:${id}:${action}`;
    if (pendingDecision !== null) return;
    setPendingDecision(key);
    const reason = reasons[`${kind}:${id}`] ?? "";
    try {
      await apiFetch(
        `/api/market/review/${kind}/${encodeURIComponent(id)}`,
        {
          method: "POST",
          body: JSON.stringify({ action, reason: reason || undefined, ...extra }),
        },
        { idempotencyKey: `review:${kind}:${id}:${action}` },
      );
      setMessage({ tone: "success", text: "سُجل القرار بفاعله وسببه." });
      await load();
      /* لوحة الإدارة (أ.4): بعد أي قرار تتحدث قائمة «بانتظارك». */
      if (embedded) onDecided?.();
    } catch (error) {
      /* أ.5: قرار على عنصر لم يعد ينتظر — رسالة الصدق وتحديث القائمة. */
      if (embedded && error instanceof ApiError && error.status === 409) onStale?.();
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "تعذر تسجيل القرار." });
    } finally {
      setPendingDecision(null);
    }
  };

  /* Q146: حفظ شجرة التصنيفات بعد تعديل محلي — تحقق الخادم من الشكل
   * (مستويان، معرفات وتسميات فريدة) ويرفض غير الصالح برسالة صادقة. */
  const saveCategories = async () => {
    if (categories === null) return;
    try {
      await putMarketCategories(categories);
      setMessage({ tone: "success", text: "حُفظت شجرة التصنيفات." });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "تعذر حفظ التصنيفات." });
    }
  };

  /* ─── أ.5 (الخطوة 4): دمج مراجعة الصور في مراجعة الإعلان ────────────────
   * الصور المعلقة للإعلان داخل بطاقته، وعلامة لكل صورة، والقرار واحد
   * (الإعلان وصوره معاً — أ.12 البند 8). */
  const listingPhotos = (listingId: string) =>
    queue === null ? [] : queue.media.filter(media => media.listing_id === listingId);
  const listingHasRejectedPhoto = (listingId: string) =>
    listingPhotos(listingId).some(media => mediaMarks[media.id] === "rejected");
  const rejectedPhotoNumbers = (listingId: string) =>
    listingPhotos(listingId)
      .map((media, index) => ({ media, number: index + 1 }))
      .filter(entry => mediaMarks[entry.media.id] === "rejected")
      .map(entry => entry.number);
  /** تعليم صورة — وعند أول رفض يُملأ سبب القرار بـ«صور لا تُقبل» مع أرقام
   * الصور (6.1 أ) إن كان حقل السبب فارغاً (كتابة المدير لا تُداس). */
  const setMediaMark = (listingId: string, mediaId: string, mark: "approved" | "rejected") => {
    setMediaMarks(current => ({ ...current, [mediaId]: mark }));
    if (mark === "rejected") {
      const key = `listing:${listingId}`;
      setReasons(current => {
        if ((current[key] ?? "").trim().length > 0) return current;
        const photos = listingPhotos(listingId);
        const thisNumber = photos.findIndex(photo => photo.id === mediaId) + 1;
        const numbers = new Set(rejectedPhotoNumbers(listingId));
        numbers.add(thisNumber);
        const sorted = [...numbers].sort((a, b) => a - b);
        return { ...current, [key]: `صور لا تُقبل — الصور: ${sorted.join("، ")}` };
      });
    }
  };
  /** قرار الإعلان مع علامات صوره في معاملة واحدة (أ.5/أ.12.8). */
  const decideListingWithMedia = (listingId: string, action: "approve" | "changes_requested") => {
    const marks = listingPhotos(listingId).map(media => ({
      id: media.id,
      action: mediaMarks[media.id] === "rejected" ? "reject" : "approve",
    }));
    const extra: Record<string, unknown> = { media: marks };
    if (action === "approve") {
      if (verificationCalls[`listing:${listingId}`] === true) {
        extra.verificationCall = { done: true };
      }
    } else {
      /* سبب طلب التعديل المحوّل من رفض صورة: يذكر أرقام الصور (6.1 أ). */
      const current = (reasons[`listing:${listingId}`] ?? "").trim();
      if (current.length > 0) extra.reason = current;
      else {
        const numbers = rejectedPhotoNumbers(listingId);
        if (numbers.length > 0) extra.reason = `صور لا تُقبل — الصور: ${numbers.join("، ")}`;
      }
    }
    return decide("listing", listingId, action, extra);
  };

  /* S12/F-15 (Stage C — أمر المالك 2026-11-14): تعذّر التحقق حالة مستقلة
   * — انقطاع الشبكة لا يُعرض كأنه «لا تملك الصلاحية» أبدًا. */
  if (!sessionLoading && sessionFailed) {
    return (
      <section className="micro-page">
        <div className="micro-page-heading">
          <h1>مراجعة السوق</h1>
        </div>
        <EmptyState
          title="تعذر التحقق من جلستك الآن"
          description="انقطاع الشبكة لا يعني أنك فقدت الصلاحية. تحقق من اتصالك ثم أعد المحاولة."
          action={
            <Button action="secondary" onClick={() => void refresh()}>
              إعادة المحاولة
            </Button>
          }
        />
      </section>
    );
  }
  if (!sessionLoading && !session.authenticated) {
    return (
      <section className="micro-page">
        <div className="micro-page-heading">
          <h1>مراجعة السوق</h1>
        </div>
        <EmptyState
          title="تسجيل الدخول مطلوب"
          description="أدوات المراجعة للجهة المخولة فقط."
          action={
            <Button
              action="secondary"
              onClick={() => signIn(embedded ? "/admin/market/review" : "/market/review")}
            >
              الدخول عبر Google
            </Button>
          }
        />
      </section>
    );
  }

  /* أ.3/الخطوة 4: تركيز عنصر واحد من «بانتظارك» — الإعلان في مراجعته
   * (بصوره داخله — أ.5)، أو صور إعلان منشور (الفارغة = الصور غير
   * المرفقة بإعلان منشور — المقطع كله)، أو بلاغات إعلان واحد. */
  const focusListing = focus?.kind === "listing" ? focus.id : null;
  const focusMediaListing = focus?.kind === "media" ? (focus.id === "" ? null : focus.id) : null;
  const focusReportListing = focus?.kind === "report" ? focus.id : null;
  const focused = focus !== null;

  return (
    <section className="micro-page micro-review-page" data-testid="market-review-page">
      {!embedded ? (
        <button className="micro-back-button" type="button" onClick={() => navigate("/market")}>
          <ArrowRight aria-hidden="true" /> السوق
        </button>
      ) : null}
      <div className="micro-page-heading">
        <h1>مراجعة السوق</h1>
        <p>قرارات إدارية موثقة — النشر يمر ببوابة اكتمال قبول كل الأجزاء، وأول إعلان معه اتصال التحقق.</p>
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {state === "loading" ? (
        <p className="micro-route-loading" role="status">
          جارٍ تحميل طابور المراجعة…
        </p>
      ) : null}
      {state === "forbidden" ? (
        <EmptyState title="لا تملك صلاحية المراجعة" description="هذه الأدوات للجهة المخولة فقط." />
      ) : null}
      {state === "error" ? (
        <EmptyState
          title="تعذر تحميل الطابور"
          description="أعد المحاولة."
          action={
            <Button action="secondary" onClick={() => void load()}>
              إعادة المحاولة
            </Button>
          }
        />
      ) : null}

      {state === "ready" && queue ? (
        <>
          {/* Q154: أعداد تشغيلية بسيطة — مصادرها صريحة ولا تدّعي جاهزية
           * إطلاق أبدًا؛ عتبة الإطلاق قرار مالك على حسابات حقيقية. (تُخفى
           * في وضع التركيز: جانب التفاصيل سطح قرار لا لوحة أرقام.) */}
          {opsCounts !== null && !focused ? (
            <section data-testid="market-ops-counts">
              <h2>أرقام تشغيلية</h2>
              <p className="micro-review-item__meta">
                موردون محسوبون بالقاعدة الكاملة: {opsCounts.activeSuppliers} · سائقون معتمدون:{" "}
                {opsCounts.activeDrivers} · حجوزات الأسبوع: {opsCounts.weeklyBookings} — عتبة الإطلاق (
                {opsCounts.launchThreshold.suppliers} موردين و{opsCounts.launchThreshold.drivers} سائقين على{" "}
                {opsCounts.launchThreshold.governorates} محافظة) قرار مالك على حسابات حقيقية، لا تُستوفى من
                بيانات اصطناعية.
              </p>
            </section>
          ) : null}

          {/* الموجة 2 (Q4/Q28): لا مراجعة ملفات — هؤلاء الموردون الفعّالون/
           الموقوفون للإيقاف/الرفع الإداري فقط، بقرار مسبب دوما. (وتُخفى
           اللوحة كلها في وضع التركيز — أ.3/الخطوة 4: سطح قرار لا لوحة.) */}
          {!focused ? (
            <section>
              <h2>الموردون</h2>
              <p className="micro-review-queue-empty">لا مراجعة للملفات — التفعيل بإكمال الملف والشروط.</p>
              {queue.profiles.map(profile => {
                const work = JSON.parse(profile.work_copy_json) as {
                  displayName?: string;
                  governorate?: string;
                };
                return (
                  <article
                    key={profile.id}
                    className="micro-review-item"
                    data-testid={`supplier-${profile.id}`}
                  >
                    <strong>{work.displayName ?? "مورد بلا اسم"}</strong>
                    <p className="micro-review-item__meta">
                      {work.governorate ?? "—"} · {profile.status === "suspended" ? "موقوف" : "فعّال"}
                    </p>
                    {/* أ.14 قرار 3 (لوحة الإدارة — D-009): السبب إلزامي في
                     * الإيقاف والرفع معاً — الزران مقفولان حتى يُكتب. */}
                    <Field label="سبب القرار (إلزامي)">
                      <input
                        value={reasons[`profile:${profile.id}`] ?? ""}
                        onChange={event =>
                          setReasons(current => ({
                            ...current,
                            [`profile:${profile.id}`]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <div className="micro-review-item__actions">
                      {profile.status !== "suspended" ? (
                        <Button
                          action="destructive"
                          disabled={
                            pendingDecision !== null ||
                            (reasons[`profile:${profile.id}`] ?? "").trim().length === 0
                          }
                          onClick={() => void decide("profile", profile.id, "suspend")}
                        >
                          إيقاف المورد
                        </Button>
                      ) : (
                        <Button
                          action="save"
                          disabled={
                            pendingDecision !== null ||
                            (reasons[`profile:${profile.id}`] ?? "").trim().length === 0
                          }
                          onClick={() => void decide("profile", profile.id, "unsuspend")}
                        >
                          رفع الإيقاف
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          ) : null}

          <section data-testid="market-review-listings">
            <h2>الإعلانات</h2>
            {/* الخطوة 5 (أ.6): تركيز إعلان ليس قيد المراجعة من
             * البحث وصفحة الشخص — معرض القراءة مع إجراءي إيقافه وإعادته؛ وما يستمر قيد
             * المراجعة يُعرض في بطاقته القائمة أسفله. */}
            {focusListing !== null && !queue.listings.some(listing => listing.id === focusListing) ? (
              <AdminListingReadView listingId={focusListing} />
            ) : null}
            {focusListing === null && queue.listings.length === 0 ? (
              <p className="micro-review-queue-empty">لا إعلانات معلقة.</p>
            ) : null}
            {queue.listings
              .filter(listing => focusListing === null || listing.id === focusListing)
              .map(listing => {
                /* Stage C (S13/R1-9): المحتوى الكامل قبل قرار البوابة — كان
                 * المراجع يقبل/يرفض من العنوان وحده؛ النسخة العاملة تُعرض
                 * كاملة. */
                const work = JSON.parse(listing.work_copy_json) as {
                  title?: string;
                  category?: string;
                  governorate?: string;
                  description?: string;
                  pricing?: { mode?: string; priceMicroJod?: string | null };
                  quantity?: { unit?: string; minQuantityMilli?: string };
                  contactType?: string;
                  contactValue?: string;
                };
                return (
                  <article key={listing.id} className="micro-review-item">
                    <strong>{listing.title}</strong>
                    <dl className="micro-review-item__meta" data-testid={`listing-work-${listing.id}`}>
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
                          {work.pricing?.mode === "quote_required" ? (
                            "يحتاج تسعيرًا"
                          ) : work.pricing?.mode === "tiered" ? (
                            "حسب الكمية"
                          ) : work.pricing?.priceMicroJod != null ? (
                            <>
                              <bdi dir="ltr">
                                {`${(BigInt(work.pricing.priceMicroJod) / 1_000_000n).toString()}.${(
                                  BigInt(work.pricing.priceMicroJod) % 1_000_000n
                                )
                                  .toString()
                                  .padStart(6, "0")
                                  .slice(0, 3)}`}
                              </bdi>{" "}
                              د.أ
                            </>
                          ) : (
                            "—"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>الحد الأدنى</dt>
                        <dd>
                          {work.quantity?.minQuantityMilli != null ? (
                            <>
                              <bdi dir="ltr">
                                {(() => {
                                  const value = BigInt(work.quantity.minQuantityMilli);
                                  const whole = value / 1000n;
                                  const fraction = value % 1000n;
                                  return fraction === 0n
                                    ? whole.toString()
                                    : `${whole.toString()}.${fraction.toString().padStart(3, "0")}`;
                                })()}
                              </bdi>{" "}
                              {work.quantity?.unit ?? ""}
                            </>
                          ) : (
                            "—"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>التواصل</dt>
                        <dd>
                          {work.contactValue != null ? (
                            <>
                              {work.contactType === "whatsapp" ? "واتساب: " : "هاتف: "}
                              <bdi dir="ltr">{work.contactValue}</bdi>
                            </>
                          ) : (
                            "—"
                          )}
                        </dd>
                      </div>
                    </dl>
                    <p className="micro-review-item__meta">{work.description ?? ""}</p>
                    <p className="micro-review-item__meta">
                      {LISTING_STATUS_LABELS[listing.status] ?? listing.status}
                      {listing.revision_status !== "none"
                        ? ` · ${REVISION_STATUS_LABELS[listing.revision_status] ?? listing.revision_status}`
                        : ""}
                    </p>
                    <Field label="سبب القرار">
                      <input
                        data-testid={`listing-reason-${listing.id}`}
                        value={reasons[`listing:${listing.id}`] ?? ""}
                        onChange={event =>
                          setReasons(current => ({
                            ...current,
                            [`listing:${listing.id}`]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    {/* أ.5 (الخطوة 4 — الجزء 15 البند 1): الصور المعلقة داخل
                     * مراجعة الإعلان — علامة «مقبولة» أو «مرفوضة» لكل صورة
                     * والكل «مقبولة» افتراضياً؛ ورفض صورة يحوّل «اقبل الإعلان»
                     * إلى «اطلب تعديلاً» وسبب القرار يذكر أرقام الصور. */}
                    {listingPhotos(listing.id).length > 0 ? (
                      <div className="micro-review-media" data-testid={`listing-photos-${listing.id}`}>
                        <p className="micro-review-item__meta">صور الإعلان — علّم كل صورة:</p>
                        <div className="micro-review-media-grid">
                          {listingPhotos(listing.id).map((media, photoIndex) => {
                            const rejected = mediaMarks[media.id] === "rejected";
                            return (
                              <div
                                key={media.id}
                                className="micro-review-media-card"
                                data-rejected={rejected}
                              >
                                <img
                                  src={`/api/media/${media.id}`}
                                  alt={`صورة ${photoIndex + 1}`}
                                  className="micro-review-image"
                                />
                                <div className="micro-review-media-marks">
                                  <button
                                    type="button"
                                    className="micro-review-media-mark"
                                    data-active={!rejected ? "true" : "false"}
                                    data-testid={`media-mark-approve-${media.id}`}
                                    onClick={() => setMediaMark(listing.id, media.id, "approved")}
                                  >
                                    مقبولة
                                  </button>
                                  <button
                                    type="button"
                                    className="micro-review-media-mark micro-review-media-mark--reject"
                                    data-active={rejected ? "true" : "false"}
                                    data-testid={`media-mark-reject-${media.id}`}
                                    onClick={() => setMediaMark(listing.id, media.id, "rejected")}
                                  >
                                    مرفوضة
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    {/* ب-قواعد: اتصال التحقق يسجل مع قبول أول إعلان للمورد —
                     * لو كان أول إعلان ولم يُسجل، يرفض الخادم برسالة صادقة. */}
                    <label>
                      <input
                        type="checkbox"
                        checked={verificationCalls[`listing:${listing.id}`] === true}
                        onChange={event =>
                          setVerificationCalls(current => ({
                            ...current,
                            [`listing:${listing.id}`]: event.target.checked,
                          }))
                        }
                      />
                      أجريت اتصال التحقق مع المورد (إلزامي لقبول أول إعلان)
                    </label>
                    <div className="micro-review-item__actions">
                      {/* أ.5: مع رفض صورة واحدة أو أكثر يتحول «اقبل الإعلان»
                       * تلقائياً إلى «اطلب تعديلاً»، والسبب يُملأ بـ«صور لا
                       * تُقبل» مع أرقام الصور — القرار واحد في معاملة واحدة. */}
                      {listingHasRejectedPhoto(listing.id) ? (
                        <Button
                          action="save"
                          disabled={pendingDecision !== null}
                          data-testid={`listing-request-changes-${listing.id}`}
                          onClick={() => void decideListingWithMedia(listing.id, "changes_requested")}
                        >
                          طلب تعديل
                        </Button>
                      ) : (
                        <Button
                          action="save"
                          disabled={pendingDecision !== null}
                          data-testid={`listing-approve-${listing.id}`}
                          onClick={() => void decideListingWithMedia(listing.id, "approve")}
                        >
                          قبول المحتوى
                        </Button>
                      )}
                      <Button
                        action="outline"
                        disabled={pendingDecision !== null}
                        onClick={() => void decide("listing", listing.id, "changes_requested")}
                      >
                        طلب تعديل
                      </Button>
                      <Button
                        action="destructive"
                        disabled={pendingDecision !== null}
                        onClick={() => void decide("listing", listing.id, "reject")}
                      >
                        رفض
                      </Button>
                    </div>
                  </article>
                );
              })}
          </section>

          {/* Q146: شاشة إدارة التصنيفات — إضافة/إزالة رئيسي وفرعي وتعديل
           * التسمية؛ الحفظ يمر بتحقق الخادم للشكل الكامل. (وتُخفى في وضع
           * التركيز: أداة إدارة لا سطح قرار.) */}
          {categories !== null && !focused ? (
            <section data-testid="market-categories-admin">
              <h2>إدارة التصنيفات</h2>
              {categories.map((main, mainIndex) => (
                <article key={main.id} className="micro-review-item">
                  <label>
                    تصنيف رئيسي
                    <input
                      value={main.label}
                      onChange={event =>
                        setCategories(current =>
                          current!.map((entry, position) =>
                            position === mainIndex ? { ...entry, label: event.target.value } : entry,
                          ),
                        )
                      }
                    />
                  </label>
                  <ul>
                    {main.sub.map((sub, subIndex) => (
                      <li key={sub.id}>
                        <label>
                          فرعي
                          <input
                            value={sub.label}
                            onChange={event =>
                              setCategories(current =>
                                current!.map((entry, position) =>
                                  position === mainIndex
                                    ? {
                                        ...entry,
                                        sub: entry.sub.map((subEntry, subPosition) =>
                                          subPosition === subIndex
                                            ? { ...subEntry, label: event.target.value }
                                            : subEntry,
                                        ),
                                      }
                                    : entry,
                                ),
                              )
                            }
                          />
                        </label>
                        <Button
                          action="quiet"
                          onClick={() =>
                            setCategories(current =>
                              current!.map((entry, position) =>
                                position === mainIndex
                                  ? {
                                      ...entry,
                                      sub: entry.sub.filter((_, subPosition) => subPosition !== subIndex),
                                    }
                                  : entry,
                              ),
                            )
                          }
                        >
                          حذف الفرعي
                        </Button>
                      </li>
                    ))}
                  </ul>
                  <div className="micro-review-item__actions">
                    <Button
                      action="outline"
                      onClick={() =>
                        setCategories(current =>
                          current!.map((entry, position) =>
                            position === mainIndex
                              ? {
                                  ...entry,
                                  sub: [
                                    ...entry.sub,
                                    {
                                      id: `${main.id}-sub${entry.sub.length + 1}-${Date.now().toString(36)}`,
                                      label: "",
                                    },
                                  ],
                                }
                              : entry,
                          ),
                        )
                      }
                    >
                      إضافة فرعي
                    </Button>
                    <Button
                      action="quiet"
                      onClick={() =>
                        setCategories(current => current!.filter((_, position) => position !== mainIndex))
                      }
                    >
                      حذف الرئيسي
                    </Button>
                  </div>
                </article>
              ))}
              <div className="micro-review-item__actions">
                <Button
                  action="outline"
                  onClick={() =>
                    setCategories(current => [
                      ...(current ?? []),
                      { id: `main-${Date.now().toString(36)}`, label: "", sub: [] },
                    ])
                  }
                >
                  إضافة تصنيف رئيسي
                </Button>
                <Button action="save" onClick={() => void saveCategories()}>
                  حفظ شجرة التصنيفات
                </Button>
              </div>
            </section>
          ) : null}

          {/* طابور الصور المنفصل — للصور المضافة إلى إعلان منشور فقط
           * (أ.5: صور الإعلان قيد المراجعة داخل مراجعته أعلاه — تُستثنى
           * هنا فلا سطح قرار مزدوج لعنصر واحد). في وضع تركيز الصور تُعرض
           * صور الإعلان المعني وحدها. */}
          {focusListing === null && focusReportListing === null ? (
            <section data-testid="market-review-media">
              <h2>الصور</h2>
              {queue.media.length === 0 ? <p className="micro-review-queue-empty">لا صور معلقة.</p> : null}
              {queue.media
                .filter(media => focusMediaListing === null || media.listing_id === focusMediaListing)
                .filter(media => !queue.listings.some(listing => listing.id === media.listing_id))
                .map(media => (
                  <article key={media.id} className="micro-review-item">
                    <div className="micro-review-item__meta">
                      <img src={`/api/media/${media.id}`} alt="صورة مراجعة" className="micro-review-image" />
                    </div>
                    {/* أ.14 قرار 3 (لوحة الإدارة — D-009): سبب رفض الصورة إلزامي
                     * (3-300) — الحقل في الموضع نفسه وزر الرفض مقفول دونه. */}
                    <Field label="سبب رفض الصورة (إلزامي للرفض)">
                      <input
                        data-testid={`media-reason-${media.id}`}
                        value={reasons[`media:${media.id}`] ?? ""}
                        maxLength={300}
                        onChange={event =>
                          setReasons(current => ({ ...current, [`media:${media.id}`]: event.target.value }))
                        }
                      />
                    </Field>
                    <div className="micro-review-item__actions">
                      <Button action="save" onClick={() => void decide("media", media.id, "approve")}>
                        قبول الصورة
                      </Button>
                      <Button
                        action="destructive"
                        disabled={(reasons[`media:${media.id}`] ?? "").trim().length < 3}
                        onClick={() => void decide("media", media.id, "reject")}
                      >
                        رفض الصورة
                      </Button>
                    </div>
                  </article>
                ))}
            </section>
          ) : null}

          {/* البلاغات — وفي وضع تركيز بلاغ تُعرض بلاغات الإعلان المعني وحدها. */}
          {focusListing === null && focusMediaListing === null ? (
            <section data-testid="market-review-reports">
              <h2>البلاغات</h2>
              {queue.reports.length === 0 ? (
                <p className="micro-review-queue-empty">لا بلاغات مفتوحة.</p>
              ) : null}
              {queue.reports
                .filter(report => focusReportListing === null || report.object_id === focusReportListing)
                .map(report => (
                  <article key={report.id} className="micro-review-item">
                    <strong>بلاغ</strong>
                    <p className="micro-review-item__meta">
                      {REPORT_REASON_LABELS[report.reason] ?? report.reason}
                      {report.details ? ` — ${report.details}` : ""}
                    </p>
                  </article>
                ))}
            </section>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
