/** @vitest-environment jsdom */
/**
 * أمر ما قبل الإطلاق 6.7 (SYS-50): عقد حوار أوراق التوصيل — role="dialog"
 * وaria-modal="true" مصرحين، تركيز أولي على الورقة، Esc (الإنشاء والتقرير
 * يغلقان؛ والقسم المفتوح يطرح تأكيد الرفض الداخلي وحده)، وعودة التركيز
 * إلى العنصر المركّز قبل الفتح. بلا فخ Tab (OD-A11Y).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProposalCreateSheet, OpenProposalSection } from "@/components/delivery/ProposalSheet";
import { ReportSheet } from "@/components/delivery/ExecutionSheetsShared";
import type { BookingDetail } from "@/application/delivery/deliveryBookingV2Service";
import type { DeliveryV2OpenProposal } from "@/application/delivery";

/* شبكة الإرسال محجوبة — العقد هنا لا يمر بالشبكة (الإرسال خارج النطاق). */
vi.mock("@/application/delivery", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/delivery")>();
  return { ...actual, answerProposal: vi.fn(), createProposal: vi.fn() };
});

const booking = {
  bookingId: "bk-1",
  bookingNo: 20931,
  agreedFareMinor: "3500",
  offeredFareMinor: "3500",
  arrivalStart: Date.UTC(2026, 11, 24, 8),
  arrivalEnd: Date.UTC(2026, 11, 24, 12),
  counterpart: { displayName: "أحمد", projectName: "مشغل ليان" },
} as unknown as BookingDetail;

const openProposal = {
  fromSide: "driver",
  kind: "price",
  proposedFareMinor: "4000",
  proposedArrivalStart: null,
  proposedArrivalEnd: null,
  proposedPickupAt: null,
  createdAt: 1,
  expiresAt: null,
} as unknown as DeliveryV2OpenProposal;

afterEach(() => cleanup());

function focusAnchor(): HTMLButtonElement {
  const button = document.createElement("button");
  button.textContent = "قبل الورقة";
  document.body.appendChild(button);
  button.focus();
  return button;
}

describe("أمر ما قبل الإطلاق 6.7 — عقد حوار أوراق التوصيل (SYS-50)", () => {
  it("ورقة الإنشاء G-08: تصريح الحوار والتركيز الأولي وEsc يغلق وعودة التركيز", () => {
    const anchor = focusAnchor();
    const onClose = vi.fn();
    const { unmount } = render(
      <ProposalCreateSheet booking={booking} side="owner" onDone={() => undefined} onClose={onClose} />,
    );
    const sheet = screen.getByTestId("g08-sheet");
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    /* التركيز الأولي داخل الورقة. */
    expect(document.activeElement).toBe(sheet);
    /* Esc يغلق. */
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    /* عودة التركيز إلى ما قبل الورقة. */
    unmount();
    expect(document.activeElement).toBe(anchor);
    anchor.remove();
  });

  it("القسم المفتوح G-08: Esc يطرح تأكيد الرفض الداخلي وحده — لا إجابة ضمنية", () => {
    const anchor = focusAnchor();
    const { unmount } = render(
      <OpenProposalSection
        proposal={openProposal}
        viewerSide="owner"
        counterpartName="أحمد"
        booking={booking}
        onAnswered={() => undefined}
      />,
    );
    const section = screen.getByTestId("prop-open");
    expect(section.getAttribute("role")).toBe("dialog");
    expect(section.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(section);
    /* فتح تأكيد الرفض ثم Esc يطرده — وبقاء زري الجواب كما هما. */
    fireEvent.click(screen.getByTestId("prop-reject"));
    expect(screen.getByTestId("prop-reject-confirm")).toBeTruthy();
    fireEvent.keyDown(section, { key: "Escape" });
    expect(screen.queryByTestId("prop-reject-confirm")).toBeNull();
    expect(screen.getByTestId("prop-accept")).toBeTruthy();
    unmount();
    expect(document.activeElement).toBe(anchor);
    anchor.remove();
  });

  it("ورقة «بلّغ الإدارة» G-06: تصريح الحوار والتركيز الأولي وEsc يغلق وعودة التركيز", () => {
    const anchor = focusAnchor();
    const onClose = vi.fn();
    const { unmount } = render(
      <ReportSheet
        bookingId="bk-1"
        bookingNo={20931}
        side="owner"
        projectId={null}
        onDone={() => undefined}
        onClose={onClose}
      />,
    );
    const sheet = screen.getByTestId("g06-sheet");
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(sheet);
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(anchor);
    anchor.remove();
  });
});
