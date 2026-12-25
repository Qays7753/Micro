/**
 * O-01/V-01 «دليل السائقين» (خطة التسليم 3ب — المواصفة §8/O-01 و§7/V-01):
 * شبكة البطاقات بالفلاتر الخمسة ومستويات الترتيب وسطر النتيجة وحالات
 * الفراغ وشريط الزائر وحالة إيقاف المشروع (O-16) ووضع الاختيار
 * («أرسل لسائق آخر»/«لسائق آخر»). §0.1: المنطق الآن — البطاقة تفتح الملف.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import {
  DELIVERY_GOVERNORATES,
  fetchDirectory,
  sendRouteRequest,
  toggleDirectoryFavorite,
  type DeliveryV2DirectoryCard as DirectoryCard,
  type DeliveryV2DirectoryResult as DirectoryResult,
} from "@/application/delivery";
import { fetchDeliveryV2Projects } from "@/application/delivery";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState } from "@/components/network/ConnectionFailedState";

/* 4ج (الجزء 15 «النصوص»، 09/12/2026): قائمة المحافظات المغلقة لم تعد
 * تُكرر هنا — تُستورد من موضع إعلانها الوحيد DELIVERY_GOVERNORATES
 * (deliveryDriverV2Service — مرآة JORDAN_GOVERNORATES الخادمية، ملحق
 * م.2) كما يشترط حارس النص الحرفي. */
const GOVS: readonly string[] = DELIVERY_GOVERNORATES;
const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
const VEHICLES = ["motorcycle", "sedan", "suv", "small_van", "pickup", "large_van", "small_truck"];

function levelKey(l: string): DeliveryStringKey {
  switch (l) {
    case "line_that_day":
    case "line_day":
      return "o01.level_line_that_day";
    case "line_other_day":
      return "o01.level_line_other_day";
    case "covers_route":
      return "o01.level_covers_route";
    default:
      return "o01.level_other";
  }
}

/** ترويسة المستوى: «خط {اليوم}» يُعوّض يوم الفلتر النشط (المستويان
 * line_that_day وline_day لا يظهران من الخادم إلا وفلتر اليوم قائم). */
function levelTitle(l: string, day: string | null): string {
  const key = levelKey(l);
  if (l === "line_that_day" || l === "line_day") {
    return tf(key, { اليوم: day === null ? "" : t(`day.${day}` as DeliveryStringKey) });
  }
  return tf(key, {});
}

