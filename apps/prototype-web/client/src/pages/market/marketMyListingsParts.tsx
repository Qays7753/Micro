import { useState } from "react";
/**
 * أجزاء عرض S-01 (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4): أجزاء صفحة إعلاناتي النقية — صفّا بيانات المورد والتوثيق
 * (الحالات الأربع — S-04 مؤجل // wave 6)، وقسم «آخر 30 يوماً» بثلاثة
 * مقاييس (الكونسبت §15)، وصف التبويبات الخمسة أحادي الاختيار بالعدد،
 * وصيغة سعر البطاقة (3.4) نصاً جاهزاً. النصوص من كتالوج mk.ml.* حصراً؛
 * فصل DOC-034 (الصفحة تبقى تحت شريط WATCH).
 */

import { MARKET_ICONS } from "@/components/market/marketIcons";
import { LoginSheet } from "@/components/market/SafetyLoginSheets";
import { KeyValueList } from "@/components/market/KeyValueList";
import { Button, Notice } from "@/components/primitives";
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

/** سوق-29 (أمر market-part1): نص المشاركة بصيغة المواصفة 10.2 — الرابط
 * المطلق يفتح من خارج التطبيق، والسعر بصيغة البطاقة 3.4 بطرق التسعير
 * الأربع — صفحة الإعلان وإعلاناتي نص واحد. */
export function shareListingText(input: {
  id: string;
  title: string;
  priceMode: "fixed" | "tiered" | "from" | "contact";
  price: string | null;
  tiers: { unitPrice: string }[];
  unitId: string | null;
  unitOther: string | null;
  showFrom?: boolean;
}): string {
  let priceText: string;
  if (input.priceMode === "contact") {
    priceText = t("mk.price.on_contact");
  } else {
    const unit = unitFormsFor(input.unitId ?? "", input.unitOther);
    const suffix = unit === null ? "" : ` / ${unit.singular}`;
    if (input.priceMode === "tiered" && input.tiers.length > 0) {
      const lowest = input.tiers.reduce(
        (min, tier) => (Number(tier.unitPrice) < Number(min.unitPrice) ? tier : min),
        input.tiers[0]!,
      );
      priceText = `${t("mk.price.from")} ${lowest.unitPrice} ${t("mk.price.currency")}${suffix}`;
    } else {
      const prefix =
        input.priceMode === "from"
          ? t("mk.price.starts_at")
          : input.showFrom === true
            ? t("mk.price.from")
            : "";
      priceText = `${prefix === "" ? "" : prefix + " "}${input.price ?? ""} ${t("mk.price.currency")}${suffix}`;
    }
  }
  /* نص المواصفة 10.2 من الكتالوج — لا لفظ حرفي. */
  return tf("mk.share.device_text", {
    العنوان: input.title,
    السعر: priceText,
    الرابط: `${window.location.origin}/market/listing/${input.id}`,
  });
}

/** صفّا بيانات المورد (يفتح ورقة S-03) والتوثيق (الحالات الأربع —
 * الموجة 6: الصف يفتح ورقة S-04 فعلاً). */
export function VendorRows({
  vendor,
  onOpenProfile,
  onOpenVerification,
}: {
  vendor: MyListingsViewDto["vendor"];
  onOpenProfile: () => void;
  /** صف التوثيق يفتح ورقة S-04 (الموجة 6 — الخطوة 3). */
  onOpenVerification: () => void;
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
      {/* التوثيق يعرض الحالات الأربع ويفتح ورقة S-04 (الموجة 6). */}
      <button
        type="button"
        className="market-ml-vendor-row"
        onClick={onOpenVerification}
        data-testid="market-ml-verification"
      >
        <span className="market-ml-vendor-row__label">{t("mk.ml.verification")}</span>
        <span className="market-ml-vendor-row__caption">{t(verifyKey)}</span>
        <MARKET_ICONS.forward size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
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

/** بوابة ضيف S-01 — الدخول ثم البقاء في مساحة المورد (فصل الموجة 6). */
export function MyListingsGuestGate({ onSignIn }: { onSignIn: () => void }) {
  /* سوق-71 (أمر باقي السوق): ورقة الدخول M-12 (mk.m12.mine) تشرح السبب
   * بدل زر وحيد — بعد الدخول إعلاناتي كما كان. */
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <section className="market-ml micro-page market-editor--gate" data-testid="market-ml-gate">
      <h1 className="market-editor__title">{t("mk.ml.title")}</h1>
      <Notice tone="neutral" className="market-guest-bar">
        <Button action="quiet" onClick={() => setSheetOpen(true)}>
          {t("mk.guest.signin")}
        </Button>
      </Notice>
      {sheetOpen ? (
        <LoginSheet open action="mine" onDismiss={() => setSheetOpen(false)} onSignIn={onSignIn} />
      ) : null}
    </section>
  );
}

/** خطأ قراءة القائمة — إعادة المحاولة (فصل الموجة 6 لراتشة الحجم). */
export function MyListingsError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="market-ml__error" role="alert">
      <p>{t("mk.load.error_title")}</p>
      <button type="button" onClick={onRetry}>
        {t("mk.load.retry")}
      </button>
    </div>
  );
}

/** حالة البداية «ابدأ البيع في السوق.» بأسطرها الثلاثة (فصل الموجة 6). */
export function MyListingsStart() {
  return (
    <div className="market-ml__start">
      <h2 className="market-ml__start-title">{t("mk.ml.start_selling")}</h2>
      <KeyValueList
        variant="icon"
        items={[
          {
            ariaKey: t("mk.ml.start_listings"),
            icon: MARKET_ICONS.image,
            children: t("mk.ml.start_listings"),
          },
          { ariaKey: t("mk.ml.start_phone"), icon: MARKET_ICONS.phone, children: t("mk.ml.start_phone") },
          { ariaKey: t("mk.ml.start_eye"), icon: MARKET_ICONS.history, children: t("mk.ml.start_eye") },
        ]}
        testId="market-ml-start-kv"
      />
    </div>
  );
}
