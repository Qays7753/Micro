/**
 * لوحة الإدارة — الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md
 * الخطوة 2): تبويب الإعلانات في شاشة مراجعة السوق الجديدة — القوائم الثلاث
 * (للمراجعة، ونسخ معدلة، ومنشورة ببحث) داخل تخطيط قائمة + تفاصيل
 * (AdminQueueLayout/D-010): الضغط على بطاقة يعرض شاشة القرار في جانب
 * التفاصيل بلا مغادرة القائمة وبعد القرار تتحدث القائمة (MK-28).
 * البطاقة المصغرة: الغلاف والعنوان والمورد والقسم والمنطقة والسعر ووقت
 * الإرسال ووسم «نسخة معدلة» (أمر الخطوة 1 حرفياً). 320 بلا تمرير أفقي
 * ولا Toast وكل نص من الكتالوج.
 */
import { useCallback, useEffect, useState } from "react";
import { AdminQueueLayout } from "@/components/layout/AdminQueueLayout";
import { Button, Notice } from "@/components/primitives";
import { formatRelativeTime } from "@/components/market";
import { t, tf } from "@/application/market/strings";
import { fetchAdminListings, type AdminListingCard } from "@/application/admin";
import { AdminMarketListingDecision } from "./adminMarketListingDecision";
import { statusKeyOf } from "@/application/market";

/** القوائم الثلاث داخل التبويب (أمر الخطوة 2). */
export type AdminListingsSubTab = "pending" | "revisions" | "published";

const SUB_TABS: readonly {
  key: AdminListingsSubTab;
  labelKey: "mk.adm.sub_pending" | "mk.adm.sub_revisions" | "mk.adm.sub_published";
}[] = [
  { key: "pending", labelKey: "mk.adm.sub_pending" },
  { key: "revisions", labelKey: "mk.adm.sub_revisions" },
  { key: "published", labelKey: "mk.adm.sub_published" },
];

type ListPhase = "loading" | "ready" | "error";

/** سطر السعر المصغر — أسلوب بطاقة التصفح نفسه (بادئة «من/يبدأ من» والمبلغ بلا قص). */
function MiniCardPrice({ card }: { card: AdminListingCard }) {
  if (card.priceMode === "contact" || card.price === null) {
    return <span className="admin-market-price admin-market-price--contact">{t("mk.price.on_contact")}</span>;
  }
  const prefix =
    card.priceMode === "from" ? t("mk.price.starts_at") : card.showFrom ? t("mk.price.from") : "";
  return (
    <span className="admin-market-price">
      {prefix !== "" ? <span className="admin-market-price__prefix">{prefix}</span> : null}
      <bdi dir="ltr" className="admin-market-price__amount">
        {card.price}
      </bdi>
      <span className="admin-market-price__currency">{t("mk.price.currency")}</span>
    </span>
  );
}

/** البطاقة المصغرة الواحدة — صف زر يفتح شاشة القرار. */
function ListingMiniCard({
  card,
  selected,
  onOpen,
}: {
  card: AdminListingCard;
  selected: boolean;
  onOpen: () => void;
}) {
  const now = Date.now();
  return (
    <button
      type="button"
      className="admin-market-card"
      data-selected={selected}
      data-testid="admin-market-card"
      onClick={onOpen}
    >
      {card.coverUrl !== null ? (
        <img src={card.coverUrl} alt="" className="admin-market-card__cover" loading="lazy" />
      ) : (
        <span className="admin-market-card__cover admin-market-card__cover--empty" aria-hidden="true" />
      )}
      <span className="admin-market-card__main">
        <span className="admin-market-card__title-row">
          <span className="admin-market-card__title">{card.title}</span>
          {card.revisionStatus === "pending" ? (
            <span className="admin-market-card__tag" data-testid="admin-market-card-revision">
              {t("mk.adm.revision_tag")}
            </span>
          ) : null}
          {/* سوق-17 (أمر market-part1): شارة الحالة على البطاقة — التبويب
              الثالث يضم الآن needs_confirm وadmin_suspended وpaused وhidden. */}
          {card.status !== "published" && card.status !== "pending" ? (
            <span className="admin-market-card__tag" data-testid="admin-market-card-status">
              {t(statusKeyOf(card.status) ?? "mk.ml.status_admin")}
            </span>
          ) : null}
        </span>
        <span className="admin-market-card__meta">
          {card.vendorName}
          {card.categoryName !== null ? ` · ${card.categoryName}` : ""}
          {card.areaName !== null ? ` · ${card.areaName}` : ""}
          {card.cityName !== null ? ` · ${card.cityName}` : ""}
        </span>
        <MiniCardPrice card={card} />
        {card.submittedAt !== null ? (
          <span className="admin-market-card__age">{formatRelativeTime(card.submittedAt, now)}</span>
        ) : null}
      </span>
    </button>
  );
}

