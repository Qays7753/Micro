/**
 * SupplierHeader — سطر المورد داخل التفاصيل (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 2؛ مواصفة 2.1.6 size=sm): الاسم
 * بسطرين، وشارة «موثّق» بجانبه إن كان، و«{نوع المورد} · عضو منذ
 * {MM/YYYY}» تحته، ورابط «إعلانات أخرى من {الاسم} ({N})» بلا رابط إن لم
 * يوجد غيره — السطر نفسه لا يُضغط (يفتح M-04 بالرابط وحده لا صفحة
 * متجر). قارئ الشاشة: «المورد: {الاسم}، موثّق، {النوع}، عضو منذ
 * {الشهر والسنة}» — الاسم ليس heading. النصوص من كتالوج mk.*.
 */

import { MARKET_ICONS } from "./marketIcons";
import { t, tf, type MkStringKey } from "@/application/market/strings";
import { formatMarketDate } from "./marketFormat";

/** أنواع المورد السبعة الكنونية (قيد CHECK في mk_vendor.vendor_type) إلى
 * مفاتيح كتالوج المحرر mk.ed.s3.type_* — سوق-75: النص من الكتالوج لا
 * مكررًا في الكود. */
const VENDOR_TYPE_KEYS: Record<string, MkStringKey> = {
  manufacturer: "mk.ed.s3.type_manufacturer",
  importer: "mk.ed.s3.type_importer",
  distributor: "mk.ed.s3.type_distributor",
  wholesaler: "mk.ed.s3.type_wholesaler",
  shop: "mk.ed.s3.type_shop",
  local_maker: "mk.ed.s3.type_local_maker",
  service_provider: "mk.ed.s3.type_service_provider",
};

/** تسمية نوع المورد من قيمة عمود mk_vendor.vendor_type الكانونية. */
export function vendorTypeLabel(vendorType: string): string {
  /* سوق-75 (أمر phase4-final): أسماء الأنواع من كتالوج المحرر
   * (mk.ed.s3.type_*) — لا نص مكرر؛ والمجهولة تبقى كما وردت (إصلاح
   * الإغلاق 29/12: t() يرمي فشلاً مغلقًا على المفتاح المجهول فكان بناء
   * المفتاح ديناميكيًا يفجّر المكون كله — الجدول الثابت يمرر القيم
   * الكنونية إلى الكتالوج ويعيد المجهولة كما هي كما قبل سوق-75). */
  const key = VENDOR_TYPE_KEYS[vendorType];
  return key === undefined ? vendorType : t(key);
}

export interface SupplierHeaderProps {
  displayName: string;
  verified: boolean;
  vendorType: string;
  /** وقت إنشاء المورد (epoch ms) — «عضو منذ {MM/YYYY}». */
  memberSince: number;
  /** عدد إعلاناته المنشورة الأخرى — الرابط يظهر فقط حين > 0. */
  otherPublishedCount: number;
  /** الرابط يفتح M-04 (تُمرر التنقلة من الصفحة). */
  onOpenOtherListings?: () => void;
  testId?: string;
}

export function SupplierHeader({
  displayName,
  verified,
  vendorType,
  memberSince,
  otherPublishedCount,
  onOpenOtherListings,
  testId,
}: SupplierHeaderProps) {
  const VerifiedIcon = MARKET_ICONS.verified;
  const ForwardIcon = MARKET_ICONS.forward;
  const monthYear = formatMarketDate(memberSince).slice(3);
  const sinceLabel = tf("mk.d.member_since", { "MM/YYYY": monthYear });
  const aria = tf("mk.d.supplier_aria", {
    الاسم: displayName,
    النوع: vendorTypeLabel(vendorType),
    العضوية: monthYear,
  });
  return (
    <div className="market-supplier" data-testid={testId ?? "market-supplier"}>
      <p className="market-supplier__name-line">
        <span className="market-supplier__name">{displayName}</span>
        {verified ? (
          <span className="market-supplier__verified">
            <VerifiedIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{t("mk.card.verified")}</span>
          </span>
        ) : null}
      </p>
      <p className="market-supplier__meta">{`${vendorTypeLabel(vendorType)} · ${sinceLabel}`}</p>
      {otherPublishedCount > 0 && onOpenOtherListings !== undefined ? (
        <button
          type="button"
          className="market-supplier__link"
          onClick={onOpenOtherListings}
          data-testid="market-supplier-other-listings"
        >
          {tf("mk.d.other_listings", { الاسم: displayName, N: otherPublishedCount })}
          <ForwardIcon size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : null}
      <span className="market-sr-only">{aria}</span>
    </div>
  );
}
