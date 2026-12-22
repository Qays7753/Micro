/** @vitest-environment jsdom */
/**
 * اختبارات Dom لـO-14 «من يوصّل الطلب؟» (خطة التسليم 4أ — المواصفة §8/O-14):
 * العنوان وcaption «إلى {العميل}، {المنطقة}» (الاسم والعنوان فقط من طلب
 * مانج — بلا أي مبلغ)، وقسما «المفضلون» و«استعملتهم مؤخراً»، واختيار سائق
 * يفتح O-05 معبّأ بالمستلم والعنوان، و«كل السائقين» يفتح O-01؛
 * والقسمان فارغان → فتح O-01 مباشرة.
 *
 * أمر ما قبل الإطلاق 3.2 (SYS-10 + SYS-17): المشروع يعبر الرحلة صريحًا —
 * وصلة O-14 الواصلة بمشروع تُحترم (لا تثبيت projects[0])، والدخول المباشر
 * يظهر مبدل المشروع (حتى مشروعين) والحجز يُنشأ باسم المشروع المختار.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DriverPickerPage } from "./DriverPickerPage";
import * as door from "@/application/delivery";

const wouterMocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: "/",
  search:
    "?sale=sale-7&name=%D9%85%D8%AD%D9%85%D8%AF&address=%D9%85%D8%B1%D9%83%D8%A8%20%D8%B9%D8%A8%D8%AF%D9%88%D9%86",
}));

vi.mock("wouter", () => ({
  useLocation: () => [wouterMocks.location, wouterMocks.navigate],
  useParams: () => ({}),
  useSearch: () => wouterMocks.search,
  Link: ({ children }: { children: unknown }) => children,
}));

const projectsView = [{ id: "prj-1", name: "ورشة النجارة", ordinal: 1, manageEnabled: true, createdAt: 1 }];
const twoProjectsView = [
  { id: "prj-1", name: "ورشة النجارة", ordinal: 1, manageEnabled: true, createdAt: 1 },
  { id: "prj-2", name: "مشروع المتجر", ordinal: 2, manageEnabled: true, createdAt: 2 },
];

const pickList = {
  favorites: [
    {
      driverProfileId: "drv-1",
      displayName: "أحمد الخطيب",
      driverNo: 1042,
      photoMediaId: null,
      routePriceMinor: "4000",
    },
  ],
  recent: [
    {
      driverProfileId: "drv-2",
      displayName: "سامر العمري",
      driverNo: 1043,
      photoMediaId: null,
      routePriceMinor: null,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  wouterMocks.search =
    "?sale=sale-7&name=%D9%85%D8%AD%D9%85%D8%AF&address=%D9%85%D8%B1%D9%83%D8%A8%20%D8%B9%D8%A8%D8%AF%D9%88%D9%86";
});
afterEach(cleanup);

describe("O-14 من يوصّل الطلب؟", () => {
  it("القسمان بصفوفهما وcaption العميل، واختيار سائق يفتح O-05 معبّأ (الاسم والعنوان فقط بلا مبالغ)", async () => {
    vi.spyOn(door, "fetchDeliveryV2Projects").mockResolvedValue(projectsView as never);
    vi.spyOn(door, "fetchDriverPickList").mockResolvedValue(pickList as never);
    render(<DriverPickerPage />);
    await waitFor(() => expect(screen.getAllByTestId("o14-row")).toHaveLength(2));
    expect(screen.getByText(/من يوصّل الطلب؟/)).toBeTruthy();
    expect(screen.getByTestId("o14-caption").textContent).toContain("محمد");
    expect(screen.getByTestId("o14-caption").textContent).toContain("مركب عبدون");
    expect(screen.getByTestId("o14-favorites").textContent).toContain("المفضلون");
    expect(screen.getByTestId("o14-recent").textContent).toContain("استعملتهم مؤخراً");
    fireEvent.click(screen.getAllByTestId("o14-row")[0]!);
    /* أمر ما قبل الإطلاق 3.2 (SYS-10): الاختبار القديم أثبت عمداً رابط
     * الحجز بلا project — وهو عين ما أفقر O-05 إلى المشروع فسقطت المراجعة.
     * الرابط الآن يحمل مشروع الحجز صريحًا. */
    expect(wouterMocks.navigate).toHaveBeenCalledWith(
      "/v2/booking/new?driver=drv-1&project=prj-1&sale=sale-7&name=%D9%85%D8%AD%D9%85%D8%AF&address=%D9%85%D8%B1%D9%83%D8%A8%20%D8%B9%D8%A8%D8%AF%D9%88%D9%86",
    );
  });

  it("«كل السائقين» يفتح O-01 والمشروع يرافقه", async () => {
    vi.spyOn(door, "fetchDeliveryV2Projects").mockResolvedValue(projectsView as never);
    vi.spyOn(door, "fetchDriverPickList").mockResolvedValue(pickList as never);
    render(<DriverPickerPage />);
    await waitFor(() => expect(screen.getByTestId("o14-all-drivers")).toBeTruthy());
    fireEvent.click(screen.getByTestId("o14-all-drivers"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory?project=prj-1");
  });

  it("القسمان فارغان → لا تظهر الورقة وتفتح O-01 مباشرة والمشروع يرافقه", async () => {
    vi.spyOn(door, "fetchDeliveryV2Projects").mockResolvedValue(projectsView as never);
    vi.spyOn(door, "fetchDriverPickList").mockResolvedValue({ favorites: [], recent: [] });
    render(<DriverPickerPage />);
    await waitFor(() => expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory?project=prj-1"));
  });

  it("أمر ما قبل الإطلاق 3.2 (SYS-10): مشروع واصل صريحًا → قائمة اختيار ذلك المشروع لا الأول، والرابط يحمله بلا مبدل", async () => {
    wouterMocks.search += "&project=prj-2";
    vi.spyOn(door, "fetchDeliveryV2Projects").mockResolvedValue(twoProjectsView as never);
    vi.spyOn(door, "fetchDriverPickList").mockResolvedValue(pickList as never);
    render(<DriverPickerPage />);
    await waitFor(() => expect(screen.getAllByTestId("o14-row")).toHaveLength(2));
    expect(door.fetchDriverPickList).toHaveBeenCalledWith("prj-2");
    expect(door.fetchDriverPickList).not.toHaveBeenCalledWith("prj-1");
    /* المشروع وصل صريحًا — لا مبدل يظهر (يُحترم سياق الرحلة). */
    expect(screen.queryByTestId("o14-project")).toBeNull();
    fireEvent.click(screen.getAllByTestId("o14-row")[0]!);
    expect(wouterMocks.navigate).toHaveBeenCalledWith(
      "/v2/booking/new?driver=drv-1&project=prj-2&sale=sale-7&name=%D9%85%D8%AD%D9%85%D8%AF&address=%D9%85%D8%B1%D9%83%D8%A8%20%D8%B9%D8%A8%D8%AF%D9%88%D9%86",
    );
    fireEvent.click(screen.getByTestId("o14-all-drivers"));
    expect(wouterMocks.navigate).toHaveBeenCalledWith("/v2/directory?project=prj-2");
  });

  it("أمر ما قبل الإطلاق 3.2 (SYS-17): الدخول المباشر بمشروعين → مبدل المشروع، واختيار الثاني يُنشئ الحجز عليه", async () => {
    vi.spyOn(door, "fetchDeliveryV2Projects").mockResolvedValue(twoProjectsView as never);
    vi.spyOn(door, "fetchDriverPickList").mockResolvedValue(pickList as never);
    render(<DriverPickerPage />);
    await waitFor(() => expect(screen.getAllByTestId("o14-row")).toHaveLength(2));
    /* الدخول المباشر (من مانج حيث لا مشروع): المبدل ظاهر بالافتراضي الأول. */
    const switcher = screen.getByTestId("o14-project");
    expect(switcher.textContent).toContain("مشروع الحجز");
    expect((switcher.querySelector("select") as HTMLSelectElement).value).toBe("prj-1");
    expect(door.fetchDriverPickList).toHaveBeenCalledWith("prj-1");
    /* الاختيار للمشروع الثاني → القائمة تُجلب له والحجز يُنشأ باسمه. */
    fireEvent.change(switcher.querySelector("select")!, { target: { value: "prj-2" } });
    await waitFor(() => expect(door.fetchDriverPickList).toHaveBeenCalledWith("prj-2"));
    await waitFor(() => expect(screen.getAllByTestId("o14-row")).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId("o14-row")[0]!);
    expect(wouterMocks.navigate).toHaveBeenCalledWith(
      "/v2/booking/new?driver=drv-1&project=prj-2&sale=sale-7&name=%D9%85%D8%AD%D9%85%D8%AF&address=%D9%85%D8%B1%D9%83%D8%A8%20%D8%B9%D8%A8%D8%AF%D9%88%D9%86",
    );
  });
});
