/** @vitest-environment jsdom */
/**
 * G-04 — تبديل الواجهة (خطة التسليم 2أ بند 7): المبدّل يظهر فقط لمن له
 * أكثر من واجهة (مشروعان، أو مشروع وسائق)، الصفوف تحمل الاسم والعدد
 * والمختار عليه ✓، و«قدّم كسائق» يظهر لغير السائق ويفتح D-01 عبر النداء.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasMultipleInterfaces,
  ProjectSwitcher,
  type ProjectSwitcherProps,
} from "@/components/delivery/ProjectSwitcher";
import type { DeliveryV2Project } from "@/application/delivery";

function project(ordinal: number, name: string): DeliveryV2Project {
  return { id: `prj-${ordinal}`, name, ordinal, manageEnabled: true, createdAt: 1 };
}

const callbacks: Pick<
  ProjectSwitcherProps,
  "onSelectProject" | "onSelectDriver" | "onStartDriverApplication"
> = {
  onSelectProject: vi.fn(),
  onSelectDriver: vi.fn(),
  onStartDriverApplication: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("G-04 ProjectSwitcher", () => {
  it("يظهر فقط لمن له أكثر من واجهة", () => {
    expect(hasMultipleInterfaces([project(1, "أ")], null)).toBe(false);
    expect(hasMultipleInterfaces([project(1, "أ"), project(2, "ب")], null)).toBe(true);
    expect(hasMultipleInterfaces([project(1, "أ")], "accepted")).toBe(true);
    expect(hasMultipleInterfaces([], "under_review")).toBe(false);
  });

  it("يعرض المشروعين بعدّ «بانتظار قرارك» والمختار بعلامة", () => {
    const projects = [project(1, "مشروعي الأول"), project(2, "مشروعي الثاني")];
    render(
      <ProjectSwitcher
        projects={projects}
        driverStatus={null}
        pendingByProject={{ "prj-1": 3 }}
        activeInterface="prj-1"
        {...callbacks}
      />,
    );
    expect(screen.getByText("مشروعي الأول")).toBeTruthy();
    expect(screen.getByText("مشروعي الثاني")).toBeTruthy();
    expect(screen.getByText("3 بانتظار قرارك")).toBeTruthy();
    expect(screen.getByTestId("switcher-project-1").dataset.active).toBe("true");
    expect(screen.getByTestId("switcher-project-2").dataset.active).toBe("false");
    // لغير السائق: صف «قدّم كسائق»
    const become = screen.getByTestId("switcher-become-driver");
    expect(become.textContent).toBe("قدّم كسائق");
    fireEvent.click(become);
    expect(callbacks.onStartDriverApplication).toHaveBeenCalledTimes(1);
  });

  it("اختيار مشروع يستدعي النداء بالمشروع الصحيح", () => {
    const projects = [project(1, "أ"), project(2, "ب")];
    render(
      <ProjectSwitcher projects={projects} driverStatus={null} activeInterface="prj-2" {...callbacks} />,
    );
    fireEvent.click(screen.getByTestId("switcher-project-2"));
    expect(callbacks.onSelectProject).toHaveBeenCalledWith(projects[1]);
  });

  it("صف السائق: «طلبات جديدة» عند القبول و«قيد المراجعة» بعده", () => {
    const { rerender } = render(
      <ProjectSwitcher
        projects={[project(1, "أ")]}
        driverStatus="accepted"
        newRequestsCount={5}
        activeInterface="prj-1"
        {...callbacks}
      />,
    );
    expect(screen.getByText("5 طلبات جديدة")).toBeTruthy();
    fireEvent.click(screen.getByTestId("switcher-driver"));
    expect(callbacks.onSelectDriver).toHaveBeenCalledTimes(1);

    rerender(
      <ProjectSwitcher
        projects={[project(1, "أ")]}
        driverStatus="under_review"
        activeInterface="prj-1"
        {...callbacks}
      />,
    );
    expect(screen.getByText("تقديمك قيد المراجعة")).toBeTruthy();
    expect(screen.queryByText(/طلقات جديدة/)).toBeNull();
  });
});
