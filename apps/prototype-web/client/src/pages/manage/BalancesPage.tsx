/**
 * M5.6 (UX P-44 «المستحقات والالتزامات» + §8.2): مين إلك ومين عليك —
 * مفتاح «لك/عليك» يفتح على الجهة التي جاء منها (?tab=)، صفوف الخطوط
 * المفتوحة (النوع بتسمية الكتالوف والمتبقي نص الخادم G-03 والعمر C-11
 * R-19)، والمجموعة «الدفعات المقدمة لطلبات قادمة»، وزرا الإضافة.
 *
 * سطح قراءة يبقي الشريط (U-005). المسددة بالكامل لا تظهر.
 *
 * ش3 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): حقل بحث باسم الشخص
 * في التبويب المفتوح، ويشمل قسم الدفعات المقدمة، محلياً فوق بيانات الصفحة
 * بلا طلب جديد. إن لم يوجد شيء هنا ووُجد في التبويب الآخر يظهر تحت «لا
 * توجد نتائج» زر باسم التبويب الآخر وعدد نتائجه، والنص يبقى بعد الانتقال
 * (حالة الصفحة). المجاميل لا تتغير مع البحث. نص البحث في ذاكرة الصفحة وحدها.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useManageFormLinks } from "@/components/manage/formLinks";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, ChoiceRow, ChoiceButton, EmptyState, Notice } from "@/components/primitives";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { ageTextR19, fill, jodInputText, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
/* ش3: قاعدة المطابقة الواحدة المشتركة (تطبيع العربية للطرفين). */
import { matchesSearchText } from "@/application/searchText";
/* ش4: حقل البحث المشترك (type=search وزر «امسح البحث» ومفتاح البحث وإعلان العدد). */
import { SearchField } from "@/components/manage/SearchField";
import {
  classifyManageLoadFailure,
  fetchManageFigures,
  type ManageFiguresResponse,
} from "@/application/manage/api";

/** تسمية نوع الخط (§10 — N-27/N-28/N-29 بمفاتيحها). */
const LINE_KIND_KEYS: Readonly<Record<string, ManageStringKey>> = {
  sale_remainder: "l.kind_sale_remainder",
  supplier: "l.kind_supplier",
  customer_refund: "l.kind_customer_refund",
  prior_receivable: "f.prior_receivable",
  prior_payable: "f.prior_payable",
  borrowed: "f.source_borrowed",
  loan_given: "f.withdraw_loan",
};

type BalancesState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; figures: ManageFiguresResponse; tab: "to_me" | "by_me" };

