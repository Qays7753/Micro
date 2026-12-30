/** @vitest-environment jsdom */
/**
 * ش5 — الروابط القديمة (أمر مركز إشعارات واحد 29/12/2026): /v2/notifications
 * إحالة بديلة إلى /notifications بـreplace وبلا بوابة مفتاح التوصيل —
 * والرجوع مرة واحدة لا يدخل في لفّة. حالات الصفحة القديمة الصحيحة
 * انتقلت إلى اختبارات الصفحة الواحدة (OwnerNotifications.dom.test.tsx).
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import DeliveryNotificationsPage from "@/pages/delivery/DeliveryNotificationsPage";

afterEach(cleanup);

describe("ش5 — /v2/notifications إحالة إلى /notifications", () => {
  it("تحوّل إلى /notifications بـreplace — لا لفّة بالرجوع وبلا بوابة مفتاح التوصيل", async () => {
    window.history.replaceState({}, "", "/v2/notifications");
    const lengthBefore = window.history.length;
    render(<DeliveryNotificationsPage />);
    await waitFor(() => expect(window.location.pathname).toBe("/notifications"));
    /* replace لا push — طول السجل لم يتغير فالرجوع مرة واحدة لا يعود إليها. */
    expect(window.history.length).toBe(lengthBefore);
    /* بلا بوابة مفتاح التوصيل: لا سطح بوابة يُعرض قبل الإحالة. */
    expect(document.body.querySelector("[data-testid]")).toBeNull();
  });
});
