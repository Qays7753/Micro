/** @vitest-environment jsdom */
/**
 * G-01 «كيف تريد استعمال Micro؟» (خطة التسليم 3أ): الخيارات الثلاثة
 * بعناوينها وشروحها، و«متابعة» معطّل حتى يُختار، والمسارات (سائق → D-01
 * و«لدي مشروع» → مسار المشروع).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriverChooseRolePage } from "@/pages/delivery/DriverChooseRolePage";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/v2/choose-role",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useSearch: () => "",
  useParams: () => ({}),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("G-01 اختيار الدور", () => {
  it("يعرض الخيارات الثلاثة بعناوينها وشروحها و«متابعة» معطلاً", () => {
    render(<DriverChooseRolePage />);
    expect(screen.getByText("كيف تريد استعمال Micro؟")).toBeTruthy();
    expect(screen.getByText("لدي مشروع")).toBeTruthy();
    expect(screen.getByText("سائق")).toBeTruthy();
    expect(screen.getByText("الاثنان")).toBeTruthy();
    expect(screen.getByText("أوصّل طلبات لأصحاب المشاريع.")).toBeTruthy();
    expect(screen.getByTestId("g01-continue")).toHaveProperty("disabled", true);
  });

  it("اختيار «سائق» يفعّل المتابعة ويفتح D-01", () => {
    render(<DriverChooseRolePage />);
    fireEvent.click(screen.getByTestId("g01-option-driver"));
    expect(screen.getByTestId("g01-continue")).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByTestId("g01-continue"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/driver/apply");
  });

  it("اختيار «لدي مشروع» يذهب لمسار المشروع", () => {
    render(<DriverChooseRolePage />);
    fireEvent.click(screen.getByTestId("g01-option-project"));
    fireEvent.click(screen.getByTestId("g01-continue"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/");
  });
});
