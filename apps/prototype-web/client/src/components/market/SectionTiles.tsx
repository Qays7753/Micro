/**
 * SectionTiles — شبكة الأقسام في الرئيسية (الموجة 1؛ مواصفة الشاشات M-01
 * والكونسبت §5/§6.1): شبكة 4×2 (4 في الصف، صفّان) بأسماء مختصرة وأيقونات،
 * أول 7 أقسام بترتيب الإدارة والثامنة «كل الأقسام». الأسماء المختصرة في
 * بلاطات M-01 وحدها [قرار 17]. role=group باسم «الأقسام» لقارئ الشاشة.
 */

import { t } from "@/application/market/strings";
import { ALL_CATEGORIES_TILE_ICON, categoryIconByName } from "./marketIcons";

export interface SectionTile {
  id: string;
  /** الاسم المختصر — بلاطات M-01 وحدها (قرار 17). */
  nameShort: string;
  /** الاسم الكامل — لقارئ الشاشة في كل مكان. */
  nameFull: string;
  /** اسم الأيقونة المخزن (قاعدة البيانات). */
  icon: string | null;
}

export interface SectionTilesProps {
  tiles: SectionTile[];
  /** فتح القسم (M-03). */
  onOpenCategory: (tile: SectionTile) => void;
  /** فتح «كل الأقسام» (M-02) — البلاطة الأخيرة دائماً. */
  onOpenAllCategories: () => void;
}

export function SectionTiles({ tiles, onOpenCategory, onOpenAllCategories }: SectionTilesProps) {
  const AllIcon = ALL_CATEGORIES_TILE_ICON;
  return (
    <nav
      className="market-tiles"
      data-testid="market-section-tiles"
      role="group"
      aria-label={t("mk.a11y.sections")}
    >
      {tiles.map(tile => {
        const Icon = categoryIconByName(tile.icon);
        return (
          <button
            key={tile.id}
            type="button"
            className="market-tile"
            onClick={() => onOpenCategory(tile)}
            aria-label={tile.nameFull}
          >
            <Icon size={24} strokeWidth={1.5} aria-hidden="true" />
            <span className="market-tile__name">{tile.nameShort}</span>
          </button>
        );
      })}
      <button
        type="button"
        className="market-tile"
        onClick={onOpenAllCategories}
        data-testid="market-tile-all"
        aria-label={t("mk.s.all_categories")}
      >
        <AllIcon size={24} strokeWidth={1.5} aria-hidden="true" />
        <span className="market-tile__name">{t("mk.s.all_categories")}</span>
      </button>
    </nav>
  );
}
