/**
 * M-02 — كل الأقسام (الموجة 1؛ مواصفة الشاشات M-02): كل الأقسام العشرين
 * في مكان واحد بقائمة صفوف (أيقونة القسم والاسم الكامل وسهم forward،
 * وعدد الإعلانات المنشورة في كل قسم — من الخادم) بترتيب الإدارة و«أخرى»
 * آخرها. قائمة لا شبكة لأن الأسماء الكاملة هنا (بعضها ثلاث كلمات).
 * المربع يحمل «كل الأقسام» وهو h1. TabBar ظاهر (قرار 21).
 */

import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { claimPageTitle } from "@/app/navigation";
import { ChevronLeft } from "lucide-react";
import { categoryIconByName } from "@/components/market/marketIcons";
import { t } from "@/application/market/strings";
import { browseV2Categories, type BrowseCategoryNodeDto } from "@/application/market";
import { Button, EmptyState } from "@/components/primitives";
import { formatListingCount } from "@/components/market";

/** سوق-50: أيقونة صف القسم — من اسم الأيقونة في قاعدة البيانات. */
function CategoryRowIcon({ icon }: { icon: string | null }) {
  const Icon = categoryIconByName(icon);
  return <Icon size={20} strokeWidth={1.5} aria-hidden="true" />;
}

export default function MarketCategories() {
  const [location, navigate] = useLocation();
  const [categories, setCategories] = useState<BrowseCategoryNodeDto[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(() => {
    setState("loading");
    browseV2Categories()
      .then(result => {
        setCategories(result.categories.filter(node => node.parentId === null));
        setState("ready");
      })
      .catch(() => {
        setState("error");
      });
  }, []);

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان M-02 الثابت من الكتالوج. */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.categories"));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="micro-page market-categories" data-testid="market-categories">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate("/market")}
          aria-label={t("mk.nav.back")}
        >
          <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{t("mk.s.all_categories")}</h1>
      </div>

      {state === "loading" ? (
        <ul className="market-rows" aria-busy="true" data-testid="market-categories-loading">
          {Array.from({ length: 20 }, (_, index) => (
            <li key={index} className="market-rows__skeleton" aria-hidden="true" />
          ))}
        </ul>
      ) : null}

      {state === "error" ? (
        <EmptyState
          title={t("mk.load.error_title")}
          description={t("mk.load.error_hint")}
          action={
            <Button action="secondary" onClick={() => void load()}>
              {t("mk.load.retry")}
            </Button>
          }
        />
      ) : null}

      {state === "ready" && categories !== null ? (
        <ul className="market-rows" data-testid="market-categories-list">
          {categories.map(node => (
            <li key={node.id}>
              <button
                type="button"
                className="market-row"
                onClick={() => navigate(`/market/category/${node.id}`)}
              >
                {/* سوق-50: أيقونة القسم الفعلية — بديلة الصورة في البطاقات. */}
                <span className="market-row__icon" aria-hidden="true">
                  <CategoryRowIcon icon={node.icon} />
                </span>
                <span className="market-row__name">{node.nameFull}</span>
                <span className="market-row__count">{formatListingCount(node.listingCount)}</span>
                <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" className="market-row__forward" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* مساحة أسفل الشريط (قرار 21). */}
      <div className="market-tab-space" aria-hidden="true" />
    </section>
  );
}
