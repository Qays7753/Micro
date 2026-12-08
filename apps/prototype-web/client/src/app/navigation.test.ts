import { describe, expect, it } from "vitest";
import { getNavigationLabel, primaryNavigation } from "./navigation";
import { isPublicLocalRecoveryRoute } from "./StartupGate";

describe("Prototype navigation contract", () => {
  it("keeps the approved five-destination bar (SH-21/S16 — NAV-01 V15 §1): المالية، الطلبات، الرئيسية، التوصيل، السوق — no sixth seat; tools live behind the home entry", () => {
    expect(primaryNavigation.map(item => item.href)).toEqual([
      "/manage/finance",
      "/orders",
      "/",
      /* الجزء 4ب (08/12/2026 — ملحق م.2): مقعد التوصيل يفتح حجوزاتي v2
       * الحي — مسار v1 صار إحالة لحظية في الموجّه (المقر والترتيب والتسمية كما هي). */
      "/v2/bookings",
      "/market",
    ]);
    expect(primaryNavigation.map(item => item.label)).toEqual([
      "المالية",
      "الطلبات",
      "مشروعي الآن",
      "التوصيل",
      "السوق",
    ]);
  });

  it("maps each known path to an Arabic contextual label with the unified finance name", () => {
    expect(getNavigationLabel("/")).toBe("مشروعي الآن");
    expect(getNavigationLabel("/orders")).toBe("الطلبات");
    expect(getNavigationLabel("/finance")).toBe("المالية");
    expect(getNavigationLabel("/manage/finance")).toBe("المالية");
    expect(getNavigationLabel("/tools")).toBe("أدواتي");
    /* الجزء 4ب (08/12/2026): تسمية v1 (/delivery) سقطت مع صفحته المحذوفة —
     * المقعد يفتح الحي v2، والمسار القديم إحالة لحظية تسقط إلى الهوية العامة
     * (نمط M6.1: تسميات المسارات المحذوفة تسقط مع صفحاتها). */
    expect(getNavigationLabel("/v2/bookings")).toBe("التوصيل");
    expect(getNavigationLabel("/delivery")).toBe("مايكرو");
    expect(getNavigationLabel("/market")).toBe("السوق");
    /* M6.1 (المرحلة ٦): تسميات المسارات المحذوفة (/parties و/cash و/catalog
     * وغيرها) سقطت مع صفحاتها. */
    expect(getNavigationLabel("/settings")).toBe("الإعدادات");
    /* S17 (DOC-026 / UNIT-033) ثم M6.1 (المرحلة ٦): تسميات الكتالوج
     * والسلامة تقاعدت مع سطحيهما — المسار القديم يسقط إلى تسمية بادئته
     * العامة حتى تحيله الموجّهات إلى الإعدادات. */
    expect(getNavigationLabel("/tools/integrity")).toBe("أدواتي");
  });

  it("falls back to the product identity for an unknown route", () => {
    expect(getNavigationLabel("/missing")).toBe("مايكرو");
  });

  it("allows local import settings before a first activity profile exists", () => {
    expect(isPublicLocalRecoveryRoute("/settings")).toBe(true);
    expect(isPublicLocalRecoveryRoute("/setup")).toBe(true);
    expect(isPublicLocalRecoveryRoute("/orders")).toBe(false);
  });
});
