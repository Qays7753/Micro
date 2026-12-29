/** @vitest-environment jsdom */
/**
 * ص12 (أمر 29/12/2026): معاينة إعلان الشرائح تعرض «من [أدنى سعر شريحة] /
 * الوحدة» مثل البطاقة الحقيقية — بالبطاقة نفسها (ListingCard) وبقاعدة
 * نص المشاركة (سوق-29: أدنى unitPrice) وبتنسيق الخادم نفسه (ثلاث منازل،
 * marketQuery.priceText) — لا «السعر عند التواصل». و«السعر عند التواصل»
 * يبقى لإعلان بلا سعر فعلاً (تواصل، أو شرائح بلا شرائح بعد)، والثابت
 * يمر كما هو.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildPreviewCard } from "./marketEditorPreview";
import { ListingCard } from "@/components/market/ListingCard";
import type { ListingEditorInput } from "@/application/market";

afterEach(() => {
  cleanup();
});

const NO_CONTEXT = { photos: [], categories: [], cities: [], kind: "product" as const, verified: false };

function renderCard(input: ListingEditorInput) {
  const card = buildPreviewCard({ input, ...NO_CONTEXT, listingId: null });
  render(<ListingCard listing={card} onOpen={() => undefined} now={1_735_000_000_000} />);
  return card;
}

describe("ص12 — معاينة إعلان الشرائح", () => {
  it("شرائح 12 و11 تعرض «من 11.000 د / كرتونة» لا «السعر عند التواصل»", () => {
    const card = renderCard({
      title: "كراتين شحن",
      priceMode: "tiered",
      price: null,
      tiers: [
        { fromQty: "10", unitPrice: "12" },
        { fromQty: "50", unitPrice: "11" },
      ],
      unitId: "carton",
      minQty: "10",
    });
    /* القيمة محسوبة منسّقة بثلاث منازل كما في البطاقة الحقيقية من الخادم. */
    expect(card.price).toBe("11.000");
    expect(card.showFrom).toBe(true);
    const priceLine = document.querySelector(".market-card__price-line") as HTMLElement;
    expect(priceLine).toBeTruthy();
    expect(priceLine.textContent).toContain("من");
    expect(priceLine.textContent).toContain("11.000");
    expect(priceLine.textContent).toContain("كرتونة");
    expect(screen.queryByText("السعر عند التواصل")).toBeNull();
  });

  it("«السعر عند التواصل» يبقى لإعلان بلا سعر فعلاً (تواصل، أو شرائح بلا شرائح بعد)", () => {
    renderCard({ title: "خدمة", priceMode: "contact", price: null });
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
    cleanup();
    renderCard({ title: "شرائح", priceMode: "tiered", price: null, tiers: [] });
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
  });

  it("الثابت يمر كما هو والمعاينة تبقى ببطاقة السوق نفسها", () => {
    const card = renderCard({
      title: "ثابت",
      priceMode: "fixed",
      price: "12.500",
      unitId: "carton",
    });
    expect(card.price).toBe("12.500");
    expect((document.querySelector(".market-card__price-line") as HTMLElement).textContent).toContain(
      "12.500",
    );
    expect(screen.queryByText("السعر عند التواصل")).toBeNull();
  });
});
