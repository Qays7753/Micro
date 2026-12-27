/**
 * M5.4 (UX P-31 «قائمة الدخل»): من وين إجا الربح للفترة المختارة — أرقام
 * فقط (أعمدة الربح جوا بطاقة صافي الربح بـP-30 بقرار «الرسومات جوا
 * البطاقات»): المبيعات، المرتجعات والخصومات بإشارة سالب، صافي المبيعات،
 * المصاريف بصفوف تصنيفات §10.2، صافي الربح، ثم معدات/فرق غير مفسَّر/
 * بيانات غير مكتملة بشرطها. كل المبالغ 3 منازل (R-20) نصًا من الخادم.
 *
 * الفترة المختارة تصل بالوصل ?period= (معجم المعاملات الموثق) من P-30 —
 * لتغييرها يرجع إليه (عقد P-31).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { fill, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import {
  fetchManageFigures,
  classifyManageLoadFailure,
  type ManageFiguresResponse,
  type ManagePeriod,
} from "@/application/manage/api";

const PERIOD_KINDS: readonly ManagePeriod[] = ["week", "month", "year", "since_start"];

function periodOf(search: string): ManagePeriod {
  const kind = new URLSearchParams(search).get("period");
  return PERIOD_KINDS.includes(kind as ManagePeriod) ? (kind as ManagePeriod) : "month";
}

type IncomeState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; figures: ManageFiguresResponse };

export default function IncomePage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const search = useSearch();
  const [state, setState] = useState<IncomeState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", figures: await fetchManageFigures(periodOf(search)) });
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
  }, [navigate, refreshSession, search]);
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

  /* #25 (المرحلة 2-ج): السحب الشخصي والإيداع ليسا مصاريف ولا يغيران
   * الربح — فترة فيها أحدهما ليست «بلا بيانات» (قارن P-30). */
  const periodEmpty =
    figures.sales.fils === 0 &&
    figures.expenses.fils === 0 &&
    figures.netProfit.fils === 0 &&
    figures.personalWithdrawals.fils === 0 &&
    figures.ownerDeposits.fils === 0;

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">
          {t("rep.income")} · {figures.period.labelText}
        </h1>
      </header>

      {periodEmpty ? (
        <EmptyState title={t("e.empty_period")} />
      ) : (
        <section className="micro-manage-card">
          <p className="micro-manage-card__line">
            {t("rep.sales")}: {visibleMoneyText(figures.sales.text)}
          </p>
          {/* المرتجعات والخصومات بإشارة سالب (§8: نص الخادم يحمل الإشارة). */}
          <p className="micro-manage-card__line">
            {t("rep.returns")}: {visibleMoneyText(figures.returnsAndDiscounts.text)}
          </p>
          <p className="micro-manage-card__line">
            {t("rep.net_sales")}: {visibleMoneyText(figures.netSales.text)}
          </p>
          <p className="micro-manage-card__line">
            {t("rep.expenses")}: {visibleMoneyText(figures.expenses.text)}
          </p>
          {figures.expensesByCategory.map(category => (
            <p key={category.category} className="micro-manage-card__line micro-manage-card__line--secondary">
              {t(category.category as ManageStringKey)}: {visibleMoneyText(category.text)}
            </p>
          ))}
          <p className="micro-manage-card__line micro-manage-card__title">
            {t("rep.net_profit")}: {visibleMoneyText(figures.netProfit.text)}
          </p>
          {figures.equipment.fils > 0 ? (
            <p className="micro-manage-card__line micro-manage-card__line--secondary">
              {fill("c.equipment", { amount: figures.equipment.text })}
            </p>
          ) : null}
          {figures.unexplained.shown && figures.unexplained.fils !== 0 ? (
            <p className="micro-manage-card__line micro-manage-card__line--secondary">
              {fill(figures.unexplained.fils < 0 ? "r.unexplained_less" : "r.unexplained_more", {
                amount: figures.unexplained.text,
              })}
            </p>
          ) : null}
          {figures.flags.incompletePeriod ? (
            <p className="micro-manage-card__line micro-manage-card__line--secondary">{t("l.incomplete")}</p>
          ) : null}
        </section>
      )}

      <Button action="secondary" onClick={() => navigate("/manage/finance")}>
        {t("a.back")}
      </Button>
    </div>
  );
}