/** تبويب الإعلانات: القوائم الثلاث والبحث في المنشورة وشاشة القرار. */
export function AdminMarketListingsTab() {
  const [subTab, setSubTab] = useState<AdminListingsSubTab>("pending");
  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState<string | null>(null);
  const [phase, setPhase] = useState<ListPhase>("loading");
  const [cards, setCards] = useState<AdminListingCard[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [morePhase, setMorePhase] = useState<"idle" | "loading" | "error">("idle");

  const load = useCallback(() => {
    setPhase("loading");
    setMorePhase("idle");
    fetchAdminListings(subTab, subTab === "published" ? committedQuery : null)
      .then(result => {
        setCards(result.items);
        setPhase("ready");
      })
      .catch(() => {
        setPhase("error");
      });
  }, [subTab, committedQuery]);

  /* سوق-23 (أمر market-part1): «عرض المزيد» كالتصفح — القائمة كانت تقف
   * عند 100 بلا مؤشر؛ الصفحة التالية تُلحق بلا تكرار (المعرّف مرشِّح). */
  const loadMore = useCallback(() => {
    if (morePhase === "loading") return;
    setMorePhase("loading");
    fetchAdminListings(
      subTab,
      subTab === "published" ? committedQuery : null,
      Math.floor(cards.length / 100),
    )
      .then(result => {
        setCards(current => {
          const seen = new Set(current.map(card => card.id));
          return [...current, ...result.items.filter(card => !seen.has(card.id))];
        });
        setMorePhase("idle");
      })
      .catch(() => {
        setMorePhase("error");
      });
  }, [subTab, committedQuery, cards.length, morePhase]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  return (
    <div className="admin-market-listings" data-testid="admin-market-listings">
      <AdminQueueLayout
        testIdPrefix="admin-market"
        onDecisionMade={() => setReloadKey(key => key + 1)}
        details={(listingId, onDecided) => (
          <AdminMarketListingDecision listingId={listingId} subTab={subTab} onDecided={onDecided} />
        )}
        list={({ selectedId, open }) => (
          <div className="admin-market-list">
            <div className="admin-market-subtabs" role="group" aria-label={t("mk.adm.tab_listings")}>
              {SUB_TABS.map(entry => (
                <button
                  key={entry.key}
                  type="button"
                  className="admin-market-subtabs__option"
                  data-active={subTab === entry.key}
                  data-testid={`admin-market-subtab-${entry.key}`}
                  onClick={() => {
                    setSubTab(entry.key);
                    setCommittedQuery(null);
                    setQuery("");
                  }}
                >
                  {t(entry.labelKey)}
                </button>
              ))}
            </div>
            {subTab === "published" ? (
              /* البحث يلتزم بالإرسال (Enter) — نمط بحث إعلاناتي نفسه بلا زر. */
              <form
                className="admin-market-search"
                role="search"
                onSubmit={event => {
                  event.preventDefault();
                  setCommittedQuery(query.trim() === "" ? null : query.trim());
                }}
              >
                <input
                  type="search"
                  className="admin-market-search__input"
                  placeholder={t("mk.adm.search_placeholder")}
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  data-testid="admin-market-search-input"
                />
              </form>
            ) : null}
            {phase === "ready" ? (
              <p className="admin-market-count" data-testid="admin-market-listings-count">
                {tf("mk.adm.count_listings", { N: cards.length })}
              </p>
            ) : null}
            {phase === "loading" ? (
              <p className="micro-route-loading" role="status">
                {t("mk.adm.loading")}
              </p>
            ) : null}
            {phase === "error" ? (
              <div className="admin-market-error">
                <Notice tone="error">{t("mk.adm.error")}</Notice>
                <Button action="secondary" onClick={() => void load()}>
                  {t("mk.adm.retry")}
                </Button>
              </div>
            ) : null}
            {phase === "ready" && cards.length === 0 ? (
              <p className="admin-market-empty" data-testid="admin-market-listings-empty">
                {t("mk.adm.empty")}
              </p>
            ) : null}
            {phase === "ready"
              ? cards.map(card => (
                  <ListingMiniCard
                    key={card.id}
                    card={card}
                    selected={selectedId === card.id}
                    onOpen={() => open(card.id)}
                  />
                ))
              : null}
            {/* سوق-23: مؤشر الصفحة — يظهر ما دامت الصفحة الأخيرة كاملة (100). */}
            {phase === "ready" && cards.length > 0 && cards.length % 100 === 0 ? (
              morePhase === "error" ? (
                <div className="admin-market-error" data-testid="admin-market-listings-more-error">
                  <Notice tone="error">{t("mk.load.more_error")}</Notice>
                  <Button action="secondary" onClick={() => void loadMore()}>
                    {t("mk.adm.retry")}
                  </Button>
                </div>
              ) : (
                <Button
                  action="secondary"
                  disabled={morePhase === "loading"}
                  onClick={() => void loadMore()}
                  data-testid="admin-market-listings-more"
                >
                  {t("mk.d.show_more")}
                </Button>
              )
            ) : null}
          </div>
        )}
      />
    </div>
  );
}
