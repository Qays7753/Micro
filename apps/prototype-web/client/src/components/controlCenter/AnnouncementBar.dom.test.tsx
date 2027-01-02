/** @vitest-environment jsdom */
/**
 * مركز التحكم (أمر 2/1/2027 — البند 4): رسالة المستخدمين على الشاشة.
 * تظهر مرة واحدة أعلى التطبيق، وتُغلق، ولا تعود على الجهاز نفسه إلا إذا
 * تغيّر نصها؛ وتُعرض نصاً عادياً (روابط وشيفرة كنص).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnnouncementBar } from "@/components/controlCenter/AnnouncementBar";

const sessionState = vi.hoisted(() => ({ session: { switches: { announcement: null as object | null } } }));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    session: sessionState.session,
    loading: false,
    failed: false,
    refresh: vi.fn(),
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));

function announce(text: string): void {
  sessionState.session = { switches: { announcement: { text, startAt: null, endAt: null } } };
}

beforeEach(() => {
  localStorage.clear();
  sessionState.session = { switches: { announcement: null } };
});

afterEach(() => cleanup());

describe("البند 4 — رسالة المستخدمين", () => {
  it("بلا رسالة نشطة: لا شيء يظهر", () => {
    render(<AnnouncementBar />);
    expect(screen.queryByTestId("announcement-bar")).toBeNull();
  });

  it("نشطة: يظهر النص؛ وبعد الإغلاق يختفي ولا يعود على الجهاز نفسه", () => {
    announce("صيانة يوم الجمعة.");
    const first = render(<AnnouncementBar />);
    expect(screen.getByTestId("announcement-text").textContent).toBe("صيانة يوم الجمعة.");
    fireEvent.click(screen.getByTestId("announcement-close"));
    expect(screen.queryByTestId("announcement-bar")).toBeNull();
    first.unmount();
    /* تحميل جديد للتطبيق على الجهاز نفسه: ما زالت مغلقة. */
    render(<AnnouncementBar />);
    expect(screen.queryByTestId("announcement-bar")).toBeNull();
  });

  it("بعد تعديل النص تظهر مرة أخرى، ثم تُغلق بالنص الجديد", () => {
    announce("النص الأول.");
    const first = render(<AnnouncementBar />);
    fireEvent.click(screen.getByTestId("announcement-close"));
    first.unmount();
    announce("النص الثاني بعد التعديل.");
    render(<AnnouncementBar />);
    expect(screen.getByTestId("announcement-text").textContent).toBe("النص الثاني بعد التعديل.");
    fireEvent.click(screen.getByTestId("announcement-close"));
    expect(screen.queryByTestId("announcement-bar")).toBeNull();
    /* النص القديم لو عاد يُعدّ مغلقًا أيضاً؟ لا: العلامة للنص الأخير فقط،
       والقاعدة «لا تعود إلا إذا تغيّر نصها» تحفظ للنص الحالي. */
  });

  it("نص عادي: الروابط والشيفرة تظهر كنص لا كعناصر", () => {
    announce("اقرأ <b>هذا</b> على https://example.test?a=1&b=2");
    render(<AnnouncementBar />);
    const bar = screen.getByTestId("announcement-bar");
    expect(bar.textContent).toContain("اقرأ <b>هذا</b> على https://example.test?a=1&b=2");
    expect(bar.querySelector("b")).toBeNull();
    expect(bar.querySelector("a")).toBeNull();
  });
});
