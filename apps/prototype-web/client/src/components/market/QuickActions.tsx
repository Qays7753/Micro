/**
 * QuickActions — صف الأفعال في رئيسية السوق (الموجة 1؛ مواصفة الشاشات M-01
 * والقرار 2 والكونسبت §5): «أضف إعلاناً» المميزة أولاً (الزر الأبرز)، ثم
 * «إعلاناتي»، ثم «المحفوظة» — عادت بلاطتها الثالثة في الموجة 6 (أمر
 * wave-6.md الخطوة 3؛ MK-10: «تُحذف إلى الموجة 6 وتعود كما في المواصفة»)،
 * وعلى «إعلاناتي» شارة عدد ما يحتاج إجراء (3.1/§19.1 — شارة عدد TabBar في
 * الزاوية العليا عند النهاية، تختفي عند الصفر، مستقلة عن قراءة التنبيه).
 * الزائر يرى الأوراق نفسها وكل ضغطة تفتح طلب الدخول القائم — التوجيه
 * تملكه الصفحة (المستخدم مسجل يذهب لشاشته، والزائر يفتح الدخول).
 * أسماء المزايا من القاموس.
 */

import { ClipboardList } from "lucide-react";
import { t } from "@/application/market/strings";
import { MARKET_ICONS } from "./marketIcons";

export interface QuickActionsProps {
  /** «أضف إعلاناً» — المميزة أولاً. */
  onAddListing: () => void;
  /** «إعلاناتي». */
  onMyListings: () => void;
  /** «المحفوظة» — البلاطة الثالثة (الموجة 6/M-11). */
  onSaved: () => void;
  /** عدد «تحتاج إجراء» لشارة «إعلاناتي» — تخفى عند الصفر/null. */
  mineCount?: number | null;
}

export function QuickActions({ onAddListing, onMyListings, onSaved, mineCount }: QuickActionsProps) {
  const AddIcon = MARKET_ICONS.add;
  const ListingsIcon = ClipboardList;
  const SavedIcon = MARKET_ICONS.save;
  return (
    <nav
      className="market-quick-actions"
      data-testid="market-quick-actions"
      role="group"
      aria-label={t("mk.a11y.quick_actions")}
    >
      <button
        type="button"
        className="market-action-tile market-action-tile--featured"
        onClick={onAddListing}
      >
        <AddIcon size={24} strokeWidth={2} aria-hidden="true" />
        <span className="market-action-tile__name">{t("mk.qa.add")}</span>
      </button>
      <button type="button" className="market-action-tile" onClick={onMyListings}>
        <ListingsIcon size={24} strokeWidth={1.5} aria-hidden="true" data-testid="market-action-mine" />
        <span className="market-action-tile__name">{t("mk.qa.mine")}</span>
        {mineCount !== null && mineCount !== undefined && mineCount > 0 ? (
          <span className="market-action-tile__badge" data-testid="market-action-mine-badge">
            {String(mineCount)}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="market-action-tile"
        onClick={onSaved}
        data-testid="market-action-saved"
      >
        <SavedIcon size={24} strokeWidth={1.5} aria-hidden="true" />
        <span className="market-action-tile__name">{t("mk.qa.saved")}</span>
      </button>
    </nav>
  );
}
