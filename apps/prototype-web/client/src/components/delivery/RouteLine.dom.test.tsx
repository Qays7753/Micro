/** @vitest-environment jsdom */
/**
 * ديليفري v2 — RouteLine (خطة 2ب، المواصفة §2.1.2): compact سطر واحد
 * والمحافظة إن اختلفت، وprovinces، وfull بكتلتي الجلب والتسليم مع
 * «اسأل عن:»/«المستلم:» وزر اتصال، ورابط الخرائط المرمّز مع «الأردن»،
 * وfullDay «يوم كامل».
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  compactRouteText,
  mapsUrlForPoint,
  provincesRouteText,
  RouteLine,
  type RouteLinePoint,
} from "@/components/delivery/RouteLine";

afterEach(() => cleanup());

const from: RouteLinePoint = { governorate: "عمّان", area: "ماركا", address: "خلف مسجد النور" };
const toSame: RouteLinePoint = { governorate: "عمّان", area: "الرصيفة" };
const toDiff: RouteLinePoint = { governorate: "الزرقاء", area: "الرصيفة" };

describe("ديليفري v2 — RouteLine", () => {
  it("compact: سطر واحد والمحافظة تُضاف فقط إن اختلفت المحافظتان", () => {
    expect(compactRouteText(from, toSame)).toBe("ماركا, عمّان ← الرصيفة");
    expect(compactRouteText(from, toDiff)).toBe("ماركا, عمّان ← الرصيفة, الزرقاء");
    render(<RouteLine variant="compact" from={from} to={toDiff} />);
    expect(screen.getByTestId("route-compact").textContent).toBe("ماركا, عمّان ← الرصيفة, الزرقاء");
  });

  it("provinces: المحافظتان فقط، والغائب صادق", () => {
    expect(provincesRouteText(from, toDiff)).toBe("عمّان ← الزرقاء");
    expect(provincesRouteText(from, toSame)).toBe("عمّان");
    expect(provincesRouteText(undefined, toDiff)).toBe("غير محدد ← الزرقاء");
  });

  it("full: الكتلتان مع «اسأل عن:» وزر اتصال، و«المستلم:» مع واتساب لا — الاتصال فقط (قاعدة 2.2.11)", () => {
    render(
      <RouteLine
        variant="full"
        from={{ ...from, contact: { kind: "ask_for", name: "أبو خالد", phone: "962790111111" } }}
        to={{ ...toDiff, contact: { kind: "recipient", name: "سامي", phone: "962790222222" } }}
      />,
    );
    expect(screen.getByText("اسأل عن: أبو خالد")).toBeTruthy();
    expect(screen.getByText("المستلم: سامي")).toBeTruthy();
    // كل نقطة: اتصال فقط بلا واتساب (خيار «اسأل عن» — القاعدة) وبلا سطر الرقم
    const bars = screen.getAllByTestId("contact-bar");
    expect(bars.length).toBe(2);
    expect(screen.getAllByTestId("contact-call").length).toBe(2);
    expect(screen.queryAllByTestId("contact-whatsapp").length).toBe(0);
    expect(screen.queryAllByTestId("contact-number").length).toBe(0);
    expect(screen.getByText("خلف مسجد النور")).toBeTruthy();
  });

  it("رابط الخرائط عند السائق فقط: الاستعلام مرمّز وفيه «الأردن»", () => {
    const withMap: RouteLinePoint = { ...from, mapQuery: "yes" };
    render(<RouteLine variant="full" from={withMap} to={toDiff} />);
    const maps = screen.getByText("افتح في الخرائط");
    const href = maps.getAttribute("href") ?? "";
    expect(href.startsWith("https://www.google.com/maps/search/?api=1&query=")).toBe(true);
    expect(decodeURIComponent(href.split("query=")[1])).toBe("خلف مسجد النور، ماركا، عمّان، الأردن");
    expect(maps.getAttribute("target")).toBe("_blank");
    // بلا mapQuery: لا رابط (عند صاحب المشروع)
    cleanup();
    render(<RouteLine variant="full" from={from} to={toDiff} />);
    expect(screen.queryByText("افتح في الخرائط")).toBeNull();
  });

  it("fullDay: نقطة واحدة مع «يوم كامل»", () => {
    render(<RouteLine variant="fullDay" from={from} />);
    expect(screen.getByTestId("route-full-day")).toBeTruthy();
    expect(screen.getByText("يوم كامل")).toBeTruthy();
    expect(screen.getByText("ماركا, عمّان")).toBeTruthy();
  });

  it("mapsUrlForPoint بلا وصف عنوان: الاستعلام المنطقة والمحافظة والأردن", () => {
    const url = mapsUrlForPoint({ governorate: "عمّان", area: "ماركا" });
    expect(decodeURIComponent(url.split("query=")[1])).toBe("ماركا، عمّان، الأردن");
  });
});
