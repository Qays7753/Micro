/**
 * M5.2 (UX P-10 «مشروعي الآن» + §8/§8.2 + §7.2): صورة اللحظة وشو لازم
 * يعمل المستخدم هلأ — وجهة الفتح دائمًا.
 *
 * المحتوى بالترتيب الحرفي: الرأس (الاسم + الإعدادات) · بطاقة العودة بعد
 * الانقطاع (§7.2 — أول عنصر، تبقى حتى إكمال التدفق، لا فتح تلقائي لأي
 * صفحة) · تنبيه الرصيد السالب · الرصيد · [د5: زرّا «راجع فلوسك»
 * و«مواعيد الدفع» تحت البطاقة] · [د6: سطر ربح الشهر] · المستحقات ·
 * الالتزامات · [د5: قسم «مواعيد الدفع» — دفعات يحتاجك] · تذكير
 * المطابقة (R-8 — مخفي عند ظهور التنبيه السالب؛ «لاحقاً» يخفيه للجلسة
 * G-10) · طلبات اليوم والغد · الطلبات المتأخرة · المستحقات المتأخرة ·
 * الأزرار السريعة C-07.
 *
 * كل رقم من استجابات الخادم كما هي (صفر حساب): الأرصدة نصوصها الجاهزة،
 * ومؤشرات §8.2 الخام تُنسّق بطبقة العرض (R-20/G-24). تجميع اليوم/الغد
 * مقارنة نصوص تواريخ من الخادم (لا حساب مالي)؛ «الغد» بنواة التاريخ
 * المشتركة.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Settings } from "lucide-react";
import { Button, LoadingState, Notice } from "@/components/primitives";
import { QuickActionBar } from "@/components/manage/QuickActionBar";
import { useManageFormLinks } from "@/components/manage/formLinks";
import { OrderRow, paidOfText } from "@/components/manage/OrderRow";
import { t } from "@/application/manage/strings";
import {
  ageTextR19,
  fill,
  formatDateR21,
  jodDashboardAmount,
  nextLocalDate,
  manageErrorText,
} from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { paidTarget } from "@/pages/manage/PaymentDatesPage";
import {
  detectAbsence,
  fetchManageFigures,
  fetchManageProject,
  fetchManageSaleRows,
  fetchPaymentDates,
  fetchReconciliationLog,
  classifyManageLoadFailure,
  type ManageFiguresResponse,
  type PaymentDatesRow,
  type ProjectStateResponse,
  type ReconciliationLogResponse,
  type SaleRow,
} from "@/application/manage/api";
import { todayInAmman } from "@/application/time";

/** G-10: «لاحقاً» يخفي التذكير حتى الفتح الجاي — حالة جلسة (نمط lastHomePeriod). */
let reminderDismissedThisSession = false;

type NowState =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; data: ReadyData };

interface ReadyData {
  project: ProjectStateResponse;
  figures: ManageFiguresResponse;
  log: ReconciliationLogResponse;
  rows: SaleRow[];
  /** د5: دفعات «يحتاجك» — قراءة مستقلة يخفي فشلها القسم وحده. */
  needsYou: PaymentDatesRow[];
}

