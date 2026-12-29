/** @vitest-environment jsdom */
/**
 * ص12 (أمر 29/12/2026): معاينة إعلان الشرائح تعرض «من [أدنى سعر شريحة] /
 * الوحدة» مثل البطاقة الحقيقية — بالبطاقة نفسها (ListingCard) وبقاعدة
 * نص المشاركة (سوق-29: أدنى unitPrice) وبتنسيق الخادم نفسه (ثلاث منازل،
 * marketQuery.priceText) — لا «السعر عند التواصل». و«السعر عند التواصل»
 * يبقى لإعلان بلا سعر فعلاً (تواصل، أو شرائح بلا شرائح بعد)، والثابت
 * يمر كما هو.
 *
 * تصحيح ص12: السعر من وضع التسعير لا من بقايا input.price — تغيير
 * طريقة التسعير لا يمسح السعر القديم، فمع tiered يؤخذ أدنى شريحة وحدها
 * (لا «من 5» لسعر ثابت قديم)، ومع contact لا سعر، ومع fixed وfrom
 * يؤخذ input.price، والشريحة الفارغة أو بغير رقم لا تُحسب صفراً —
 * ولكل حالة اختبارها.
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

  /* تصحيح ص12: اختبار لكل حالة — tiered يتجاهل السعر القديم، وcontact بلا
   * سعر ولو بقي بالحالة، وfrom يأخذ input.price، والشريحة الفارغة أو بغير
   * رقم لا تُحسب صفراً. */
  it("tiered يتجاهل السعر الثابت القديم: كتب 5 ثم اختار الشرائح 12 و11 فيرى «من 11.000» لا «من 5»", () => {
    /* المشهد نفسه من الأمر: سعر ثابت 5 لم يمسحه تغيير الوضع إلى «حسب الكمية». */
    const card = renderCard({
      title: "كراتين شحن",
      priceMode: "tiered",
      price: "5",
      tiers: [
        { fromQty: "10", unitPrice: "12" },
        { fromQty: "50", unitPrice: "11" },
      ],
      unitId: "carton",
    });
    expect(card.price).toBe("11.000");
    expect(card.showFrom).toBe(true);
    const priceLine = document.querySelector(".market-card__price-line") as HTMLElement;
    expect(priceLine.textContent).toContain("11.000");
    expect(priceLine.textContent).not.toContain("5");
  });

  it("contact بلا سعر ولو بقي سعر قديم في حالة المحرر", () => {
    const card = renderCard({ title: "خدمة", priceMode: "contact", price: "5" });
    expect(card.price).toBeNull();
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
  });

  it("from يأخذ input.price كما هو", () => {
    const card = renderCard({
      title: "يبدأ من",
      priceMode: "from",
      price: "7.500",
      unitId: "carton",
    });
    expect(card.price).toBe("7.500");
    const priceLine = document.querySelector(".market-card__price-line") as HTMLElement;
    expect(priceLine.textContent).toContain("7.500");
  });

  it("الشريحة الفارغة أو بغير رقم لا تُحسب صفراً — الأدنى من الشرائح الرقمية وحدها", () => {
    const card = renderCard({
      title: "شرائح ناقصة",
      priceMode: "tiered",
      price: null,
      tiers: [
        { fromQty: "5", unitPrice: "" },
        { fromQty: "10", unitPrice: "abc" },
        { fromQty: "50", unitPrice: "11" },
      ],
      unitId: "carton",
    });
    expect(card.price).toBe("11.000");
    expect(card.price).not.toBe("0.000");
    const priceLine = document.querySelector(".market-card__price-line") as HTMLElement;
    expect(priceLine.textContent).toContain("11.000");
    expect(priceLine.textContent).not.toContain("0.000");
  });

  it("شرائح كلها بلا سعر رقمي تبقى بلا سعر («السعر عند التواصل»)", () => {
    const card = renderCard({
      title: "شرائح فارغة",
      priceMode: "tiered",
      price: null,
      tiers: [
        { fromQty: "5", unitPrice: "" },
        { fromQty: "10", unitPrice: "abc" },
      ],
    });
    expect(card.price).toBeNull();
    expect(screen.getByText("السعر عند التواصل")).toBeTruthy();
  });
});
