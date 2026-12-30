/** @vitest-environment jsdom */
/**
 * ش5 — الروابط القديمة (أمر مركز إشعارات واحد 29/12/2026): /market/notifications
 * إحالة بديلة إلى /notifications بـreplace — المركز الواحد هو الأساس
 * (ش1/ش4) وحالات الصفحة القديمة الصحيحة انتقلت إلى اختبارات الصفحة
 * الواحدة (OwnerNotifications.dom.test.tsx).
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import MarketNotifications from "@/pages/market/MarketNotifications";

afterEach(cleanup);

describe("ش5 — /market/notifications إحالة إلى /notifications", () => {
  it("تحوّل إلى /notifications بـreplace — الرجوع مرة واحدة لا يعود إليها", async () => {
    window.history.replaceState({}, "", "/market/notifications");
    const lengthBefore = window.history.length;
    render(<MarketNotifications />);
    await waitFor(() => expect(window.location.pathname).toBe("/notifications"));
    /* replace لا push — طول السجل لم يتغير فالرجوع مرة واحدة لا يعود إليها. */
    expect(window.history.length).toBe(lengthBefore);
    /* بلا بوابة دخول مستقلة: لا سطح يُعرض قبل الإحالة. */
    expect(document.body.querySelector("[data-testid]")).toBeNull();
  });
});