export default function NowPage() {
  const [, navigate] = useLocation();
  /* #42 (المرحلة 2-ج): روابط النماذج من هذه الصفحة تحمل from=%2F. */
  const formTo = useManageFormLinks();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const [state, setState] = useState<NowState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    /* §7.2-1: الكشف عند فتح التطبيق — كتابة حتمية بالحالة (المفتوح يتمدد)؛
     * فشلها الشبكي لا يمنع قراءة الصفحة (الاتصال كله خارج حينها). */
    try {
      await detectAbsence();
    } catch {
      /* honest: the reads below will tell the truth about connectivity */
    }
    try {
      /* د5: قراءة «يحتاجك» مستقلة — فشلها وحده لا يُسقط الصفحة (القسم يختفي
       * بصمت كبقية القراءات الثانوية). ص5 (تصحيحات 30/12/2026): تُطلب مع
       * القراءات الأربع بالتوازي لا بعدها — انتظارها بعد اكتمالهن كان يبطئ
       * الرئيسية؛ ومع بطاقة العودة لا يظهر القسم أصلاً (المراجعة تسأل عنها)
       * وإن أُجريت القراءة، فالانقطاع لا يُعرف إلا من قراءة المشروع. */
      const [project, figures, log, rowsResponse, needsYouRead] = await Promise.all([
        fetchManageProject(),
        fetchManageFigures("month", { lists: false }),
        fetchReconciliationLog(),
        fetchManageSaleRows(),
        fetchPaymentDates().then(
          response => response.needsYou,
          () => null,
        ),
      ]);
      const needsYou = project.openAbsence === null && needsYouRead !== null ? needsYouRead : [];
      setState({
        phase: "ready",
        data: { project, figures, log, rows: rowsResponse.sales, needsYou },
      });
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
  }, [navigate, refreshSession]);

  useEffect(() => {
    void load();
  }, [load]);

  /* 6.6 (SYS-46): مكوّن التحميل الواحد — role=status ونص ظاهر. */
  if (state.phase === "loading") {
    return (
      <LoadingState className="micro-manage-page" label={t("l.loading")}>
        <span className="micro-manage-page__loading" />
      </LoadingState>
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

  const { project, figures, rows, needsYou } = state.data;
  const today = todayInAmman();
  const tomorrow = nextLocalDate(today);

  /* §7.3/UX: التنبيه السالب لصندوق معروف فقط (المجهول بلا تنبيه). */
  const activeBoxes = figures.boxes.filter(box => box.status === "active");
  const negativeKnown = activeBoxes.some(box => box.openingStatus === "known" && (box.balanceFils ?? 0) < 0);
  const unknownBalance = figures.flags.unknownBalance;
  /* أمر «راجع فلوسك» 29/12/2026 (ر5): الحالتان تفتحان «راجع فلوسك» نفسها
   * (بطاقة العودة وتذكير R-8 — المراجعة تجمع الخطوات) فلا يتنافسان على
   * الانتباه: عند ظهور بطاقة العودة يختفي التذكير. */
  const showReminder =
    state.data.log.due && !negativeKnown && !reminderDismissedThisSession && project.openAbsence === null;

  /* G-06: طلبات اليوم والغد — غير المسلَّم وغير الملغى بتاريخ التخطيط، بغض
   * النظر عن المتتبّع؛ التجميع مقارنة نص تاريخ الخادم (لا حساب مالي). */
  const openRows = rows.filter(row => row.deliveredOn === null && row.status !== "cancelled");
  const todayRows = openRows.filter(row => row.plannedDeliveryOn === today);
  const tomorrowRows = openRows.filter(row => row.plannedDeliveryOn === tomorrow);
  const overdueRows = openRows.filter(row => row.status === "overdue");
  const overdueReceivables = figures.overdueReceivables;

  const totalText = figures.totalBalance.fils === null ? "" : figures.totalBalance.textDashboard;
  const cashBox = activeBoxes.find(box => box.kind === "cash");
  const accountBox = activeBoxes.find(box => box.kind === "account");
  const twoBoxes = cashBox !== undefined && accountBox !== undefined;
  const boxText = (box: typeof cashBox): string =>
    box === undefined
      ? ""
      : box.balanceFils === null
        ? t("l.unknown_balance")
        : visibleMoneyText(box.textDashboard ?? "");
  const breakdown =
    twoBoxes && cashBox !== undefined && accountBox !== undefined
      ? `${t("f.cash")} ${boxText(cashBox)} · ${t("f.account")} ${boxText(accountBox)}`
      : null;

  return (
    <div className="micro-manage-page">
      {/* ١. الرأس: اسم المشروع + الإعدادات (P-11). */}
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{project.name}</h1>
        <button
          type="button"
          className="micro-manage-icon-button"
          aria-label={t("t.settings")}
          onClick={() => navigate("/manage/settings")}
        >
          <Settings aria-hidden="true" />
        </button>
      </header>

      {/* ٢. بطاقة العودة بعد الانقطاع (§7.2 — لا فتح تلقائي). */}
      {project.openAbsence !== null ? (
        <section className="micro-manage-card" data-testid="manage-return-card">
          <p className="micro-manage-card__line">
            {fill("r.absence_intro", { days: String(project.openAbsence.daysSinceLastRecord) })}
          </p>
          <div className="micro-manage-card__actions">
            <Button action="create" onClick={() => navigate("/manage/review")}>
              {t("a.start")}
            </Button>
          </div>
        </section>
      ) : null}

      {/* ٣. تنبيه الرصيد السالب (صندوق معروف أقل من صفر — §7.3) — ر5: يبقى
       * يفتح المطابقة مباشرة (نص الأمر). */}
      {negativeKnown ? (
        <section className="micro-manage-card">
          <p className="micro-manage-card__line">{t("w.negative_box")}</p>
          <div className="micro-manage-card__actions">
            <Button action="create" onClick={() => navigate("/manage/reconcile?from=%2F")}>
              {t("a.start_recon")}
            </Button>
          </div>
        </section>
      ) : null}

      {/* ٤. الرصيد: الإجمالي + التفصيل مع صندوقين؛ المجهول مكانه. */}
      <button
        type="button"
        className="micro-manage-card micro-manage-card--clickable"
        onClick={() => navigate("/manage/boxes")}
      >
        {unknownBalance ? (
          /* N-37: جملة الرصيد المجهول الكاملة مكان جملة الرصيد. */
          <p className="micro-manage-card__line">{t("s.balance_unknown")}</p>
        ) : (
          <p className="micro-manage-card__line">{fill("s.balance", { amount: totalText })}</p>
        )}
        {twoBoxes && cashBox !== undefined && accountBox !== undefined ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("f.cash")} {boxText(cashBox)} · {t("f.account")} {boxText(accountBox)}
          </p>
        ) : null}
      </button>

      {/* د5 (أمر «مواعيد الدفع» 30/12/2026): زران تحت بطاقة الرصيد — راجع
       * فلوسك ومواعيد الدفع؛ البطاقة نفسها تبقى تفتح الصناديق. */}
      <div className="micro-manage-card__actions" data-testid="now-money-buttons">
        <Button action="secondary" onClick={() => navigate("/manage/review")}>
          {t("s.money_review")}
        </Button>
        <Button action="secondary" onClick={() => navigate("/manage/payment-dates")}>
          {t("s.payment_dates")}
        </Button>
      </div>

      {/* د6: ربح الشهر بسطر واحد — الرقم نفسه في «المالية» لفترة الشهر
       * (figures.netProfit.textDashboard)، والضغط يفتح قائمة الدخل الشهرية.
       * شهر بلا مبيعات ولا مصاريف: السطر لا يظهر. */}
      {figures.sales.fils !== 0 || figures.expenses.fils !== 0 ? (
        <button
          type="button"
          className="micro-manage-card micro-manage-card--clickable"
          data-testid="now-month-profit"
          onClick={() => navigate("/manage/finance/income?period=month")}
        >
          <p className="micro-manage-card__line">
            <span>{t("f.this_month")}</span>
            <span>{fill("c.profit", { amount: visibleMoneyText(figures.netProfit.textDashboard) })}</span>
          </p>
        </button>
      ) : null}

      {/* ٥. المستحقات لك — تخفى عند الصفر. */}
      {figures.receivables.fils !== 0 ? (
        <button
          type="button"
          className="micro-manage-card micro-manage-card--clickable"
          onClick={() => navigate("/manage/balances?tab=to_me")}
        >
          <p className="micro-manage-card__line">
            {fill("s.receivables", { amount: figures.receivables.textDashboard })}
          </p>
        </button>
      ) : null}

      {/* ٦. الالتزامات عليك — N-26 بلا دفعات مقدمة؛ تخفى عند الصفر. */}
      {figures.payables.fils !== 0 ? (
        <button
          type="button"
          className="micro-manage-card micro-manage-card--clickable"
          onClick={() => navigate("/manage/balances?tab=by_me")}
        >
          <p className="micro-manage-card__line">
            {figures.payablesPrepayments.fils === 0
              ? fill("s.payables_no_pre", { amount: figures.payables.textDashboard })
              : fill("s.payables", {
                  amount: figures.payables.textDashboard,
                  pre: figures.payablesPrepayments.textDashboard,
                })}
          </p>
        </button>
      ) : null}

      {/* د5: «مواعيد الدفع» — دفعات يحتاجك صاحب المشروع (حتى 3) بزُر
       * «دفعت» لكل صف، و«عرض الكل» إلى الشاشة عند الفائض. لا تظهر مع بطاقة
       * العودة (المراجعة تسأل عنها)، وفشل قراءتها وحدها لا يُسقط الصفحة. */}
      {needsYou.length > 0 ? (
        <section className="micro-manage-section" data-testid="now-needs-you">
          <h2 className="micro-manage-section__title">{t("s.payment_dates")}</h2>
          <div className="micro-manage-rows">
            {needsYou.slice(0, 3).map(row => (
              <div
                className="micro-manage-row"
                key={`${row.source}:${row.scheduleId ?? row.lineId}:${row.dueOn}`}
                data-testid={`now-needs-you-${row.scheduleId ?? row.lineId}`}
              >
                <div className="micro-manage-row__main">
                  <span className="micro-manage-row__title">
                    {row.name.length > 0 ? row.name : t("l.no_name")}
                  </span>
                </div>
                <div className="micro-manage-row__meta">
                  <span>{formatDateR21(row.dueOn)}</span>
                  <span>{visibleMoneyText(row.amountText)}</span>
                </div>
                <div className="micro-manage-row__actions">
                  <Button action="secondary" onClick={() => navigate(paidTarget("/", row))}>
                    {t("a.paid")}
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {needsYou.length > 3 ? (
            <button
              type="button"
              className="micro-manage-link"
              onClick={() => navigate("/manage/payment-dates")}
            >
              {t("a.view_all")}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* ٧. تذكير المطابقة (R-8) — يختفي مع التنبيه السالب؛ «لاحقاً» G-10. */}
      {showReminder ? (
        <section className="micro-manage-card" data-testid="manage-recon-reminder">
          {/* G-09 (قراءة موثقة): مع صندوق مجهول تسقط جملة «رصيدك المسجَّل…»
           * (سابقة P-50: «صفوف الصناديق بدون الجملة») — والأزرار تبقى بحكم
           * R-8؛ المطابقة هي طريق المجهول إلى المعرفة. */}
          {unknownBalance ? null : (
            <p className="micro-manage-card__line">
              {breakdown === null
                ? fill("r.prompt_single", { total: totalText })
                : fill("r.prompt", { total: totalText, breakdown })}
            </p>
          )}
          <div className="micro-manage-card__actions">
            {/* ر5 (أمر «راجع فلوسك» 29/12/2026): التذكير الأسبوعي يفتح
             * «راجع فلوسك» — وجهة العدّ فيها. */}
            <Button action="create" onClick={() => navigate("/manage/review")}>
              {t("a.start_recon")}
            </Button>
            <Button
              action="quiet"
              onClick={() => {
                reminderDismissedThisSession = true;
                setState({ ...state });
              }}
            >
              {t("d.recon_later")}
            </Button>
          </div>
        </section>
      ) : null}

      {/* ٨. طلبات اليوم والغد (G-06). */}
      {todayRows.length > 0 || tomorrowRows.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("s.today_orders")}</h2>
          {todayRows.length > 0 ? (
            <>
              <p className="micro-manage-section__title micro-manage-section__title--sub">{t("a.today")}</p>
              <div className="micro-manage-rows">
                {/* حد أقصى 5 صفوف للقسم كله (اليوم+غدًا — تدقيق L4). */}
                {todayRows.slice(0, 5).map(row => (
                  <OrderRow
                    key={row.id}
                    saleId={row.id}
                    customerName={row.customerName}
                    titleText={row.titleText}
                    firstLineDescription={row.firstLineDescription}
                    status={row.status}
                    paidText={paidOfText(row, "dashboard")}
                    action={{
                      labelKey: "a.deliver",
                      /* #42 (المرحلة 2-ج): التسليم من «مشروعي الآن» يعود
                       * إليها بعد الحفظ (from=%2F) لا إلى صفحة الطلب. */
                      onClick: () => navigate(formTo(`/manage/op/deliver/${row.id}`)),
                    }}
                  />
                ))}
              </div>
            </>
          ) : null}
          {tomorrowRows.length > 0 ? (
            <>
              <p className="micro-manage-section__title micro-manage-section__title--sub">
                {t("a.tomorrow")}
              </p>
              <div className="micro-manage-rows">
                {tomorrowRows.slice(0, Math.max(0, 5 - todayRows.length)).map(row => (
                  <OrderRow
                    key={row.id}
                    saleId={row.id}
                    customerName={row.customerName}
                    titleText={row.titleText}
                    firstLineDescription={row.firstLineDescription}
                    status={row.status}
                    paidText={paidOfText(row, "dashboard")}
                  />
                ))}
              </div>
            </>
          ) : null}
          {/* «عرض الكل» عند تجاوز القسم (بمجموعتيه) خمسة (تدقيق L4:
           * كان يكفي فائض «اليوم» وحده فتُقتطع صفوف «غدًا» بلا مخرج). */}
          {todayRows.length + tomorrowRows.length > 5 ? (
            <button
              type="button"
              className="micro-manage-link"
              onClick={() => navigate(`/manage/tracker?day=${today}`)}
            >
              {t("a.view_all")}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* ٩. الطلبات المتأخرة. */}
      {overdueRows.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("s.overdue_orders")}</h2>
          <div className="micro-manage-rows">
            {overdueRows.slice(0, 5).map(row => (
              <OrderRow
                key={row.id}
                saleId={row.id}
                customerName={row.customerName}
                titleText={row.titleText}
                firstLineDescription={row.firstLineDescription}
                status={row.status}
                paidText={paidOfText(row, "dashboard")}
                action={{
                  labelKey: "a.deliver",
                  /* #42 (المرحلة 2-ج): مثل طلبات اليوم — العودة إلى
                   * «مشروعي الآن» بعد الحفظ. */
                  onClick: () => navigate(formTo(`/manage/op/deliver/${row.id}`)),
                }}
              />
            ))}
          </div>
          {overdueRows.length > 5 ? (
            <button
              type="button"
              className="micro-manage-link"
              onClick={() => navigate("/manage/tracker?mode=list")}
            >
              {t("a.view_all")}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* ١٠. المستحقات المتأخرة (N-05) — حد أقصى 3 + عرض الكل. */}
      {overdueReceivables.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("s.overdue_receivables")}</h2>
          <div className="micro-manage-rows">
            {overdueReceivables.slice(0, 3).map(line => (
              <button
                key={line.lineId}
                type="button"
                className="micro-manage-row"
                onClick={() => navigate(`/manage/balances/${line.lineId}`)}
              >
                <span className="micro-manage-row__title">
                  {fill("s.overdue_receivable", {
                    name: line.counterpartyName ?? t("l.no_name"),
                    amount: jodDashboardAmount(line.outstandingFils),
                    age: ageTextR19(line.originOn, today),
                  })}
                </span>
              </button>
            ))}
          </div>
          {overdueReceivables.length > 3 ? (
            <button
              type="button"
              className="micro-manage-link"
              onClick={() => navigate("/manage/balances?tab=to_me")}
            >
              {t("a.view_all")}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* ١١. الأزرار السريعة C-07 — ثابتة أسفل الشاشة. */}
      <QuickActionBar />
    </div>
  );
}
