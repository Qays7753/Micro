/**
 * SortSheet — سوق Micro — الموجة 2 (أمر docs/market/orders/wave-2.md
 * الخطوة 6؛ المواصفة M-07/2.2.5): ورقة الترتيب «ترتيب النتائج» — اختيار
 * واحد: «الأحدث»، و«الأقرب» وتحته caption «إلى {المدينة}» أو «حدّد
 * منطقتك أولاً» بلا «منطقتي»، و«الأكثر تواصلاً» وتحته «في آخر 30 يوماً»
 * (3.10). الاختيار يطبّق ويغلق؛ و«الأقرب» بلا «منطقتي» يبدأ السؤال (3.8 —
 * M-08 بوضع picker بعنوان «أين مشروعك؟») ثم يطبّق.
 * `SortButton` (سطر النتائج 2.2.2): زر الترتيب بأسمية الخيار الحالي —
 * يفتح هذه الورقة.
 */

import { useEffect, useRef, useState } from "react";
import { tf, t } from "@/application/market/strings";
import type { MarketSort, MarketCityDto } from "@/application/market";
import { MarketSheet } from "./MarketSheet";
import { RadioRow } from "./FilterRows";
import { LocationSheet, type LocationPick } from "./LocationSheet";

export interface SortSheetProps {
  open: boolean;
  onDismiss: () => void;
  current: MarketSort;
  /** اسم مدينة «منطقتي» — null بلا موقع محفوظ (كابشن «حدّد منطقتك أولاً»). */
  myCityName: string | null;
  cities: MarketCityDto[];
  /** يحفظ «منطقتي» (خادم للمسجل / رابط للزائر) — يعود بالاختيار. */
  onSaveMyLocation: (pick: LocationPick) => Promise<void> | void;
  onSortChange: (sort: MarketSort) => void;
}

export function SortSheet({
  open,
  onDismiss,
  current,
  myCityName,
  cities,
  onSaveMyLocation,
  onSortChange,
}: SortSheetProps) {
  /* سؤال «أين مشروعك؟» فوق الورقة — «الأقرب» بلا «منطقتي» (M-07 §3.8). */
  const [asking, setAsking] = useState(false);
  const openedRef = useRef(false);
  useEffect(() => {
    if (open && !openedRef.current) setAsking(false);
    openedRef.current = open;
  }, [open]);

  const onPickSort = (sort: MarketSort) => {
    if (sort === "nearest" && myCityName === null) {
      setAsking(true);
      return;
    }
    onDismiss();
    onSortChange(sort);
  };

  return (
    <>
      <MarketSheet title={t("mk.sort.title")} open={open} onDismiss={onDismiss} testId="market-sort-sheet">
        <div
          className="market-filter-sheet__list"
          data-testid="market-sort-sheet-rows"
          role="radiogroup"
          aria-label={t("mk.sort.title")}
        >
          <RadioRow
            row={{ key: "newest", label: t("mk.sort.newest"), count: null }}
            selected={current === "newest"}
            onSelect={() => onPickSort("newest")}
          />
          <RadioRow
            row={{
              key: "nearest",
              label: t("mk.sort.nearest"),
              caption:
                myCityName === null
                  ? t("mk.sort.nearest_need")
                  : tf("mk.sort.nearest_to", { المدينة: myCityName }),
              count: null,
            }}
            selected={current === "nearest"}
            onSelect={() => onPickSort("nearest")}
          />
          <RadioRow
            row={{
              key: "most_contacted",
              label: t("mk.sort.most_contacted"),
              caption: t("mk.sort.most_contacted_caption"),
              count: null,
            }}
            selected={current === "most_contacted"}
            onSelect={() => onPickSort("most_contacted")}
          />
        </div>
      </MarketSheet>
      <LocationSheet
        mode="picker"
        open={asking}
        onDismiss={() => setAsking(false)}
        cities={cities}
        title={t("mk.loc.where_project")}
        onPick={pick => {
          setAsking(false);
          void Promise.resolve(onSaveMyLocation(pick)).then(() => {
            onDismiss();
            onSortChange("nearest");
          });
        }}
      />
    </>
  );
}

/** زر الترتيب في سطر النتائج (2.2.2) — يفتح ورقة M-07 ويملكها. */
export function SortButton({
  current,
  myCityName,
  cities,
  onSaveMyLocation,
  onSortChange,
}: Omit<SortSheetProps, "open" | "onDismiss">) {
  const [open, setOpen] = useState(false);
  const label =
    current === "nearest"
      ? t("mk.sort.nearest")
      : current === "most_contacted"
        ? t("mk.sort.most_contacted")
        : t("mk.sort.newest");
  return (
    <>
      <button
        type="button"
        className="market-results-line__sort"
        aria-label={`${t("mk.sort.label")}: ${label}`}
        data-testid="market-sort-button"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      <SortSheet
        open={open}
        onDismiss={() => setOpen(false)}
        current={current}
        myCityName={myCityName}
        cities={cities}
        onSaveMyLocation={onSaveMyLocation}
        onSortChange={sort => {
          setOpen(false);
          onSortChange(sort);
        }}
      />
    </>
  );
}
