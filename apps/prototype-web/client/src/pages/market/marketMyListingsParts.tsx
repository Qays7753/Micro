/**
 * أجزاء عرض S-01 (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4): أجزاء صفحة إعلاناتي النقية — صفّا بيانات المورد والتوثيق
 * (الحالات الأربع — S-04 مؤجل // wave 6)، وقسم «آخر 30 يوماً» بثلاثة
 * مقاييس (الكونسبت §15)، وصف التبويبات الخمسة أحادي الاختيار بالعدد،
 * وصيغة سعر البطاقة (3.4) نصاً جاهزاً. النصوص من كتالوج mk.ml.* حصراً؛
 * فصل DOC-034 (الصفحة تبقى تحت شريط WATCH).
 */

import { MARKET_ICONS } from "@/components/market/marketIcons";
import { t, tf } from "@/application/market/strings";
import {
  TAB_KEYS,
  unitFormsFor,
  type MyListingRowDto,
  type MyListingsTabId,
  type MyListingsViewDto,
} from "@/application/market";

export const TAB_ORDER: MyListingsTabId[] = ["published", "action", "review", "drafts", "paused"];
export const TAB_COUNTS: Record<MyListingsTabId, keyof MyListingsViewDto["tabs"]> = {
  published: "published",
  action: "needsAction",
  review: "review",
  drafts: "drafts",
  paused: "paused",
};

/** السعر بصيغة البطاقة (3.4) نصاً جاهزاً — يحسمه الخادم قيمةً، والصيغة هنا. */
export function orderPriceText(row: MyListingRowDto): string {
  if (row.priceMode === "contact" || row.price === null) return t("mk.price.on_contact");
  const unit = unitFormsFor(row.unitId ?? "", row.unitOther ?? null);
  const prefix = row.priceMode === "from" ? t("mk.price.starts_at") : row.showFrom ? t("mk.price.from") : "";
  return `${prefix === "" ? "" : prefix + " "}${row.price} ${t("mk.price.currency")}${
    unit === null ? "" : ` / ${unit.singular}`
  }`;
}

/** صفّا بيانات المورد (يفتح ورقة S-03) والتوثيق (الحالات الأربع — S-04 مؤجل). */
export function VendorRows({
  vendor,
  onOpenProfile,
}: {
  vendor: MyListingsViewDto["vendor"];
  onOpenProfile: () => void;
}) {
  const verifyKey =
    vendor.verifiedStatus === "verified"
      ? "mk.ml.verify_done"
      : vendor.verifiedStatus === "pending"
        ? "mk.ml.verify_pending"
        : vendor.verifiedStatus === "rejected"
          ? "mk.ml.verify_rejected"
          : "mk.ml.verify_none";
  return (
    <div className="market-ml-vendor-rows">
      <button
        type="button"
        className="market-ml-vendor-row"
        onClick={onOpenProfile}
        data-testid="market-ml-vendor-data"
      >
        <span className="market-ml-vendor-row__label">{t("mk.ml.vendor_data")}</span>
        <span className="market-ml-vendor-row__caption">{vendor.displayName}</span>
        <MARKET_ICONS.forward size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {/* التوثيق يعرض الحالات الأربع ويفتح S-04 المؤجل (الموجة 6). */}
      <div className="market-ml-vendor-row" data-testid="market-ml-verification">
        <span className="market-ml-vendor-row__label">{t("mk.ml.verification")}</span>
        <span className="market-ml-vendor-row__caption">{t(verifyKey)}</span>
        {/* wave 6 — S-04 توثيق النشاط */}
      </div>
    </div>
  );
}

/** «آخر 30 يوماً» — ثلاثة مقاييس في صف (الكونسبت §15؛ الأرقام بـح17). */
export function Metrics30({ stats }: { stats: MyListingsViewDto["stats30"] }) {
  const metrics = [
    { value: stats.published, key: "mk.ml.metric_published" as const },
    { value: stats.views, key: "mk.ml.metric_views" as const },
    { value: stats.contacts, key: "mk.ml.metric_contacts" as const },
  ];
  return (
    <section className="market-ml-metrics" aria-label={t("mk.ml.last30")}>
      <h2 className="market-ml-metrics__title">{t("mk.ml.last30")}</h2>
      <div className="market-ml-metrics__row">
        {metrics.map(metric => (
          <div key={metric.key} className="market-ml-metric">
            <span className="market-ml-metric__value">{String(metric.value)}</span>
            <span className="market-ml-metric__label">{t(metric.key)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** التبويبات الخمسة — رقاقات أحادية الاختيار قابلة للتمرير بالعدد. */
export function TabsRow({
  tabs,
  selected,
  onSelect,
}: {
  tabs: MyListingsViewDto["tabs"];
  selected: MyListingsTabId;
  onSelect: (tab: MyListingsTabId) => void;
}) {
  return (
    <div className="market-ml-tabs" role="tablist" data-testid="market-ml-tabs">
      {TAB_ORDER.map(entry => {
        const isSelected = selected === entry;
        const count = tabs[TAB_COUNTS[entry]];
        return (
          <button
            key={entry}
            type="button"
            role="tab"
            aria-selected={isSelected}
            className={isSelected ? "market-chip market-chip--selected" : "market-chip"}
            onClick={() => onSelect(entry)}
            data-testid={`market-ml-tab-${entry}`}
          >
            {tf("mk.ml.tab_with_count", { التبويب: t(TAB_KEYS[entry]), N: String(count) })}
          </button>
        );
      })}
    </div>
  );
}
