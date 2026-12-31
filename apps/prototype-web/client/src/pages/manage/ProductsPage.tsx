/**
 * M5.3 (UX P-22 «منتجاتي»): المنتجات اللي بتنقترح عند البيع — قائمة
 * النشطة (الاسم · الوحدة · سعر البيع للوحدة · «تكلفة الوحدة» = مجموع
 * المكوّنات أو «غير معروفة» — كلها من الخادم D-5) وقسم مطوي للمؤرشفة
 * بنفس الصفوف مع «مؤرشفة».
 *
 * لا فلوس ولا صناديق هنا (منفصلة تمامًا عن أدواتي)؛ الإضافة من هنا وحده.
 * المحرر P-23 ورقة عمق كاملة بمسارها الخاص؛ كبسة الصف تفتحه معبّأ.
 *
 * ش3 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): حقل بحث بالاسم، محلي
 * فوق بيانات الصفحة المحمّلة بلا طلب جديد. المؤرشف المطابق يظهر في قسمه،
 * والقسم يُفتح وحده أثناء البحث إن كان فيه تطابق، ويعود كما كان بعد المسح
 * (حالة فتح القسم لا تُمس أثناء البحث). نص البحث في ذاكرة الصفحة وحدها.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { classifyManageLoadFailure, fetchManageProducts, type ProductItem } from "@/application/manage/api";
/* ش3: قاعدة المطابقة الواحدة المشتركة (تطبيع العربية للطرفين). */
import { matchesSearchText } from "@/application/searchText";
/* ش4: حقل البحث المشترك (type=search وزر «امسح البحث» ومفتاح البحث وإعلان العدد). */
import { SearchField } from "@/components/manage/SearchField";