export default function BalancesPage() {
  const [, navigate] = useLocation();
  /* #42 (المرحلة 2-ج): إضافة المستحق/الالتزام السابق من هذه الصفحة تحمل
   * from = القائمة بتبويبها فبعد الحفظ يعود إليها. */
  const formTo = useManageFormLinks();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const search = useSearch();
  const tab = new URLSearchParams(search).get("tab") === "by_me" ? "by_me" : "to_me";
  const [state, setState] = useState<BalancesState>({ phase: "loading" });
  /* ش3: نص البحث في ذاكرة الصفحة وحدها (لا وصل ولا تخزين). */
  const [searchText, setSearchText] = useState("");

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", figures: await fetchManageFigures("month"), tab });
    } catch (error) {
      const failure = classifyManageLoadFailure(error);
      if (failure === "auth") {
        /* #26/#27: 401 ← تحديث الجلسة فتظهر بوابة الدخول الموجودة. */
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        /* 404 الموحّد: لا مشروع مالي بعد ← P-01 (R-24). */
        navigate("/manage/start");
        return;
      }
      /* #26/#27: انقطاع ← E-OFFLINE، و500/503 وكل ما عداهما ← رسالة
       * الخطأ مع إعادة المحاولة — بلا انتقال. */
      setState({ phase: "error", message: manageErrorText(error) });
    }
  }, [navigate, refreshSession, tab]);
  useEffect(() => {
    void load();
  }, [load]);

  if (state.phase === "loading") {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {state.message}
        </Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("a.ok")}
        </Button>
      </div>
    );
  }

  const { figures } = state;
  const today = todayInAmman();
  /* الخطوط المفتوحة فقط (المسددة بالكامل لا تظهر) — من الأقدم. */
  const open = figures.balanceLines
    .filter(line => line.direction === tab && line.outstandingFils > 0)
    .sort((a, b) => a.originOn.localeCompare(b.originOn));
  /* الدفعات المقدمة لطلبات قادمة (G-03): طلب غير مسلَّم عليه دفعة. */
  const prepaySales = figures.salesList
    .filter(sale => sale.deliveredOn === null && sale.prepaymentFils > 0)
    .sort((a, b) => a.registeredOn.localeCompare(b.registeredOn));

  /* ش3: البحث باسم الشخص في التبويب المفتوح (الخطوط المفتوحة + الدفعات
   * المقدمة في «عليك»)؛ وعدد نتائج التبويب الآخر من البيانات نفسها بلا
   * طلب جديد. «بدون اسم» ليست اسماً: الخط بلا اسم لا يطابق نص بحث. */
  const searching = searchText.trim().length > 0;
  const openMatches = open.filter(line => matchesSearchText(searchText, [line.counterpartyName]));
  const prepayMatches = prepaySales.filter(sale => matchesSearchText(searchText, [sale.customerName]));
  const hereCount = searching ? openMatches.length + (tab === "by_me" ? prepayMatches.length : 0) : 1;
  const otherTab: "to_me" | "by_me" = tab === "to_me" ? "by_me" : "to_me";
  const otherCount = searching
    ? /* تصحيح ت1 (31/12/2026): المفتوح فقط يُعدّ (outstandingFils > 0 كما
       * في open) — المسدد بالكامل لا تعرضه الصفحة فلا يصح عرض زر بعدد
       * نتائج لصفوف لن تُعرض. */
      figures.balanceLines.filter(
        line =>
          line.direction === otherTab &&
          line.outstandingFils > 0 &&
          matchesSearchText(searchText, [line.counterpartyName]),
      ).length + (otherTab === "by_me" ? prepayMatches.length : 0)
    : 0;
  const shownOpen = searching ? openMatches : open;
  const shownPrepay = searching ? prepayMatches : prepaySales;
  const hasAnyRow = figures.balanceLines.some(line => line.outstandingFils > 0) || prepaySales.length > 0;

  /** صف خط واحد: الاسم (أو «بدون اسم») مع تسمية نوعه، والمتبقي، والعمر. */
  function lineRow(line: (typeof open)[number]) {
    return (
      <button
        key={line.id}
        type="button"
        className="micro-manage-row"
        onClick={() => navigate(`/manage/balances/${line.id}`)}
      >
        <span className="micro-manage-row__main">
          <span className="micro-manage-row__title">
            {(line.counterpartyName ?? t("l.no_name")) +
              " · " +
              (LINE_KIND_KEYS[line.kind] === undefined ? line.kind : t(LINE_KIND_KEYS[line.kind]!))}
          </span>
          <span className="micro-manage-row__amount">{visibleMoneyText(line.text)}</span>
        </span>
        <span className="micro-manage-row__meta">
          {ageTextR19(line.originOn, today)}
          {line.overdue ? ` · ${t("st.overdue")}` : ""}
        </span>
      </button>
    );
  }

  /* ش3: «لا توجد نتائج» — ومعه زر باسم التبويب الآخر وعدد نتائجه إن وُجد
   * هناك تطابق (من البيانات نفسها بلا طلب جديد). */
  const emptySearch = (
    <EmptyState
      title={t("e.empty_search")}
      action={
        otherCount > 0 ? (
          <Button action="secondary" onClick={() => navigate(`/manage/balances?tab=${otherTab}`)}>
            {fill("a.search_other_tab", {
              tab: t(otherTab === "by_me" ? "t.by_me" : "t.to_me"),
              n: String(otherCount),
            })}
          </Button>
        ) : undefined
      }
    />
  );

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.balances")}</h1>
      </header>

      {/* ش3: حقل البحث — يظهر حين يوجد أي صف في الصفحة (أي تبويب) فقط. */}
      {hasAnyRow ? (
        <SearchField
          value={searchText}
          onChange={setSearchText}
          label={t("t.search")}
          testId="manage-balances-search"
          resultCount={searching ? hereCount : undefined}
        />
      ) : null}

      {/* 2. مفتاح «لك / عليك» — يفتح على الجهة التي جاء منها. */}
      <ChoiceRow>
        <ChoiceButton selected={tab === "to_me"} onClick={() => navigate("/manage/balances?tab=to_me")}>
          {t("t.to_me")}
        </ChoiceButton>
        <ChoiceButton selected={tab === "by_me"} onClick={() => navigate("/manage/balances?tab=by_me")}>
          {t("t.by_me")}
        </ChoiceButton>
      </ChoiceRow>

      {tab === "to_me" ? (
        <>
          {/* 3. لك: الجملة ثم صفوف الخطوط + زر الإضافة. */}
          <p className="micro-manage-card__line">
            {fill("s.receivables", { amount: figures.receivables.textDashboard })}
          </p>
          {searching ? (
            /* ش3: أثناء البحث الصفوف المطابقة وحدها، أو «لا توجد نتائج». */
            shownOpen.length === 0 ? (
              emptySearch
            ) : (
              <div className="micro-manage-rows">{shownOpen.map(lineRow)}</div>
            )
          ) : open.length === 0 ? (
            <EmptyState title={t("e.empty_receivables")} />
          ) : (
            <div className="micro-manage-rows">{open.map(lineRow)}</div>
          )}
          <Button
            action="secondary"
            onClick={() => navigate(formTo("/manage/balances/add-prior?direction=to_me"))}
          >
            {t("a.add_prior")}
          </Button>
        </>
      ) : (
        <>
          {/* 4. عليك: الجملة ثم صفوف الخطوط ثم مجموعة الدفعات المقدمة + زر الإضافة. */}
          <p className="micro-manage-card__line">
            {figures.payablesPrepayments.fils > 0
              ? fill("s.payables", {
                  amount: figures.payables.textDashboard,
                  pre: figures.payablesPrepayments.textDashboard,
                })
              : fill("s.payables_no_pre", { amount: figures.payables.textDashboard })}
          </p>
          {searching ? (
            /* ش3: لا تطابق في الخطوط ولا في الدفعات المقدمة ← «لا توجد نتائج». */
            hereCount === 0 ? (
              emptySearch
            ) : shownOpen.length > 0 ? (
              <div className="micro-manage-rows">{shownOpen.map(lineRow)}</div>
            ) : null
          ) : open.length === 0 ? (
            <EmptyState title={t("e.empty_payables")} />
          ) : (
            <div className="micro-manage-rows">{open.map(lineRow)}</div>
          )}
          {/* مجموعة «الدفعات المقدمة لطلبات قادمة»: صف لكل طلب عليه دفعة
              (أثناء البحث: الطلبات المطابقة وحدها). */}
          {shownPrepay.length > 0 ? (
            <section className="micro-manage-section">
              <h2 className="micro-manage-section__title">{t("t.prepayments_group")}</h2>
              <div className="micro-manage-rows">
                {shownPrepay.map(sale => (
                  <button
                    key={sale.id}
                    type="button"
                    className="micro-manage-row"
                    onClick={() => navigate(`/manage/sale/${sale.id}`)}
                  >
                    <span className="micro-manage-row__main">
                      <span className="micro-manage-row__title">{sale.customerName ?? t("l.no_name")}</span>
                      <span className="micro-manage-row__amount">
                        {/* تدقيق L6 (R-20): صفوف القوائم بثلاث منازل دائمًا مع
                         * «د» (R-22) — صيغة اللوحة لجمل اللوحة وحدها. */}
                        {visibleMoneyText(`${jodInputText(sale.prepaymentFils)} ${t("l.currency")}`)}
                      </span>
                    </span>
                    <span className="micro-manage-row__meta">{saleStatusOf(sale.status)}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <Button
            action="secondary"
            onClick={() => navigate(formTo("/manage/balances/add-prior?direction=by_me"))}
          >
            {t("a.add_prior_payable")}
          </Button>
        </>
      )}
    </div>
  );
}

/** حالة الطلب §6 بتسمية الكتالوج. */
function saleStatusOf(status: string): string {
  const keys: Record<string, ManageStringKey> = {
    scheduled: "st.scheduled",
    overdue: "st.overdue",
    delivered_unpaid: "st.delivered_unpaid",
    completed: "st.completed",
    cancelled: "st.cancelled",
  };
  return keys[status] === undefined ? status : t(keys[status]);
}
