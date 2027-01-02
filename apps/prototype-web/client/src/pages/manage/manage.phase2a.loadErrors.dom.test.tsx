/** @vitest-environment jsdom */

/*
 * #26/#27 (المرحلة 2-أ — أمر المالك 26/12/2026): أخطاء التحميل وانقطاع النت
 * في صفحات مانج — القبول الحرفي لكل صفحة من الإحدى عشرة التي كانت تحوّل أي
 * خطأ غير شبكي إلى /manage/start (جذر M-49: فشل طلب واحد بـ500/503 يوهم
 * صاحب المشروع أن بياناته ضاعت):
 *  - خطأ 500 ← رسالة خطأ بلا انتقال.
 *  - 401 ← الصفحة تستدعي refresh من useNetworkSession فتظهر شاشة الدخول
 *    الموجودة (NetworkSessionGate — تغطية عرضها في RequireNetworkSession
 *    نفسها) — ولا انتقال إلى /manage/start.
 *  - 404 manage_v2_project وحده ← صفحة البداية.
 * الانقطاع (E-OFFLINE بلا انتقال) مغطى باختبارات الصفحات القائمة،
 * والطلبات ومنتجاتي وصفحة الطلب في ملفات اختبارها.
 */
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NowPage from "@/pages/manage/NowPage";
import FinancePage from "@/pages/manage/FinancePage";
import IncomePage from "@/pages/manage/IncomePage";
import ActivityPage from "@/pages/manage/ActivityPage";
import BalancesPage from "@/pages/manage/BalancesPage";
import BoxesPage from "@/pages/manage/BoxesPage";
import BoxMergePage from "@/pages/manage/BoxMergePage";
import BoxSplitPage from "@/pages/manage/BoxSplitPage";
import PositionPage from "@/pages/manage/PositionPage";
import ReconcilePage from "@/pages/manage/ReconcilePage";
import SourcesPage from "@/pages/manage/SourcesPage";
import { ApiError } from "@/application/network";
import * as api from "@/application/manage/api";

const navigate = vi.fn();
/* #26/#27: الصفحات تستدعي refresh عند 401 — مقبوض هنا للتوكيد عليه؛ عرض
 * شاشة الدخول نفسها عهدته إلى اختبارات البوابة (RequireNetworkSession). */
const refreshSession = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("wouter", () => ({
  useLocation: () => ["/manage", navigate],
  useSearch: () => "",
}));
vi.mock("@/app/useNetworkSession", () => ({
  useNetworkSession: () => ({
    loading: false,
    failed: false,
    session: { authenticated: true },
    refresh: refreshSession,
    signIn: vi.fn(),
    signOutAndRefresh: vi.fn(),
  }),
}));
vi.mock("@/application/time", () => ({
  todayInAmman: () => "2026-11-29",
}));
vi.mock("@/application/manage/api", async importOriginal => {
  /* خرائط الأخطاء (ومنها الدالة المشتركة classifyManageLoadFailure) تبقى
   * حقيقية — المُموَّك وحده النداءات الشبكية، بنفس شكل استجابات الخادم. */
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    detectAbsence: vi.fn().mockResolvedValue({}),
    fetchManageProject: vi.fn(),
    fetchManageFigures: vi.fn(),
    fetchManageFiguresWithoutLists: vi.fn(),
    fetchReconciliationLog: vi.fn(),
    fetchManageSaleRows: vi.fn(),
    fetchRecentActivity: vi.fn(),
    fetchActivityLog: vi.fn(),
  };
});

const figuresApi = vi.mocked(api.fetchManageFigures);
/* أمر حدود الخطة المجانية: الشاشات بلا قوائم تستدعي الاسم الثاني، وهو هنا
 * الجواب نفسه للمحاكاة نفسها. */
vi.mocked(api.fetchManageFiguresWithoutLists).mockImplementation((...args) => figuresApi(...args));

/** مغلّفات الخادم الموحّد كما ترسلها واجهات العامل فعلاً (apiClient). */
const INTERNAL_MESSAGE = "حدث خطأ غير متوقع. حاول مرة أخرى.";
const serverError = () => new ApiError(500, { code: "internal_error", message: INTERNAL_MESSAGE });
const unauthorized = () =>
  new ApiError(401, { code: "unauthorized", message: "يتطلب هذا القسم تسجيل الدخول." });
const noProject = () =>
  new ApiError(404, {
    code: "not_found",
    message: "العنصر غير موجود أو غير متاح لحسابك.",
    details: { surface: "manage_v2_project" },
  });

/** الصفحات الإحدى عشرة — كلها تحمّل الأشكال عبر fetchManageFigures (مباشرة
 * أو ضمن Promise.all)، فرفضُها وحده يبلغ catch التحميل في كل واحدة. */
const PAGES: ReadonlyArray<{ key: string; node: React.ReactNode }> = [
  { key: "مشروعي الآن (NowPage)", node: <NowPage /> },
  { key: "المالية (FinancePage)", node: <FinancePage /> },
  { key: "الدخل (IncomePage)", node: <IncomePage /> },
  { key: "الحركات (ActivityPage)", node: <ActivityPage /> },
  { key: "الرصيد (BalancesPage)", node: <BalancesPage /> },
  { key: "الصناديق (BoxesPage)", node: <BoxesPage /> },
  { key: "دمج الصندوقين (BoxMergePage)", node: <BoxMergePage /> },
  { key: "فصل الصندوقين (BoxSplitPage)", node: <BoxSplitPage /> },
  { key: "المركز المالي (PositionPage)", node: <PositionPage /> },
  { key: "المطابقة (ReconcilePage)", node: <ReconcilePage /> },
  { key: "مصادر المال (SourcesPage)", node: <SourcesPage /> },
];

describe("#26/#27 (المرحلة 2-أ) — أخطاء التحميل في صفحات مانج الإحدى عشرة", () => {
  afterEach(() => {
    cleanup();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  for (const page of PAGES) {
    describe(page.key, () => {
      it("خطأ 500: رسالة خطأ بلا انتقال", async () => {
        figuresApi.mockRejectedValueOnce(serverError());
        render(page.node);
        expect(await screen.findByText(INTERNAL_MESSAGE)).toBeTruthy();
        expect(navigate).not.toHaveBeenCalledWith("/manage/start");
      });

      it("401: استدعاء refresh (شاشة الدخول الموجودة) — لا انتقال إلى /manage/start", async () => {
        figuresApi.mockRejectedValueOnce(unauthorized());
        render(page.node);
        await waitFor(() => expect(refreshSession).toHaveBeenCalled());
        expect(navigate).not.toHaveBeenCalledWith("/manage/start");
      });

      it("404 manage_v2_project: صفحة البداية وحدها", async () => {
        figuresApi.mockRejectedValueOnce(noProject());
        render(page.node);
        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/manage/start"));
      });
    });
  }
});
