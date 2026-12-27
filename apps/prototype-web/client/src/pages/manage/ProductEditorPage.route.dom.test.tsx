/** @vitest-environment jsdom */
/**
 * المرحلة 1 (ع2 — أمر المالك 25/12/2026): اختبار المسار الحقيقي لإضافة
 * منتج جديد. الخلل: المسار الحرفي /manage/products/new في MicroRouter بلا
 * :id، بينما الصفحة كانت تعرف «الجديد» من params.id === "new" وحده — فيصل
 * id غير معرّف ويُعامَل الجديد كمنتج مفقود (زر «رجوع» وحده بلا نموذج).
 * هذا الاختبار يمر من مسارات MicroRouter الحية نفسها (مشتقة من مصدره
 * بقراءة نصية كما في routeTemplateSync — لا نسخ يدوي ينفصل عن الراوتر)
 * عبر موجّه wouter حقيقي بذاكرة عند المسار المطلوب.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import ProductEditorPage from "@/pages/manage/ProductEditorPage";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import * as api from "@/application/manage/api";

/* مسارات المنتجات التي تسجّل هذه الصفحة في الراوتر الحي — قراءة نصية من
 * مصدر MicroRouter نفسه (لا استيراد واجهة): أي تعديل مستقبلي على تسجيل
 * مسارات المحرر ينعكس هنا حرفياً فينهار الاختبار بالاسم إن انكسر المسار. */
const routerSource = readFileSync(resolve(import.meta.dirname, "../../app/MicroRouter.tsx"), "utf8");
/* مسارات المنتجات التي تسجّل هذه الصفحة في الراوتر الحي — قراءة نصية من
 * مصدر MicroRouter نفسه (لا استيراد واجهة): أي تعديل مستقبلي على تسجيل
 * مسارات المحرر ينعكس هنا حرفياً فينهار الاختبار بالاسم إن انكسر المسار.
 * الترتيب بترتيب الإعلان في المصدر حرفياً — أسبقية مطابقة wouter تعتمد
 * ترتيب المسارات داخل Switch، والفرز هنا كان سيقلب الحرفي مع :id. */
const editorRoutePaths = [
  ...new Set(
    [
      ...routerSource.matchAll(
        /* M-50 (أمر phase3-general — 27/12/2026، DOC-054): الإرساء على
         * مستوى الملف — المكون المحيط صار const GatedManageProductEditorPage
         * = requireSession(ManageProductEditorPage) يُستعمل عند المسار؛
         * الاستخلاص يطابق الثابت المُرسى فلا ينفصل عن الراوتر الحي. */
        /path="(\/manage\/products[^"]*)"\s+component=\{GatedManageProductEditorPage\}/g,
      ),
    ].map(m => m[1]),
  ),
];

vi.mock("@/application/manage/api", async importOriginal => {
  const actual = await importOriginal<typeof import("@/application/manage/api")>();
  return {
    ...actual,
    fetchManageProducts: vi.fn(),
    fetchProductDraft: vi.fn().mockResolvedValue({ unitCostFils: null, unitCostText: null }),
    saveManageProduct: vi.fn().mockResolvedValue({}),
    archiveManageProduct: vi.fn().mockResolvedValue({}),
  };
});

const productsApi = vi.mocked(api.fetchManageProducts);
const saveApi = vi.mocked(api.saveManageProduct);

/** يعرض الصفحة عبر موجّه wouter حقيقي بمسارات الراوتر الحية عند المسار. */
function renderAtRoute(path: string) {
  const memory = memoryLocation({ path, record: true });
  render(
    <Router hook={memory.hook}>
      <Switch>
        {editorRoutePaths.map(routePath => (
          <Route key={routePath} path={routePath} component={ProductEditorPage} />
        ))}
      </Switch>
    </Router>,
  );
  return memory;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("ع2 — إضافة منتج جديد عبر المسار الحقيقي", () => {
  it("مسارات المحرر مشتقة من الراوتر الحي (حرفي الجديد + :id للتعديل)", () => {
    /* البرهان البنيوي: الاختبار يعتمد على تسجيلي الراوتر الفعليين لا نسخة
     * يدوية — ولو زال المسار الحرفي أو تغير مكوّنه انهار هنا أولاً. */
    expect(editorRoutePaths).toContain("/manage/products/new");
    expect(editorRoutePaths).toContain("/manage/products/:id");
  });

  it("/manage/products/new يعرض النموذج فارغاً لا حالة منتج مفقود", async () => {
    productsApi.mockResolvedValue({ active: [], archived: [] });
    renderAtRoute("/manage/products/new");
    /* النموذج الفارغ: حقل الاسم موجود وقيمته فارغة — لا شاشة «مفقود»
     * (زر رجوع وحده) ولا تحميل دائم. */
    const nameField = await screen.findByTestId("manage-product-name");
    expect((nameField as HTMLInputElement).value).toBe("");
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("");
    /* الجديد لا يستدعي قراءة المنتجات أصلاً ولا يظهر أزرار الأرشفة. */
    expect(productsApi).not.toHaveBeenCalled();
    expect(screen.queryByText(MANAGE_STRINGS_AR["a.archive"])).toBeNull();
  });

  it("الحفظ من المسار الحقيقي ينشئ المنتج ويعود إلى «منتجاتي»", async () => {
    saveApi.mockResolvedValue({
      product: {
        productId: "p-new",
        name: "منتج الاختبار",
        unitLabel: null,
        unitPriceFils: 5_000,
        unitCostFils: null,
        archived: false,
      },
    });
    const memory = renderAtRoute("/manage/products/new");
    fireEvent.change(await screen.findByTestId("manage-product-name"), {
      target: { value: "منتج الاختبار" },
    });
    fireEvent.change(screen.getByTestId("manage-product-price"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByText(MANAGE_STRINGS_AR["a.save"]));
    await waitFor(() => expect(saveApi).toHaveBeenCalledTimes(1));
    /* إنشاء جديد: productId مولّد (لا null) والاسم والسعر كما أُدخلا. */
    const call = saveApi.mock.calls[0][0];
    expect(call.productId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(call.name).toBe("منتج الاختبار");
    expect(call.unitPriceFils).toBe(5_000);
    /* القبول: العودة إلى قائمة «منتجاتي» — سجل الموجّه الحقيقي يثبتها. */
    await waitFor(() => expect(memory.history).toContain("/manage/products"));
  });

  it("مق2 (27/12/2026): التعبئة تعبر المسار الحقيقي — name وunitPrice يفتحان الحقلين معبأين", async () => {
    /* زر «احفظه كمنتج» من تفاصيل الطلب يفتح المسار الحرفي بالمعاملين —
     * الموجّه الحقيقي يسلم البحث كما هو إلى useSearch. */
    productsApi.mockResolvedValue({ active: [], archived: [] });
    renderAtRoute(`/manage/products/new?name=${encodeURIComponent("كيكة شوكولاتة")}&unitPrice=15000`);
    const nameField = await screen.findByTestId("manage-product-name");
    expect((nameField as HTMLInputElement).value).toBe("كيكة شوكولاتة");
    expect((screen.getByTestId("manage-product-price") as HTMLInputElement).value).toBe("15.000");
    /* لا إنشاء تلقائي: التعبئة عرض فقط. */
    expect(saveApi).not.toHaveBeenCalled();
  });
});
