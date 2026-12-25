/**
 * O-04/V-02 «ملف السائق» (خطة التسليم 3ب — المواصفة §8/O-04 و§7/V-02):
 * الصورة والاسم والرقم والسمعة (صفر صادق حتى 3د) والاتصال (للمسجل فقط —
 * الهاتف لا يُرسل للهاتف أصلاً)، والخطوط الثابتة والمحافظات والأسعار
 * واليوم الكامل، وزر «احجز توصيلاً»، وحالات غير المتاح/الإيقاف
 * الاستقبال، وزر مشاركة الملف ‎/d/{رقم} (6.2 — SYS-94: نص ظاهر بدل
 * سهم ↗ المجرد). §0.1: المنطق الآن والشكل لاحقاً.
 */
import { useEffect, useState } from "react";
import { LoadingState } from "@/components/primitives";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { shareDriverProfile } from "@/application/delivery";
import { deliveryMoneyText } from "@/components/delivery/Money";
import { fetchDriverEntry, fetchDriverProfile } from "@/application/delivery";
import { fetchDeliveryV2Projects } from "@/application/delivery";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";
import type { DeliveryV2DriverPublicProfile as DriverPublicProfile } from "@/application/delivery";

/**
 * V-02 الرابط المشارك «شارك ملفي» — /d/{رقم السائق} (المواصفة §7 ر-ز1):
 * حلّ الرقم عبر الخادم (fetchDriverEntry) ثم اعرض الملف نفسه؛ الرقم غير
 * الصالح أو غير الموجود يظهر حالة «لم نجد هذا السائق» الصادقة.
 */
export function SharedDriverEntryPage({ driverNo }: { driverNo?: string }) {
  const [, navigate] = useLocation();
  const [driverProfileId, setDriverProfileId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const no = Number(driverNo ?? window.location.pathname.split("/d/")[1] ?? "");
    if (!Number.isInteger(no) || no <= 0) {
      setFailed(true);
      return;
    }
    fetchDriverEntry(no)
      .then(body => setDriverProfileId(body.profile.driverProfileId))
      .catch(() => setFailed(true));
  }, [driverNo]);
  if (failed) {
    return (
      <section className="micro-dl-page" data-testid="v02-notfound">
        <EmptyState
          title={t("v02.not_found")}
          action={<Button onClick={() => navigate("/v2/directory")}>{t("v02.show_drivers")}</Button>}
        />
      </section>
    );
  }
  if (driverProfileId === null) return null;
  return <DriverPublicProfilePage driverProfileId={driverProfileId} />;
}