export function DeliveryDirectoryPage() {
  const [, navigate] = useLocation();
  /* أمر ما قبل الإطلاق 3.2 (SYS-10): مشروع الرحلة الصريح إن وصل من
   * المنتقي أو ملف السائق — يُفضل على الأول ويصاحب فتح الملف. */
  const projectParam = new URLSearchParams(useSearch()).get("project") ?? "";
  /* المرحلة 1 (M-01 — أمر 25/12/2026): حالة الدخول من الخطاف القشري بدل
   * fetchSession المباشر — فشل الفحص يُميّز عن الخروج ولا يُسقط فحص الجلسة
   * مع فشل قراءة المشاريع؛ null أثناء الفحص كما كان الدلال الثلاثي القديم
   * (لا وميض شريط الزائر). */
  const { session, loading: sessionLoading, failed, refresh } = useNetworkSession();
  const authed = sessionLoading ? null : session.authenticated === true;
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [result, setResult] = useState<DirectoryResult | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<string | null>(null);
  const [favorites, setFavorites] = useState(false);
  /* 4أ — O-03: ورقة «أريد سائقاً لهذا الطريق» وسطر النتيجة/التكرار. */
  const [routeSheetOpen, setRouteSheetOpen] = useState(false);
  const [routeSent, setRouteSent] = useState<null | { duplicate: boolean }>(null);

  useEffect(() => {
    fetchDeliveryV2Projects()
      .then(projects => {
        /* أمر ما قبل الإطلاق 3.2: المشروع الواصل عبر الرحلة إن كان لمتصل
         * التطبيق فعلًا، وإلا الأول كما كان. */
        const fromUrl = projectParam.length > 0 ? projects.find(p => p.id === projectParam) : undefined;
        setProjectId(fromUrl !== undefined ? fromUrl.id : projects.length > 0 ? projects[0].id : null);
      })
      .catch(() => {
        /* M-01: فشل المشاريع لا يمس حالة الدخول أبداً (كان يكتب
         * authed=false فيُظهر الداخل كزائر) — الدليل العام يبقى بلا
         * سياق مشروع كما كان مسار الزائر المرفوض (401). */
        setProjectId(null);
      });
  }, [projectParam]);

  const load = useCallback(() => {
    setPhase("loading");
    fetchDirectory({ from, to, day, vehicle, favorites: favorites && authed === true, projectId })
      .then(r => {
        setResult(r);
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, [from, to, day, vehicle, favorites, authed, projectId]);

  useEffect(() => {
    load();
  }, [load]);

  const chips = useMemo(
    () => [
      {
        key: "from",
        value: from,
        set: setFrom,
        any: "o01.filter_from",
        title: "o02.from_title",
        options: GOVS,
        labelOf: (g: string) => g,
      },
      {
        key: "to",
        value: to,
        set: setTo,
        any: "o01.filter_to",
        title: "o02.to_title",
        options: GOVS,
        labelOf: (g: string) => g,
      },
      {
        key: "day",
        value: day,
        set: setDay,
        any: "o01.filter_day",
        title: "o02.day_title",
        options: DAYS,
        labelOf: (d: string) => t(`day.${d}` as DeliveryStringKey),
      },
      {
        key: "vehicle",
        value: vehicle,
        set: setVehicle,
        any: "o01.filter_vehicle",
        title: "o02.vehicle_title",
        options: VEHICLES,
        labelOf: (v: string) => t(`vehicle.${v}` as DeliveryStringKey),
      },
    ],
    [from, to, day, vehicle],
  );
  const activeFilters = [from, to, day, vehicle, favorites].filter(v => v !== null && v !== false).length;

  /* المرحلة 1 (M-01): فشل فحص الجلسة ليس «زائراً» — شاشة الاتصال قبل أي
   * استخدام لـauthenticated (بلا جلسة معروفة فقط). */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }

  if (phase === "error") {
    return (
      <section className="micro-dl-page" data-testid="o01-directory">
        <EmptyState
          title={t("v2.error.title")}
          action={<Button onClick={load}>{t("v2.error.action")}</Button>}
        />
      </section>
    );
  }

  const openDriver = (card: DirectoryCard) =>
    navigate(
      `/v2/directory/driver/${card.driverProfileId}${projectId !== null ? `?project=${projectId}` : ""}`,
    );
  const toggleFavorite = (card: DirectoryCard) => {
    if (projectId === null) return;
    void toggleDirectoryFavorite(projectId, card.driverProfileId, !card.favorite).then(load);
  };

  return (
    <section className="micro-dl-page" data-testid="o01-directory">
      {authed === false ? (
        <Notice tone="info" data-testid="v01-banner">
          {t("v01.banner")} <a href="/v2/directory/login">{t("v01.login")}</a>
        </Notice>
      ) : null}
      {result?.suspension?.suspended === true ? (
        <Notice tone="error" data-testid="o16-banner">
          {tf("o16.banner", { المشروع: "", السبب: result.suspension.reason ?? "" })}
        </Notice>
      ) : null}
      <h1 className="micro-dl-page-title">{t("o01.title")}</h1>
      <div className="micro-dl-chips" role="group" aria-label={t("o01.title")} data-testid="o01-filters">
        {chips.map(chip => (
          <label key={chip.key} className="micro-dl-chip">
            <select
              value={chip.value ?? ""}
              data-testid={`o01-filter-${chip.key}`}
              onChange={e => chip.set(e.target.value === "" ? null : e.target.value)}
            >
              <option value="">{t(chip.any as DeliveryStringKey)}</option>
              {chip.options.map(option => (
                <option key={option} value={option}>
                  {chip.labelOf(option)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {authed === true ? (
          <button
            type="button"
            className="micro-dl-chip"
            data-testid="o01-filter-favorites"
            aria-pressed={favorites}
            onClick={() => setFavorites(!favorites)}
          >
            {t("o01.filter_favorites")}
          </button>
        ) : null}
        {activeFilters >= 2 ? (
          <button
            type="button"
            className="micro-dl-chip-clear"
            onClick={() => {
              setFrom(null);
              setTo(null);
              setDay(null);
              setVehicle(null);
              setFavorites(false);
            }}
          >
            {t("o01.clear_all")}
          </button>
        ) : null}
      </div>
      {phase === "loading" || result === null ? (
        <p className="micro-dl-body" data-testid="o01-loading">
          …
        </p>
      ) : result.total === 0 ? (
        <EmptyState
          title={
            favorites && result.total === 0
              ? t("o01.empty_favorites")
              : activeFilters > 0
                ? t("o01.empty_filters")
                : t("o01.empty_all")
          }
          action={
            <>
              {/* 4أ — O-03: «أريد سائقاً لهذا الطريق» في الفراغ (مع «من» أو
                  «إلى» أو بلا فلاتر — الورقة تطلب «من» و«إلى»). */}
              {authed === true && (activeFilters === 0 || from !== null || to !== null) ? (
                <Button
                  action="secondary"
                  data-testid="o01-route-request-open"
                  onClick={() => setRouteSheetOpen(true)}
                >
                  {t("o03.entry")}
                </Button>
              ) : null}
              <Button
                onClick={() => {
                  setFrom(null);
                  setTo(null);
                  setDay(null);
                  setVehicle(null);
                  setFavorites(false);
                }}
              >
                {t("o01.show_all")}
              </Button>
            </>
          }
        />
      ) : (
        <div>
          <p className="micro-dl-body" data-testid="o01-count">
            {activeFilters > 0
              ? tf("o01.count_leveled", { N: result.total })
              : tf("o01.count", { N: result.total })}
          </p>
          {result.levels.map(level => (
            <section key={level.level} data-testid="o01-level">
              {activeFilters > 0 ? (
                <h2 className="micro-dl-section-title">{levelTitle(level.level, day)}</h2>
              ) : null}
              <ul className="micro-dl-grid">
                {level.drivers.map(card => (
                  <li key={card.driverProfileId} className="micro-dl-card" data-testid="o01-card">
                    <button type="button" className="micro-dl-card-main" onClick={() => openDriver(card)}>
                      <span className="micro-dl-card-name">{card.displayName ?? "—"}</span>
                      <span className="micro-dl-card-sub">
                        {card.isNewDriver ? t("o01.new_driver") : String(card.effectiveRating)}
                        {card.isSelf ? ` · ${t("o01.you")}` : ""}
                      </span>
                    </button>
                    {authed === true && card.isSelf === false ? (
                      <button
                        type="button"
                        data-testid="o01-favorite"
                        aria-pressed={card.favorite}
                        onClick={() => toggleFavorite(card)}
                      >
                        {card.favorite ? "♥" : "♡"}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {authed === true ? (
        <p className="micro-dl-body">
          <a href="/v2/bookings">{t("o01.tab_bookings")}</a>
        </p>
      ) : (
        <p className="micro-dl-body" data-testid="v01-driver-cta">
          {t("v01.driver_cta")}
        </p>
      )}

      {/* 4أ — O-03: نتيجة «أُرسل الطلب» (والتكرار سطر caption بعد الإرسال). */}
      {routeSent !== null ? (
        <Notice tone="info" data-testid="o03-sent">
          {routeSent.duplicate ? t("o03.duplicate") : t("o03.send")}
        </Notice>
      ) : null}

      {routeSheetOpen ? (
        <RouteRequestSheet
          projectId={projectId}
          fromFilter={from}
          toFilter={to}
          dayFilter={day}
          onSent={receipt => setRouteSent(receipt)}
          onClose={() => setRouteSheetOpen(false)}
        />
      ) : null}
    </section>
  );
}

/** 4أ — O-03 «أريد سائقاً لهذا الطريق»: يُسجَّل دائمًا ويخطر الإدارة؛
 *  «من» و«إلى» معبّآن من الفلاتر، و«اليوم» اختياري («أي يوم» افتراضيًا). */
function RouteRequestSheet({
  projectId,
  fromFilter,
  toFilter,
  dayFilter,
  onSent,
  onClose,
}: {
  projectId: string | null;
  fromFilter: string | null;
  toFilter: string | null;
  dayFilter: string | null;
  onSent: (receipt: { duplicate: boolean }) => void;
  onClose: () => void;
}) {
  const [fromGov, setFromGov] = useState(fromFilter ?? "");
  const [toGov, setToGov] = useState(toFilter ?? "");
  const [dayOfWeek, setDayOfWeek] = useState(dayFilter ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    if (projectId === null || fromGov.length === 0 || toGov.length === 0 || fromGov === toGov) {
      setError(t("v2.error.title"));
      return;
    }
    setBusy(true);
    try {
      const { recentDuplicate } = await sendRouteRequest({
        projectId,
        fromGovernorate: fromGov,
        toGovernorate: toGov,
        day: dayOfWeek.length > 0 ? dayOfWeek : null,
      });
      onSent({ duplicate: recentDuplicate });
      onClose();
    } catch {
      setError(t("v2.error.title"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="micro-dl-sheet" data-testid="o03-sheet" aria-label={t("o03.title")}>
      <h2 className="micro-dl-section-title">{t("o03.title")}</h2>
      <p className="micro-dl-body">{t("o03.body")}</p>
      <label className="micro-dl-field">
        <span>{t("o03.from")}</span>
        <select data-testid="o03-from" value={fromGov} onChange={event => setFromGov(event.target.value)}>
          <option value="" />
          {GOVS.map(gov => (
            <option key={gov} value={gov}>
              {gov}
            </option>
          ))}
        </select>
      </label>
      <label className="micro-dl-field">
        <span>{t("o03.to")}</span>
        <select data-testid="o03-to" value={toGov} onChange={event => setToGov(event.target.value)}>
          <option value="" />
          {GOVS.map(gov => (
            <option key={gov} value={gov}>
              {gov}
            </option>
          ))}
        </select>
      </label>
      <label className="micro-dl-field">
        <span>{t("o03.day")}</span>
        <select data-testid="o03-day" value={dayOfWeek} onChange={event => setDayOfWeek(event.target.value)}>
          <option value="">{t("o02.any_day")}</option>
          {DAYS.map(d => (
            <option key={d} value={d}>
              {t(`day.${d}` as DeliveryStringKey)}
            </option>
          ))}
        </select>
      </label>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button block loading={busy} data-testid="o03-send" onClick={() => void send()}>
        {t("o03.send")}
      </Button>
      <Button action="secondary" onClick={onClose}>
        {t("o11.back")}
      </Button>
    </section>
  );
}

export default DeliveryDirectoryPage;
