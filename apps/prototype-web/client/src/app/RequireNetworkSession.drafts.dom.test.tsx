/** @vitest-environment jsdom */
/**
 * أمر أساس قالب النماذج المشترك 2/1/2027 (البند 4 — مراجعة الـDiff):
 * مسودة النموذج في ذاكرة التبويب لا تعود لحساب آخر يسجّل على التبويب نفسه.
 */
import React, { useEffect } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkSessionGate } from "@/app/RequireNetworkSession";
import { clearFormDrafts, markSessionExpired, rememberFormDraft, takeFormDraft } from "@/application/manage";

const sessionMock = vi.hoisted(() => ({
  current: {
    loading: false,
    failed: false,
    session: { authenticated: true, identity: { email: "first@micro.invalid", displayName: "الأول" } },
    refresh: vi.fn(),
    signIn: vi.fn(),
  },
}));
vi.mock("@/app/useNetworkSession", () => ({ useNetworkSession: () => sessionMock.current }));
vi.mock("wouter", async () => {
  const ReactModule = await import("react");
  return {
    useLocation: () => ["/manage/op/expense", vi.fn()],
    Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
      ReactModule.createElement("a", { href }, children),
  };
});

const taken: Array<unknown> = [];
function Probe() {
  useEffect(() => {
    taken.push(takeFormDraft("op/expense"));
  }, []);
  return <section>نموذج</section>;
}

beforeEach(() => {
  taken.length = 0;
  clearFormDrafts();
  sessionMock.current.session = {
    authenticated: true,
    identity: { email: "first@micro.invalid", displayName: "الأول" },
  };
});
afterEach(() => {
  cleanup();
  clearFormDrafts();
});

describe("NetworkSessionGate — المسودات لا تعبر الحسابات", () => {
  it("الحساب نفسه بعد انتهاء الجلسة: مسودته تعود", () => {
    rememberFormDraft("op/expense", ["كهرباء", "12.000"]);
    markSessionExpired();
    render(
      <NetworkSessionGate>
        <Probe />
      </NetworkSessionGate>,
    );
    expect(taken).toEqual([{ values: ["كهرباء", "12.000"] }]);
  });

  it("حساب آخر على التبويب نفسه: مسودة الحساب الأول لا تُرى", () => {
    /* البوابة مركّبة والحساب الأول مسجّل (نموذجه ليس مفتوحاً الآن). */
    const view = render(
      <NetworkSessionGate>
        <section>صفحة</section>
      </NetworkSessionGate>,
    );
    /* كتب الحساب الأول ثم انتهت جلسته — مسودته في الذاكرة. */
    rememberFormDraft("op/expense", ["كهرباء", "12.000"]);
    markSessionExpired();
    /* دخل حساب آخر على التبويب نفسه وفتح النموذج. */
    sessionMock.current.session = {
      authenticated: true,
      identity: { email: "second@micro.invalid", displayName: "الثاني" },
    };
    view.rerender(
      <NetworkSessionGate>
        <Probe />
      </NetworkSessionGate>,
    );
    expect(taken).toEqual([null]);
  });
});
