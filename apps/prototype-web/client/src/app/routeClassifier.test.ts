import { describe, expect, it } from "vitest";
import { getMicroRouteKind, isDeepFlowPath, showsGlobalChrome } from "./routeClassifier";

describe("Micro deep-flow route classifier", () => {
  it("classifies the approved G18 editor routes as deep flows", () => {
    const deepRoutes = [
      /* M6.1 (المرحلة ٦ — جرد الحذف): أمثلة العمق القانونية صارت نماذج
       * مانج-في₂ وأوراقها (المصنف يتبع الموجّه الحي). */
      "/manage/start",
      "/manage/settings",
      "/manage/products/new",
      "/manage/products/product-1",
      "/manage/boxes/add",
      "/manage/boxes/merge",
      "/manage/boxes/split",
      "/manage/balances/add-prior",
      "/manage/reconcile",
      "/manage/op/sale",
      "/manage/op/collect",
      "/manage/op/sale-delivery/sale-1",
      "/manage/op/deliver/sale-1",
      "/manage/op/cancel/operation-1",
      "/manage/return/orders",
      /* المجموعة ٣ (Scope A/B): الحاسبة وصفحة التقدير محررا تفكير عميقة. */
      "/tools/calculator",
      "/tools/estimate/estimate-1",
      /* سوق-26 (أمر market-part1): صفحة الإعلان وصفحة المورد عمق — لا
       * شريط سفلي يغطي زري «اتصل» و«واتساب». */
      "/market/listing/lst_20931",
      "/market/vendor",
    ];

    for (const route of deepRoutes) {
      expect(isDeepFlowPath(route), route).toBe(true);
      expect(getMicroRouteKind(route), route).toBe("deep");
      expect(showsGlobalChrome(route), route).toBe(false);
    }
  });

  it("keeps general surfaces and setup outside the deep-flow chrome rule", () => {
    expect(getMicroRouteKind("/")).toBe("surface");
    expect(getMicroRouteKind("/manage/boxes")).toBe("surface");
    expect(getMicroRouteKind("/setup")).toBe("setup");
    /* المجموعة ٣: سطح أدواتي نفسه يبقي التنقل — العمق للمحررين فقط. */
    expect(getMicroRouteKind("/tools")).toBe("surface");
    expect(showsGlobalChrome("/tools")).toBe(true);
    expect(showsGlobalChrome("/setup")).toBe(false);
  });

  it("does not treat the tracker and sale-detail surfaces as editors", () => {
    /* M6.1: مقعد الطلبات صار متتبّع مانج P-20 (سطح قارئ — U-005). */
    expect(isDeepFlowPath("/orders")).toBe(false);
    expect(showsGlobalChrome("/orders")).toBe(true);
    expect(isDeepFlowPath("/manage/sale/sale-1")).toBe(false);
    expect(showsGlobalChrome("/manage/sale/sale-1")).toBe(true);
  });
});
