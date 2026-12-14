/**
 * LocationSheetRows — سوق Micro (الموجة 2 — أمر docs/market/orders/wave-2.md
 * الخطوة 5): صفوف منطقة M-08 المشتركة بين صفحة المدينة والنافذة المقصوصة —
 * صف المنطقة (Checkbox في filter وradio في picker والعدد «(84)» والصفرية
 * معطلة)، واسم الإبراز المطابق (body-strong — market-loc-match)، والنافذة
 * المقصوصة فوق ارتفاع صف ثابت 48px (223 صفاً بلا مكتبة جديدة — M-08
 * «الأداء»). قسمة الملف الأصلية (LocationSheet.tsx) بأمر المالك — الفصل
 * لا الإرساء.
 */
import { Fragment } from "react";
import { MARKET_ICONS } from "./marketIcons";
import {
  highlightRange,
  VIRTUAL_ROW_HEIGHT,
  virtualFirstRow,
  virtualWindow,
  type AreaRowItem,
  type LocationFilterSelection,
  type LocationPick,
  type LocationSheetMode,
} from "./locationSheetTypes";

/** الاسم مع إبراز المطابقة بـbody-strong (المواصفة M-08 §1257). */
export function HighlightedName({ name, query }: { name: string; query: string }) {
  const range = highlightRange(name, query);
  if (range === null) return <>{name}</>;
  const [start, end] = range;
  return (
    <>
      {name.slice(0, start)}
      <b className="market-loc-match">{name.slice(start, end)}</b>
      {name.slice(end)}
    </>
  );
}

interface AreaRowProps {
  area: AreaRowItem;
  query: string;
  mode: LocationSheetMode;
  checked: boolean;
  onToggleArea: (areaId: number) => void;
  onPick?: (pick: LocationPick) => void;
}

/** صف المنطقة الواحد (المواصفة M-08 §1254): filter مربع وعدد؛ picker راديو
 * والضغط يختار ويغلق؛ الصفرية معطلة في filter وحده. */
export function AreaRow({ area, query, mode, checked, onToggleArea, onPick }: AreaRowProps) {
  const disabled = mode === "filter" && area.count === 0;
  const showCount = mode === "filter";
  return (
    <button
      type="button"
      className={disabled ? "market-filter-row market-filter-row--disabled" : "market-filter-row"}
      role={mode === "picker" ? "radio" : "checkbox"}
      aria-checked={checked}
      aria-disabled={disabled === true ? true : undefined}
      disabled={disabled === true}
      data-testid={`market-loc-area-${area.areaId}`}
      onClick={() => {
        if (mode === "picker") {
          onPick?.({ cityId: area.city.id, areaId: area.areaId });
          return;
        }
        onToggleArea(area.areaId);
      }}
    >
      <span
        className={mode === "picker" ? "market-filter-row__dot" : "market-filter-row__box"}
        aria-hidden="true"
      >
        {mode !== "picker" && checked ? <MARKET_ICONS.check size={16} strokeWidth={2} /> : null}
      </span>
      <span className="market-filter-row__label">
        <HighlightedName name={area.areaName} query={query} />
      </span>
      {showCount ? <span className="market-filter-row__count">({area.count})</span> : null}
    </button>
  );
}

interface VirtualAreaRowsProps {
  rows: { letter: string | null; area: AreaRowItem }[];
  mode: LocationSheetMode;
  working: LocationFilterSelection;
  onToggleArea: (areaId: number) => void;
  onPick?: (pick: LocationPick) => void;
  scrollTop: number;
  query: string;
}

/** نافذة مقصوصة على التمرير (223 صفاً بلا مكتبة جديدة — M-08 الأداء):
 * ارتفاع صف ثابت 48px، وتُعرض نافذة الصفوف حول scrollTop مع فراغين علوياً
 * وسفلياً بارتفاعين صحيحين (فرق القياس عن مكتبة كاملة موثق في تقرير
 * الموجة)، وعنوان الحرف يُرسم فوق صف منطقه فيثبت عند التمرير (sticky). */
export function VirtualAreaRows({
  rows,
  mode,
  working,
  onToggleArea,
  onPick,
  scrollTop,
  query,
}: VirtualAreaRowsProps) {
  const first = virtualFirstRow(scrollTop);
  const windowSize = virtualWindow();
  const visible = rows.slice(first, first + windowSize);
  const topSpacer = first * VIRTUAL_ROW_HEIGHT;
  const bottomSpacer = Math.max(0, (rows.length - (first + visible.length)) * VIRTUAL_ROW_HEIGHT);
  return (
    <div
      className="market-loc-virtual"
      data-testid="market-loc-virtual"
      style={{ minHeight: `${rows.length * VIRTUAL_ROW_HEIGHT}px` }}
    >
      {topSpacer > 0 ? <div style={{ height: `${topSpacer}px` }} aria-hidden="true" /> : null}
      {visible.map(row => (
        <Fragment key={`a-${row.area.areaId}`}>
          {row.letter !== null ? <p className="market-loc-letter">{row.letter}</p> : null}
          <AreaRow
            area={row.area}
            query={query}
            mode={mode}
            checked={working.areaIds.includes(row.area.areaId)}
            onToggleArea={onToggleArea}
            onPick={onPick}
          />
        </Fragment>
      ))}
      {bottomSpacer > 0 ? <div style={{ height: `${bottomSpacer}px` }} aria-hidden="true" /> : null}
    </div>
  );
}
