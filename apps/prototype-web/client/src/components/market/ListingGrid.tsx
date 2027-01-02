/**
 * ListingGrid — شبكة بطاقات الإعلان (الموجة 1؛ مواصفة الشاشات §9 و0.7):
 * عمودان دائماً، وست بطاقات هيكل عند التحميل الأول (بلا مؤشر دوار)،
 * وتحميل تلقائي عند الاقتراب من نهاية الشبكة (مراقب تقاطع على حارسة)،
 * وعند فشل المزيد سطر «تعذّر تحميل المزيد.» وزر «أعد المحاولة».
 * مساحة أسفل الشريط في آخر المحتوى تتركها الشاشات (TabBar ظاهر فيها).
 */

import { useEffect, useRef } from "react";
import { LoadingState } from "@/components/primitives";
import { t } from "@/application/market/strings";
import { ListingCard, type ListingCardData } from "./ListingCard";

export interface ListingGridProps {
  listings: ListingCardData[];
  /** التحميل الأول: ست بطاقات هيكل بلا مؤشر دوار (0.7). */
  initialLoading: boolean;
  /** هل بقي المزيد بعد الصفحة المحمّلة؟ */
  hasMore: boolean;
  /** جارٍ تحميل صفحة إضافية. */
  moreLoading: boolean;
  /** فشل تحميل المزيد — سطر وزر إعادة المحاولة. */
  moreError: boolean;
  onOpenListing: (listing: ListingCardData) => void;
  onLoadMore: () => void;
  /** «الآن» للاختبار — يمرر للبطاقات. */
  now?: number;
  /* ─── سوق-34 (أمر باقي السوق): الحفظ من البطاقة في كل شبكات التصفح —
   * بلا onSave يبقى الزر معطلاً كما كان (توافق أسطح الموجات السابقة). ─── */
  /** محفوظ؟ — من المخزن المشترك لكل شبكة. */
  savedOf?: (listing: ListingCardData) => boolean;
  /** تبديل الحفظ من البطاقة (المسجل ينفّذ فوراً والزائر يرى ورقة الدخول). */
  onSave?: (listing: ListingCardData) => void;
  /* ف32: إعلان تحت البطاقة (مثل «حُفظ في المحفوظة» بعد حفظه بيده). */
  noticeOf?: (listing: ListingCardData) => { label: string } | null;
}

const SKELETON_COUNT = 6;

export function ListingGrid({
  listings,
  initialLoading,
  hasMore,
  moreLoading,
  moreError,
  onOpenListing,
  onLoadMore,
  now,
  savedOf,
  onSave,
  noticeOf,
}: ListingGridProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = sentinelRef.current;
    if (element === null || !hasMore || moreLoading || moreError || initialLoading) return;
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            observer.disconnect();
            onLoadMore();
            break;
          }
        }
      },
      { rootMargin: "0px 0px 320px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, moreLoading, moreError, initialLoading, onLoadMore]);

  /* 6.6 (SYS-46): التحميل بمكوّن التحميل الواحد — role=status ونص ظاهر
   * فوق العنقود الهيكلية؛ الحمل يعرض الشبكة بدورها الكنوني. */
  if (initialLoading) {
    return (
      <div className="market-grid-wrap">
        <LoadingState className="market-grid" data-testid="market-grid" label={t("mk.load.loading")}>
          {Array.from({ length: SKELETON_COUNT }, (_, index) => (
            <div className="market-skeleton" key={index} aria-hidden="true" data-testid="market-skeleton">
              <div className="market-skeleton__image" />
              <div className="market-skeleton__line market-skeleton__line--title" />
              <div className="market-skeleton__line market-skeleton__line--price" />
              <div className="market-skeleton__line" />
              <div className="market-skeleton__line market-skeleton__line--short" />
            </div>
          ))}
        </LoadingState>
      </div>
    );
  }
  return (
    <div className="market-grid-wrap">
      <div className="market-grid" data-testid="market-grid" role="group" aria-label={t("mk.a11y.grid")}>
        {listings.map(listing => (
          <ListingCard
            key={listing.id}
            listing={listing}
            onOpen={onOpenListing}
            now={now}
            saved={savedOf === undefined ? undefined : savedOf(listing)}
            onSave={onSave === undefined ? undefined : () => onSave(listing)}
            notice={noticeOf === undefined ? null : noticeOf(listing)}
          />
        ))}
        {!initialLoading && hasMore ? (
          <div className="market-grid__sentinel" ref={sentinelRef} aria-hidden="true" />
        ) : null}
        {moreError ? (
          <div className="market-grid__more-error" role="alert">
            <span>{t("mk.load.more_error")}</span>
            <button type="button" className="market-grid__more-retry" onClick={onLoadMore}>
              {t("mk.load.retry")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
