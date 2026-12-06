/**
 * O-01/V-01 «دليل السائقين» (خطة التسليم 3ب — المواصفة §8/O-01 و§7/V-01):
 * شبكة البطاقات بالفلاتر الخمسة ومستويات الترتيب وسطر النتيجة وحالات
 * الفراغ وشريط الزائر وحالة إيقاف المشروع (O-16) ووضع الاختيار
 * («أرسل لسائق آخر»/«لسائق آخر»). §0.1: المنطق الآن — البطاقة تفتح الملف.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import {
  fetchDirectory,
  toggleDirectoryFavorite,
  type DeliveryV2DirectoryCard as DirectoryCard,
  type DeliveryV2DirectoryResult as DirectoryResult,
} from "@/application/delivery";
import { fetchDeliveryV2Projects } from "@/application/delivery";
import { fetchSession } from "@/application/network";

const GOVS = [
  "عمان",
  "إربد",
  "الزرقاء",
  "البلقاء",
  "المفرق",
  "العقبة",
  "جرش",
  "عجلون",
  "مادبا",
  "الكرك",
  "الطفيلة",
  "معان",
];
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
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [result, setResult] = useState<DirectoryResult | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<string | null>(null);
  const [favorites, setFavorites] = useState(false);

  useEffect(() => {
    fetchSession()
      .then(session => {
        setAuthed(session.authenticated);
        return fetchDeliveryV2Projects();
      })
      .then(projects => {
        setProjectId(projects.length > 0 ? projects[0].id : null);
      })
      .catch(() => setAuthed(false));
  }, []);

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

  const openDriver = (card: DirectoryCard) => navigate(`/v2/directory/driver/${card.driverProfileId}`);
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
    </section>
  );
}

export default DeliveryDirectoryPage;