export function DriverPublicProfilePage({ driverProfileId }: { driverProfileId?: string }) {
  const [, navigate] = useLocation();
  /* أمر ما قبل الإطلاق 3.2 (SYS-10): مشروع الرحلة الصريح إن وصل من
   * الدليل — يُفضل على الأول ويصاحب زر الحجز. */
  const projectParam = new URLSearchParams(useSearch()).get("project") ?? "";
  const [phase, setPhase] = useState<"loading" | "error" | "ready" | "notfound">("loading");
  const [profile, setProfile] = useState<DriverPublicProfile | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  /* 6.2 (SYS-94): تأكيد النسخ الاحتياطي أو الفشل الصادق لمشاركة الملف. */
  const [shareNote, setShareNote] = useState<"copied" | "failed" | null>(null);
  /* المرحلة 1 (M-01 — أمر 25/12/2026): حالة الدخول من الخطاف القشري بدل
   * fetchSession المباشر — فشل الفحص يُميّز عن الخروج، وفشل قراءة المشاريع
   * لم يعد يكتب authed=false (كان يُظهر الداخل زائراً). */
  const { session, failed, refresh } = useNetworkSession();
  const authed = session.authenticated === true;

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(projects => {
        /* أمر ما قبل الإطلاق 3.2: المشروع الواصل عبر الرحلة إن كان لمتصل
         * التطبيق فعلًا، وإلا الأول كما كان. */
        const fromUrl = projectParam.length > 0 ? projects.find(p => p.id === projectParam) : undefined;
        setProjectId(fromUrl !== undefined ? fromUrl.id : projects.length > 0 ? projects[0].id : null);
      })
      .catch(() => {
        /* M-01: فشل المشاريع لا يمس حالة الدخول — الملف العام يبقى بلا
         * سياق مشروع كما كان مسار الزائر المرفوض. */
        setProjectId(null);
      });
  }, [projectParam]);

  useEffect(() => {
    setPhase("loading");
    const load =
      driverProfileId !== undefined && driverProfileId.length > 0
        ? fetchDriverProfile(driverProfileId, projectId)
        : fetchDriverProfile(window.location.pathname.split("/driver/")[1] ?? "", projectId);
    load
      .then(body => {
        setProfile(body.profile);
        setPhase("ready");
      })
      .catch(() => setPhase("notfound"));
  }, [driverProfileId, projectId]);

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فشل فحص الجلسة ليس «زائراً» — شاشة
   * الاتصال قبل أي استخدام لـauthenticated (بلا جلسة معروفة فقط). */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }

  /* 6.6 (SYS-46): مكوّن التحميل الواحد — role=status ونص ظاهر (كان null). */
  if (phase === "loading")
    return <LoadingState label={t("v2.loading")} data-testid="v2-public-profile-loading" />;
  if (phase === "notfound") {
    return (
      <section className="micro-dl-page" data-testid="v02-notfound">
        <EmptyState
          title={t("v02.not_found")}
          action={<Button onClick={() => navigate("/v2/directory")}>{t("v02.show_drivers")}</Button>}
        />
      </section>
    );
  }
  if (phase === "error" || profile === null) {
    return (
      <section className="micro-dl-page">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={() => location.reload()}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }

  if (profile.availability === "unavailable") {
    return (
      <section className="micro-dl-page" data-testid="v02-unavailable">
        <p className="micro-dl-card-name">{profile.displayName ?? "—"}</p>
        <EmptyState
          title={t("v02.unavailable")}
          action={<Button onClick={() => navigate("/v2/directory")}>{t("v02.show_others")}</Button>}
        />
      </section>
    );
  }

  const book = () => {
    if (projectId === null) {
      navigate(`/v2/quick-project?driver=${profile.driverProfileId}`);
      return;
    }
    navigate(`/v2/booking/new?driver=${profile.driverProfileId}&project=${projectId}`);
  };

  return (
    <section className="micro-dl-page" data-testid="o04-profile">
      {profile.availability === "paused" ? (
        <Notice tone="info" data-testid="o04-paused">
          {tf("o04.paused_banner", { السائق: profile.displayName ?? "" })}
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title" data-testid="o04-name">
        {profile.displayName ?? "—"}
      </h1>
      <p className="micro-dl-body" data-testid="o04-no">
        {tf("o04.driver_no", { رقم: String(profile.driverNo ?? "") })}
        {profile.homeGovernorate !== null
          ? ` · ${tf("o04.from_area", { المنطقة: profile.homeArea ?? "", المحافظة: profile.homeGovernorate })}`
          : ""}
      </p>
      <section aria-label={t("o04.reputation")}>
        <h2 className="micro-dl-section-title">{t("o04.reputation")}</h2>
        {/* 3د — 2.2.9: كتلة السمعة الكاملة من الخادم (المعدّل نجمة واحدة
            ورقم لا خمس نجوم)، و«سائق جديد» دون 3 تقييمات. */}
        {profile.reputation !== null ? (
          <div data-testid="o04-reputation">
            {profile.reputation.isNew ? (
              <p className="micro-dl-body" data-testid="o04-rep-new">
                {t("rep.new_driver")} — {t("rep.not_enough")}
              </p>
            ) : (
              <p className="micro-dl-body" data-testid="o04-rep-avg">
                ★ {profile.reputation.averageText} ·{" "}
                {tf("rep.ratings_count", {
                  N: String(profile.reputation.ratingCount),
                  M: String(profile.reputation.projectCount),
                })}
              </p>
            )}
            <p className="micro-dl-body" data-testid="o04-rep-metrics">
              {profile.reputation.completedCount === 0
                ? t("rep.no_deliveries")
                : tf("rep.completed_of", {
                    X: String(profile.reputation.completedCount),
                    Y: String(profile.reputation.confirmedEverCount),
                  })}{" "}
              · {tf("rep.deliveries", { N: String(profile.reputation.completedCount) })} ·{" "}
              {tf("rep.since", { الشهر: profile.reputation.driverSinceMonth })}
            </p>
          </div>
        ) : (
          <p className="micro-dl-body" data-testid="o04-reputation">
            {t("o04.rating_zero")} · {t("o04.deliveries_zero")}
          </p>
        )}
      </section>
      <section aria-label={t("o04.phone_label")}>
        <h2 className="micro-dl-section-title">{t("o04.phone_label")}</h2>
        {authed && profile.phone !== null ? (
          <p className="micro-dl-body" data-testid="o04-phone">
            <a href={`tel:${profile.phone}`}>{t("o04.call")}</a> ·{" "}
            <a href={`https://wa.me/${profile.phone}`}>{t("o04.whatsapp")}</a>
          </p>
        ) : (
          <p className="micro-dl-body" data-testid="v02-phone-gate">
            <a href="/v2/directory/login">{t("v02.login_to_see")}</a>
          </p>
        )}
      </section>
      <section aria-label={t("o04.lines_title")}>
        <h2 className="micro-dl-section-title">{t("o04.lines_title")}</h2>
        {profile.routes.length === 0 ? (
          <p className="micro-dl-body">{t("o04.no_lines")}</p>
        ) : (
          <ul data-testid="o04-lines">
            {profile.routes.map(route => (
              <li key={route.id} className="micro-dl-row">
                <span>
                  {route.fromGovernorate} ← {route.toGovernorates.join("، ")}
                </span>
                <span>
                  {" "}
                  · {t("o04.pickup")} {route.pickupTime}
                  {route.pausedWeek ? ` · ${t("o04.week_paused")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={t("o04.serves_title")}>
        <h2 className="micro-dl-section-title">{t("o04.serves_title")}</h2>
        <p className="micro-dl-body" data-testid="o04-serves">
          {profile.servingGovernorates.join(" · ") || "—"}
        </p>
      </section>
      <section aria-label={t("o04.prices_title")}>
        <h2 className="micro-dl-section-title">{t("o04.prices_title")}</h2>
        {profile.prices.length === 0 ? (
          <p className="micro-dl-body">{t("o04.prices_note")}</p>
        ) : (
          <ul data-testid="o04-prices">
            {profile.prices.map(price => (
              <li key={`${price.fromGovernorate}-${price.toGovernorate}`} className="micro-dl-row">
                {price.fromGovernorate === price.toGovernorate
                  ? tf("o04.inside", { المحافظة: price.fromGovernorate })
                  : `${price.fromGovernorate} ← ${price.toGovernorate}`}
                {" — "}
                {deliveryMoneyText(price.priceMinor, "detailed")}
              </li>
            ))}
          </ul>
        )}
        <p className="micro-dl-body">{t("o04.prices_note")}</p>
      </section>
      {profile.fullDayEnabled ? (
        <section aria-label={t("o04.full_day_title")}>
          <h2 className="micro-dl-section-title">{t("o04.full_day_title")}</h2>
          <p className="micro-dl-body" data-testid="o04-fullday">
            {t("o04.accepts_full_day")} · {deliveryMoneyText(profile.fullDayPriceMinor, "detailed")}{" "}
            {t("o04.per_day")}
          </p>
        </section>
      ) : null}
      {authed && projectId !== null ? (
        profile.availability === "available" ? (
          <Button block data-testid="o04-book" onClick={book}>
            {t("o04.book")}
          </Button>
        ) : (
          <Button block disabled data-testid="o04-book-paused">
            {t("o04.paused_button")}
          </Button>
        )
      ) : (
        <Button block data-testid="v02-book-guest" onClick={() => navigate("/v2/directory/login")}>
          {t("o04.book")}
        </Button>
      )}
      {/* 6.2 (SYS-94): زر مشاركة بنص ظاهر «شارك ملفك» بدل رمز الاتجاه
       * المجرد — مشاركة الجهاز لرابط الملف مع نسخ احتياطي وتأكيد صادق. */}
      <Button
        block
        action="secondary"
        data-testid="o04-share"
        onClick={() => {
          setShareNote(null);
          void shareDriverProfile({
            driverNo: profile.driverNo ?? 0,
            title: t("profile.share_sheet_title"),
          }).then(outcome => {
            if (outcome === "copied") setShareNote("copied");
            else if (outcome === "failed") setShareNote("failed");
          });
        }}
      >
        {t("o04.share")}
      </Button>
      {shareNote === "copied" ? <Notice tone="success">{t("profile.share_copied")}</Notice> : null}
      {shareNote === "failed" ? <Notice tone="error">{t("profile.share_failed")}</Notice> : null}
    </section>
  );
}

export default DriverPublicProfilePage;
