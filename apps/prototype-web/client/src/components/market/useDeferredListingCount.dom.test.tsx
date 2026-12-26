/** @vitest-environment jsdom */
/**
 * سوق-2 (أمر المالك 25/12/2026 — المرحلة 1-ب): السوق لا يرسل طلبات عد بلا
 * توقف. الجذر: useDeferredListingCount كان يعتمد على هوية كائن params في
 * أثر التأثير `[params]`، والمستدعون (أوراق الفلتر) يمرون كائناً جديداً في
 * كل رسم، وكل رد يغيّر حالة الخطاف نفسه (loading/count) فيُعاد الرسم
 * فيبدأ طلب جديد — 6 طلبات في الثانية بلا لمس حتى يُحظر عنوان الـIP
 * كاملاً (429 «تعذّر تحميل السوق.»).
 *
 * القبول كما في الأمر: صفحة قسم ساكنة لا ترسل شيئاً (الأوراق مغلقة =
 * params=null)، والورقة المفتوحة بلا لمس ترسل طلباً واحداً على الأكثر،
 * وكل تغيير اختيار طلباً واحداً — مهما أعيد الرسم وبأي هوية كائن جديدة.
 */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDeferredListingCount } from "./useDeferredListingCount";
import { FilterSheet } from "./FilterSheet";
import { browseV2Listings } from "@/application/market";
import type { BrowseListingsParams } from "@/application/market";

vi.mock("@/application/market", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/market")>();
  return {
    ...actual,
    browseV2Listings: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/* مكوّن يستعمل الخطاف كما تفعل الأوراق: يمرر كائناً جديداً في كل رسم
 * (هوية جديدة) بنفس القيم — نمط {...countParams, ...} الحرفي في الأوراق. */
function Harness({ params }: { params: BrowseListingsParams | null }) {
  useDeferredListingCount(params === null ? null : { ...params }, 7);
  return <div data-testid="harness" />;
}

/* مكوّن يعيد الرسم عند كل رد (كما تفعل الأوراق: حالتها تتغير بالرد) —
 * يحاكي سلوك الصفحة الحية الذي أطلق الحلقة القديمة. */
function LoopHarness({ params }: { params: BrowseListingsParams | null }) {
  const [extra, setExtra] = useState(0);
  useDeferredListingCount(params === null ? null : { ...params }, 7);
  /* إعادة رسم دورية كما يفعل وصول الردود — الحلقة القديمة كانت تتغذى
   * منها: كل رد حالة جديدة فرسم جديد فطلب جديد. */
  React.useEffect(() => {
    const timer = setInterval(() => setExtra(value => value + 1), 100);
    return () => clearInterval(timer);
  }, []);
  return <div data-testid="loop-harness">{extra}</div>;
}

const PARAMS: BrowseListingsParams = { q: null, categoryIds: [10] };

beforeEach(() => {
  vi.mocked(browseV2Listings).mockImplementation(
    async () => ({ total: 42, items: [], hasMore: false, nextCursor: null }) as never,
  );
});

describe("سوق-2: useDeferredListingCount لا يرسل بلا توقف", () => {
  it("نفس القيم بكائن جديد كل رسم = طلب واحد فقط مهما أُعيد الرسم", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<LoopHarness params={PARAMS} />);
    /* 10 ثوانٍ من إعادة الرسم المستمرة (نمط الحلقة القديمة) */
    await vi.advanceTimersByTimeAsync(10_000);
    const calls = vi.mocked(browseV2Listings).mock.calls;
    expect(calls.length).toBe(1);
    expect(calls[0]![0]).toMatchObject({ limit: 1, categoryIds: [10] });
    vi.useRealTimers();
  });

  it("null (الورقة مغلقة) = صفر طلبات", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<LoopHarness params={null} />);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(0);
    vi.useRealTimers();
  });

  it("تغيير القيمة يرسل طلباً واحداً جديداً، والقيمة نفسها لا تعيد الإرسال", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { rerender } = render(<Harness params={PARAMS} />);
    await vi.advanceTimersByTimeAsync(600);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(1);

    /* كائن جديد بالقيم نفسها — لا طلب */
    rerender(<Harness params={{ ...PARAMS }} />);
    await vi.advanceTimersByTimeAsync(600);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(1);

    /* قيمة جديدة — طلب واحد بالضبط (وليس لكل لمسة أو لكل رسم) */
    rerender(<Harness params={{ q: "كرتون", categoryIds: [10] }} />);
    await vi.advanceTimersByTimeAsync(600);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(2);

    /* تغييرات سريعة متتالية داخل مهلة التأخير — الطلب الأخير وحده */
    rerender(<Harness params={{ q: "أكياس", categoryIds: [10] }} />);
    rerender(<Harness params={{ q: "أكياس شفافة", categoryIds: [10] }} />);
    await vi.advanceTimersByTimeAsync(600);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(3);
    vi.useRealTimers();
  });
});

describe("سوق-2: الأوراق المغلقة لا ترسل طلبات عد إطلاقاً", () => {
  it("FilterSheet مغلقة مع countParams = صفر طلبات؛ والمفتوحة طلب واحد، ولكل اختيار طلب واحد", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { rerender } = render(
      <FilterSheet
        open={false}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[
          { key: "cash", label: "نقداً", count: 9 },
          { key: "deferred", label: "آجل", count: 4 },
        ]}
        selected={[]}
        onApply={() => undefined}
        countDimension="paymentMethods"
        countParams={{ q: null }}
        initialCount={12}
      />,
    );
    /* صفحة ساكنة 10 ثوانٍ والورقة مغلقة: صفر طلبات limit=1 */
    await vi.advanceTimersByTimeAsync(10_000);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(0);

    /* فتح الورقة بلا لمس: طلب واحد على الأكثر */
    rerender(
      <FilterSheet
        open={true}
        onDismiss={() => undefined}
        title="طرق الدفع"
        kind="multi"
        rows={[
          { key: "cash", label: "نقداً", count: 9 },
          { key: "deferred", label: "آجل", count: 4 },
        ]}
        selected={[]}
        onApply={() => undefined}
        countDimension="paymentMethods"
        countParams={{ q: null }}
        initialCount={12}
      />,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(1);

    /* كل تغيير اختيار طلباً واحداً بالضبط */
    fireEvent.click(screen.getByTestId("market-filter-row-cash"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(2);
    fireEvent.click(screen.getByTestId("market-filter-row-deferred"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(vi.mocked(browseV2Listings).mock.calls.length).toBe(3);
    vi.useRealTimers();
  });
});