export default function ProductsPage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد. */
  const { refresh: refreshSession } = useNetworkSession();
  const [active, setActive] = useState<ProductItem[] | null>(null);
  const [archived, setArchived] = useState<ProductItem[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  /* ش3: نص البحث في ذاكرة الصفحة وحدها (لا وصل ولا تخزين). */
  const [searchText, setSearchText] = useState("");
  /* #26/#27: فشل التحميل ليس «لا يوجد» — رسالة الخطأ مع إعادة المحاولة. */
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const listing = await fetchManageProducts();
    setActive(listing.active);
    setArchived(listing.archived);
    setError(null);
  }, []);
  /* #26/#27 (المرحلة 2-أ): الدالة المشتركة وحدها تقرر — انقطاع ← E-OFFLINE
   * مع إعادة محاولة (لا فراغاً)، و401 ← تحديث الجلسة فبوابة الدخول الموجودة،
   * و404 manage_v2_project ← البداية، وكل ما عداهما ← رسالة خطأ بلا انتقال. */
  const reload = useCallback(() => {
    load().catch((cause: unknown) => {
      const failure = classifyManageLoadFailure(cause);
      if (failure === "auth") {
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        navigate("/manage/start");
        return;
      }
      setError(manageErrorText(cause));
    });
  }, [load, navigate, refreshSession]);
  useEffect(() => {
    reload();
  }, [reload]);

  /* ش3: البحث بالاسم بعد تطبيع العربية؛ النص الفارغ لا يبحث. */
  const searching = searchText.trim().length > 0;
  const activeMatches = useMemo(
    () => (searching ? (active ?? []).filter(p => matchesSearchText(searchText, [p.name])) : (active ?? [])),
    [active, searchText, searching],
  );
  const archivedMatches = useMemo(
    () => (searching ? archived.filter(p => matchesSearchText(searchText, [p.name])) : archived),
    [archived, searchText, searching],
  );
  /* أثناء البحث يُفتح قسم المؤرشف وحده إن كان فيه تطابق؛ وبلا بحث حالته
   * كما تركها المستخدم. */
  const archivedShown = searching ? archivedMatches : archived;
  const archivedOpen = searching ? archivedMatches.length > 0 : showArchived;

  /** صف واحد: الاسم والوحدة وسعر البيع وتكلفة الوحدة (أو «غير معروفة»). */
  function productRow(product: ProductItem, withArchivedChip: boolean) {
    return (
      <button
        key={product.productId}
        type="button"
        className="micro-manage-row"
        onClick={() => navigate(`/manage/products/${product.productId}`)}
      >
        <span className="micro-manage-row__main">
          <span className="micro-manage-row__title">
            {product.name}
            {withArchivedChip ? ` · ${t("l.archived")}` : ""}
          </span>
          {/* #54 (المرحلة 2-ج): سعر البيع في مكان المبلغ البارز (كانت
           * التكلفة بلا تسمية) — والتكلفة في السطر الثاني مع اسمها. */}
          <span className="micro-manage-row__amount">
            {visibleMoneyText(jodInputText(product.unitPriceFils))} {t("l.currency")}
          </span>
        </span>
        <span className="micro-manage-row__meta">
          {product.unitCostFils === null
            ? `${product.unitLabel ?? ""} · ${t("l.unit_cost_unknown")}`
            : `${product.unitLabel ?? ""} · ${t("f.unit_cost")}: ${visibleMoneyText(jodInputText(product.unitCostFils))} ${t("l.currency")}`}
        </span>
      </button>
    );
  }

  /* #26/#27: الفشل يظهر برسالة وزر إعادة محاولة — لا قائمة فارغة كاذبة. */
  if (error !== null) {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {error}
        </Notice>
        <Button action="secondary" onClick={reload}>
          {t("a.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.products")}</h1>
        {/* أمر «المكونات المحفوظة» (31/12/2026 — م2): «مكوناتي» تُفتح من هنا. */}
        <Button action="secondary" onClick={() => navigate("/manage/saved-components")}>
          {t("s.saved_components")}
        </Button>
        <Button action="create" onClick={() => navigate("/manage/products/new")}>
          {t("a.add_product")}
        </Button>
      </header>

      {/* ش3: حقل البحث — يظهر حين يوجد أي منتج (نشط أو مؤرشف) فقط. */}
      {active !== null && active.length + archived.length > 0 ? (
        <SearchField
          value={searchText}
          onChange={setSearchText}
          label={t("t.search")}
          testId="manage-products-search"
          resultCount={searching ? activeMatches.length + archivedMatches.length : undefined}
        />
      ) : null}

      {active === null ? (
        <span className="micro-manage-page__loading" />
      ) : searching ? (
        /* ش3: بلا أي تطابق (نشط أو مؤرشف) «لا توجد نتائج»؛ وإلا النشطة
         * المطابقة في مكانها والمؤرشف المطابق في قسمه. */
        activeMatches.length + archivedMatches.length === 0 ? (
          <EmptyState title={t("e.empty_search")} />
        ) : activeMatches.length > 0 ? (
          <div className="micro-manage-rows">{activeMatches.map(p => productRow(p, false))}</div>
        ) : null
      ) : active.length === 0 ? (
        <EmptyState
          title={t("e.empty_products")}
          action={
            <Button action="create" onClick={() => navigate("/manage/products/new")}>
              {t("a.add_product")}
            </Button>
          }
        />
      ) : (
        <div className="micro-manage-rows">{active.map(p => productRow(p, false))}</div>
      )}

      {/* قسم مطوي: المنتجات المؤرشفة (نفس الصفوف مع «مؤرشفة»). */}
      {archivedShown.length > 0 ? (
        <section className="micro-manage-section">
          <button
            type="button"
            className="micro-manage-link"
            aria-expanded={archivedOpen}
            onClick={() => setShowArchived(open => !open)}
          >
            {t("t.archived_section")}
          </button>
          {archivedOpen ? (
            <div className="micro-manage-rows">{archivedShown.map(p => productRow(p, true))}</div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
