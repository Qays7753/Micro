/**
 * M-16 — البحث (الموجة 1؛ مواصفة الشاشات M-16 والكونسبت §10.1): المربع
 * موسّعاً فوق الشاشة (K1.3) والكتابة فيه ولوحة المفاتيح مفتوحة؛
 * «عمليات البحث الأخيرة» (حتى 8، على الجهاز — تُحذف فرادى)، ثم «أقسام
 * مقترحة» قبل الكتابة (أول 6 بترتيب الإدارة)، وأثناء الكتابة الأقسام
 * المطابقة (حتى 5) ثم صف البحث «ابحث عن "{النص}"» — وفي سياق قسم صفان:
 * «ابحث عن "{النص}" في {القسم}» ثم «… في كل السوق». المطابقة بتطبيع
 * marketText (اللواتيني للمناطق معطل — MK-06). الضغط يفتح M-04 ويحفظ
 * العملية في الأخيرة. TabBar مخفي هنا (قرار 21: المربع موسّعاً فوق
 * الشاشة) — عمق في مصنّف المسارات.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { ChevronLeft } from "lucide-react";
import { t } from "@/application/market/strings";
import { browseV2Categories, type BrowseCategoryNodeDto } from "@/application/market";
import { dismissRecentSearch, listRecentSearches, rememberRecentSearch } from "@/application/market";
import { SearchPanel, type SearchPanelCategory } from "@/components/market";

const SUGGESTED_LIMIT = 6;

export default function MarketSearchPanel() {
  const searchParams = useSearch();
  const [location, navigate] = useLocation();
  const params = new URLSearchParams(searchParams);
  const categoryParam = Number(params.get("category"));
  const contextCategoryId = Number.isSafeInteger(categoryParam) && categoryParam > 0 ? categoryParam : null;
  const subParam = Number(params.get("sub"));
  const contextSubId = Number.isSafeInteger(subParam) && subParam > 0 ? subParam : null;

  const [value, setValue] = useState("");
  const [categories, setCategories] = useState<BrowseCategoryNodeDto[]>([]);
  const [recent, setRecent] = useState<string[]>([]);

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان M-16 الثابت من الكتالوج. */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.search"));
  }, []);

  useEffect(() => {
    setRecent(listRecentSearches());
    browseV2Categories()
      .then(result => setCategories(result.categories))
      .catch(() => {
        setCategories([]);
      });
  }, []);

  const panelCategories = useMemo<SearchPanelCategory[]>(() => {
    const mainNames = new Map(
      categories.filter(node => node.parentId === null).map(node => [node.id, node.nameFull]),
    );
    return categories.map(node => ({
      id: String(node.id),
      name: node.nameFull,
      icon: node.icon,
      parentId: node.parentId === null ? null : String(node.parentId),
      parentName: node.parentId === null ? null : (mainNames.get(node.parentId) ?? null),
    }));
  }, [categories]);

  const suggested = useMemo(() => {
    const mains = categories.filter(node => node.parentId === null);
    return panelCategories
      .filter(category => mains.some(node => String(node.id) === category.id))
      .slice(0, SUGGESTED_LIMIT);
  }, [categories, panelCategories]);

  const categoryName = categories.find(node => node.id === contextCategoryId)?.nameFull ?? null;
  const context =
    contextCategoryId !== null && categoryName !== null
      ? { id: String(contextCategoryId), name: categoryName }
      : null;

  const onSearch = useCallback(
    (query: string, scope: "market" | "category") => {
      setRecent(rememberRecentSearch(query));
      const search = new URLSearchParams();
      search.set("q", query);
      if (scope === "category" && contextCategoryId !== null) {
        /* سوق-42: مخطط معاملات الفلاتر نفسه (cat/sub) — «category» لم يكن
         * يقرأه أحد فكان السياق يضيع قبل الوصول إلى النتائج. */
        search.set("cat", String(contextCategoryId));
        if (contextSubId !== null) search.set("sub", String(contextSubId));
      }
      navigate(`/market/search?${search.toString()}`);
    },
    [navigate, contextCategoryId, contextSubId],
  );

  const onOpenCategory = useCallback(
    (category: SearchPanelCategory) => {
      if (category.parentId === null) {
        navigate(`/market/category/${category.id}`);
        return;
      }
      navigate(`/market/category/${category.parentId}?sub=${category.id}`);
    },
    [navigate],
  );

  const onRemoveRecent = useCallback((text: string) => {
    setRecent(dismissRecentSearch(text));
  }, []);

  return (
    <section className="micro-page market-search-panel-page" data-testid="market-search-panel-page">
      <div className="market-screen-head market-screen-head--search">
        {/* سوق-85 (أمر phase4-final): h1 لقارئ الشاشة — مخفي بصرياً. */}
        <h1 className="market-sr-only">{t("mk.search.h1")}</h1>
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() =>
            navigate(
              contextCategoryId !== null
                ? `/market/category/${contextCategoryId}${contextSubId !== null ? `?sub=${contextSubId}` : ""}`
                : "/market",
            )
          }
          aria-label={t("mk.search.back")}
        >
          <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <div className="market-search-panel-slot">
          <SearchPanel
            value={value}
            onChange={setValue}
            recent={recent}
            onRemoveRecent={onRemoveRecent}
            suggested={suggested}
            categories={panelCategories}
            onSearch={onSearch}
            onOpenCategory={onOpenCategory}
            categoryContext={context}
          />
        </div>
      </div>
    </section>
  );
}
