/** @vitest-environment jsdom */
/**
 * V-04 «مشروع جديد بسرعة» + A-15 «إيقاف حجز التوصيل للمشروع» + V-03 «بوابة
 * الدخول» (خطة التسليم 3ب): المشروع بحقل واحد ثم نموذج الحجز للسائق
 * نفسه، وإيقاف المشروع بسببه مع أثره (ر-أ7/ر-ص12)، والدخول لاحقاً يعود
 * إلى الدليل.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminProjectSuspendPage,
  DirectoryLoginPage,
  QuickProjectPage,
} from "@/pages/delivery/QuickProjectPages";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/quick-project?driver=d1",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

const serviceMocks = vi.hoisted(() => ({
  create: vi.fn(),
  projects: vi.fn(),
  suspend: vi.fn(),
}));

vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return {
    ...actual,
    createDeliveryV2Project: serviceMocks.create,
    fetchDeliveryV2Projects: serviceMocks.projects,
    suspendProjectDeliveryApi: serviceMocks.suspend,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, "", "/v2/quick-project?driver=d1");
});

afterEach(() => cleanup());

describe("V-04 مشروع جديد بسرعة", () => {
  it("الاسم القصير يرفض بـ«اكتب اسم المشروع.» قبل أي نداء للخادم", async () => {
    render(<QuickProjectPage />);
    await waitFor(() => expect(screen.getByTestId("v04-quick-project")).toBeTruthy());
    fireEvent.change(screen.getByTestId("v04-name"), { target: { value: "و" } });
    fireEvent.click(screen.getByTestId("v04-create"));
    await waitFor(() => expect(screen.getByText("اكتب اسم المشروع.")).toBeTruthy());
    expect(serviceMocks.create).not.toHaveBeenCalled();
  });

  it("الإنشاء يفتح نموذج الحجز للسائق نفسه بمشروعه الجديد", async () => {
    serviceMocks.create.mockResolvedValue({
      id: "p1",
      name: "ورشتي",
      ordinal: 1,
      manageEnabled: false,
      createdAt: 1,
    });
    render(<QuickProjectPage />);
    await waitFor(() => expect(screen.getByText("مشروعك")).toBeTruthy());
    expect(screen.getByText("يكون الحجز باسم مشروع. اكتب اسمه الآن، والباقي لاحقاً.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("v04-name"), { target: { value: "ورشتي" } });
    fireEvent.click(screen.getByTestId("v04-create"));
    await waitFor(() => expect(serviceMocks.create).toHaveBeenCalledWith("ورشتي"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/booking/new?driver=d1&project=p1");
  });
});

describe("A-15 إيقاف حجز التوصيل للمشروع", () => {
  it("اختيار المشروع وسببه ثم الإيقاف يعرض أثر الإلغاء (ر-أ7/ر-ص12)", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "ورشة النجارة", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    serviceMocks.suspend.mockResolvedValue({ cancelledOpenRequests: 2 });
    render(<AdminProjectSuspendPage />);
    await waitFor(() => expect(screen.getByTestId("a15-project")).toBeTruthy());
    expect(screen.getByText("إيقاف حجز التوصيل للمشروع")).toBeTruthy();
    fireEvent.change(screen.getByTestId("a15-project"), { target: { value: "p1" } });
    fireEvent.change(screen.getByTestId("a15-reason"), { target: { value: "سفر طويل" } });
    expect(screen.getByTestId("a15-suspend-btn")).not.toHaveProperty("disabled", true);
    fireEvent.click(screen.getByTestId("a15-suspend-btn"));
    await waitFor(() => expect(serviceMocks.suspend).toHaveBeenCalledWith("p1", "سفر طويل"));
    await waitFor(() => expect(screen.getByTestId("a15-done").textContent).toBe("أُلغيت 2 طلبات مفتوحة."));
  });

  it("الزر معطل ما لم يُختر مشروع ويُكتب سبب", async () => {
    serviceMocks.projects.mockResolvedValue([
      { id: "p1", name: "ورشة النجارة", ordinal: 1, manageEnabled: false, createdAt: 1 },
    ]);
    render(<AdminProjectSuspendPage />);
    await waitFor(() => expect(screen.getByTestId("a15-suspend-btn")).toBeTruthy());
    expect(screen.getByTestId("a15-suspend-btn")).toHaveProperty("disabled", true);
  });
});

describe("V-03 بوابة الدخول", () => {
  it("«ليس الآن» يعود إلى الدليل", async () => {
    serviceMocks.projects.mockResolvedValue([]);
    render(<DirectoryLoginPage />);
    await waitFor(() => expect(screen.getByTestId("v03-login")).toBeTruthy());
    expect(screen.getByText("سجّل الدخول لتحجز")).toBeTruthy();
    expect(screen.getByText("الحجز لأصحاب المشاريع. بعد الدخول تعود إلى السائق نفسه.")).toBeTruthy();
    expect(screen.getByText("المتابعة بحساب Google")).toBeTruthy();
    fireEvent.click(screen.getByTestId("v03-later"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory");
  });
});
