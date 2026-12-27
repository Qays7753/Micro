/**
 * MarketRowsSkeleton — سوق-68 (أمر باقي السوق): هيكل تحميل لصفوف
 * القوائم (إعلاناتي والمحفوظة والتنبيهات) — أعمدة رمادية هادئة بلا نص
 * ولا رسالة تحميل، وأول صف يلمح لما هو قادم. سكة (aria-hidden) لا تُعلن
 * للقارئ الشاشي شيئاً.
 */
export function MarketRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="market-skeleton" aria-hidden="true" data-testid="market-rows-skeleton">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="market-skeleton__row">
          <span className="market-skeleton__thumb" />
          <div className="market-skeleton__lines">
            <span className="market-skeleton__line market-skeleton__line--wide" />
            <span className="market-skeleton__line market-skeleton__line--mid" />
          </div>
        </div>
      ))}
    </div>
  );
}
