/**
 * مق2 (أمر المالك 27/12/2026 — DOC-055): سعر تعبئة «احفظه كمنتج» — نص
 * البند حرفياً: سعر الوحدة إن وُجد؛ وإلا بند واحد: السعر النهائي ÷ الكمية
 * فقط إذا قُسم بلا كسر من الفلس؛ غير ذلك يبقى فارغاً.
 */
import { describe, expect, it } from "vitest";
import { saveAsProductEditorLink, saveAsProductPrefillPriceFils } from "@/application/manage/productPrefill";

describe("مق2 — سعر تعبئة «احفظه كمنتج»", () => {
  it("سعر الوحدة الموجود هو المعبأ — حتى مع بنود أخرى", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: 15_000,
        linesCount: 3,
        finalPriceFils: 45_000,
        quantityMilli: 1_000,
      }),
    ).toBe(15_000);
  });

  it("بلا سعر وحدة وبند واحد: السعر النهائي ÷ الكمية (كيكة واحدة بـ15 ← 15.000)", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: 15_000,
        quantityMilli: 1_000,
      }),
    ).toBe(15_000);
  });

  it("كمية 2 وسعر نهائي 15: سعر الوحدة 7.500 (قسمة بلا كسر فلس)", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: 15_000,
        quantityMilli: 2_000,
      }),
    ).toBe(7_500);
  });

  it("كمية 3 وسعر نهائي 10: القسمة بكسر فلس — الحقل يبقى فارغاً", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: 10_000,
        quantityMilli: 3_000,
      }),
    ).toBeNull();
  });

  it("أكثر من بند واحد بلا سعر وحدة: فارغ (لا تخمين من سعر مشترك)", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 2,
        finalPriceFils: 30_000,
        quantityMilli: 1_000,
      }),
    ).toBeNull();
  });

  it("بند واحد بلا سعر نهائي: فارغ؛ وكمية غير صحيحة: فارغ", () => {
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: null,
        quantityMilli: 1_000,
      }),
    ).toBeNull();
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: 15_000,
        quantityMilli: 0,
      }),
    ).toBeNull();
    expect(
      saveAsProductPrefillPriceFils({
        unitPriceFils: null,
        linesCount: 1,
        finalPriceFils: 15_000,
        quantityMilli: -500,
      }),
    ).toBeNull();
  });
});

describe("مق2 — رابط محرر المنتج المعبأ", () => {
  it("بالسعر: الاسم وسعر الوحدة بالفلس", () => {
    const link = saveAsProductEditorLink("كيكة شوكولاتة", 15_000);
    const query = link.slice("/manage/products/new".length);
    const params = new URLSearchParams(query);
    expect(link.startsWith("/manage/products/new?")).toBe(true);
    expect(params.get("name")).toBe("كيكة شوكولاتة");
    expect(params.get("unitPrice")).toBe("15000");
  });

  it("بلا سعر: الاسم وحده — لا معامل سعر فارغاً", () => {
    const link = saveAsProductEditorLink("كيكة", null);
    const params = new URLSearchParams(link.slice("/manage/products/new".length));
    expect(params.get("name")).toBe("كيكة");
    expect(params.has("unitPrice")).toBe(false);
  });
});
