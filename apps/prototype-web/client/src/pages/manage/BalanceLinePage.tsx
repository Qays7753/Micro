/**
 * M5.6 (UX P-45 «تفاصيل المستحق أو الالتزام»): الاسم والنوع، المتبقي
 * (G-03) والعمر (C-11/R-19)، «فتح الطلب» إذا الخط من طلب، وحركات الخط
 * صفوف C-10 (كبستها ← P-42)، والأساسي حسب الجهة (تحصيل/سداد ← P-63
 * مقفولًا على الخط) و«لن يُحصَّل» (لك).
 *
 * سطح قراءة يبقي الشريط (U-005). كل رقم نص الخادم.
 *
 * و2 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): زر ثانوي
 * «ذكّره» للدين «لك» ذي المتبقي الأكبر من صفر، بعد «تحصيل» وقبل «لن
 * يُحصَّل»، يفتح ورقة الرسالة المشتركة بنص تذكير جاهز من نص الخادم
 * (المتبقي) واسم المشروع وعنوان الطلب — يراجعه المستخدم ويرسله بنفسه؛
 * لا إرسال تلقائي ولا حالة «تم التذكير» ولا حفظ للنص.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { manageFormLink } from "@/components/manage/formLinks";
import { ActivityRowView } from "@/components/manage/ActivityRowView";
import { MessageSheet } from "@/components/manage/MessageSheet";
import { buildDebtReminder } from "@/application/manage";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { ageTextR19, formatDateR21, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
import {
  fetchBalanceLine,
  fetchManageFigures,
  fetchManageProject,
  fetchSaleDetails,
  isNetworkFailure,
  setBalanceLineDueOn,
  type BalanceLineDetails,
} from "@/application/manage/api";

const LINE_KIND_KEYS: Readonly<Record<string, ManageStringKey>> = {
  sale_remainder: "l.kind_sale_remainder",
  supplier: "l.kind_supplier",
  customer_refund: "l.kind_customer_refund",
  prior_receivable: "f.prior_receivable",
  prior_payable: "f.prior_payable",
  borrowed: "f.source_borrowed",
  loan_given: "f.withdraw_loan",
};

type LineState =
  | { phase: "loading" }
  | { phase: "missing" }
  | { phase: "error"; message: string }
  | {
      phase: "ready";
      details: BalanceLineDetails;
      twoBoxes: boolean;
      /** و2: توقيع الرسالة وعنوان الطلب — يُقرآن فقط حين يظهر «ذكّره». */
      projectName: string;
      saleTitle: string | null;
    };

/** و2: «ذكّره» لدين «لك» والمتبقي أكبر من صفر فقط. */
function remindable(line: BalanceLineDetails["line"]): boolean {
  return line.direction === "to_me" && line.outstandingFils > 0;
}

export default function BalanceLinePage() {
  const [, navigate] = useLocation();
  const routeParams = useParams<{ id: string }>();
  const id = routeParams.id ?? "";
  const [state, setState] = useState<LineState>({ phase: "loading" });
  /* د5 (أمر «مواعيد الدفع» 30/12/2026): «تاريخ الدفع» لدين «عليك» ما عدا
   * customer_refund — تعيينه وتغييره وإزالته عبر setBalanceLineDueOn
   * (تعديل مباشر R-17: لا عملية ولا قيد)، وبعده يظهر الدين في «مواعيد
   * الدفع» بلا كتابة ثانية. */
  const [dueEdit, setDueEdit] = useState(false);
  const [dueDraft, setDueDraft] = useState("");
  const [dueBusy, setDueBusy] = useState(false);
  const [dueError, setDueError] = useState<string | null>(null);
  /* و2: نص التذكير المعروض في الورقة — null = لا ورقة؛ إغلاقها يلغيه. */
  const [reminder, setReminder] = useState<string | null>(null);

  async function saveDue(dueOn: string | null) {
    setDueBusy(true);
    try {
      await setBalanceLineDueOn(id, dueOn);
      setDueEdit(false);
      setDueError(null);
      await load();
    } catch (error) {
      setDueError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
    }
    setDueBusy(false);
  }

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const [details, figures] = await Promise.all([
        fetchBalanceLine(id),
        fetchManageFigures("month", { lists: false }),
      ]);
      const twoBoxes = figures.boxes.filter(box => box.status === "active").length > 1;
      /* و2: اسم المشروع وعنوان الطلب لنص التذكير — قراءتان ثانويتان لا
       * تُطلبان إلا حين يظهر الزر، وفشلهما يسقط «من طلب» أو التوقيع لا
       * الصفحة. */
      let projectName = "";
      let saleTitle: string | null = null;
      if (remindable(details.line)) {
        const [name, title] = await Promise.all([
          fetchManageProject().then(
            project => project.name,
            () => "",
          ),
          details.line.saleId !== null
            ? fetchSaleDetails(details.line.saleId).then(
                sale => sale.sale.titleText,
                () => null,
              )
            : Promise.resolve(null),
        ]);
        projectName = name;
        saleTitle = title;
      }
      setState({ phase: "ready", details, twoBoxes, projectName, saleTitle });
    } catch (error) {
      if (isNetworkFailure(error)) {
        setState({ phase: "error", message: t("E-OFFLINE") });
        return;
      }
      setState({ phase: "missing" });
    }
  }, [id]);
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
  if (state.phase === "missing") {
    return (
      <div className="micro-manage-page">
        <EmptyState title={t("e.empty_search")}>
          <Button action="secondary" onClick={() => navigate("/manage/balances")}>
            {t("a.back")}
          </Button>
        </EmptyState>
      </div>
    );
  }

  const { details, twoBoxes, projectName, saleTitle } = state;
  /* #42 (المرحلة 2-ج): تحصيل وسداد وشطب من تفاصيل المستحق تحمل from =
   * الصفحة نفسها فبعد الحفظ يعود إليها (كان يذهب إلى قائمة المستحقات). */
  const formTo = (formPath: string): string =>
    manageFormLink(formPath, `/manage/balances/${details.line.id}`);
  const toMe = details.line.direction === "to_me";
  const today = todayInAmman();

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{details.line.counterpartyName ?? t("l.no_name")}</h1>
      </header>

      {/* 1. الاسم + النوع. 2. المتبقي + العمر. */}
      <section className="micro-manage-card">
        <p className="micro-manage-card__line">
          {LINE_KIND_KEYS[details.line.kind] === undefined
            ? details.line.kind
            : t(LINE_KIND_KEYS[details.line.kind]!)}
        </p>
        <p className="micro-manage-card__line">
          {t("f.amount")}: {visibleMoneyText(details.line.outstandingText)} ·{" "}
          {ageTextR19(details.line.originOn, today)}
        </p>
      </section>

      {/* د5: «تاريخ الدفع» — دين «عليك» ما عدا customer_refund. */}
      {!toMe && details.line.kind !== "customer_refund" ? (
        <section className="micro-manage-card" data-testid="balance-line-due">
          <p className="micro-manage-card__line">
            <span>{t("f.due_date")}</span>
            <span>{details.line.dueOn === null ? null : formatDateR21(details.line.dueOn)}</span>
          </p>
          {dueEdit ? (
            <>
              <input
                type="date"
                value={dueDraft}
                onChange={event => setDueDraft(event.target.value)}
                className="micro-manage-field__input"
                data-testid="balance-line-due-input"
              />
              <div className="micro-manage-card__actions">
                <Button
                  action="commit"
                  disabled={dueBusy || dueDraft.length === 0}
                  onClick={() => void saveDue(dueDraft)}
                  data-testid="balance-line-due-save"
                >
                  {t("a.save")}
                </Button>
                <Button
                  action="quiet"
                  disabled={dueBusy}
                  onClick={() => {
                    setDueEdit(false);
                    setDueError(null);
                  }}
                >
                  {t("a.cancel")}
                </Button>
              </div>
            </>
          ) : (
            <div className="micro-manage-card__actions">
              <Button
                action="secondary"
                disabled={dueBusy}
                onClick={() => {
                  setDueDraft(details.line.dueOn ?? "");
                  setDueEdit(true);
                }}
                data-testid="balance-line-due-edit"
              >
                {details.line.dueOn === null ? t("a.set_due_date") : t("a.change_date")}
              </Button>
              {details.line.dueOn !== null ? (
                <Button
                  action="quiet"
                  disabled={dueBusy}
                  onClick={() => void saveDue(null)}
                  data-testid="balance-line-due-remove"
                >
                  {t("a.remove_due_date")}
                </Button>
              ) : null}
            </div>
          )}
          {dueError !== null ? (
            <Notice tone="error" role="alert" data-testid="balance-line-due-error">
              {dueError}
            </Notice>
          ) : null}
        </section>
      ) : null}

      {/* 3. «فتح الطلب» إذا الخط من طلب. */}
      {details.line.saleId !== null ? (
        <Button action="secondary" onClick={() => navigate(`/manage/sale/${details.line.saleId}`)}>
          {t("a.open_sale")}
        </Button>
      ) : null}

      {/* الأزرار: الأساسي حسب الجهة + «لن يُحصَّل» (لك — أي خط بأي وقت). */}
      <div className="micro-manage-card__actions">
        {toMe ? (
          <>
            <Button
              action="create"
              onClick={() => navigate(formTo(`/manage/op/collect?line=${details.line.id}`))}
            >
              {t("a.collect_now")}
            </Button>
            {/* و2: «ذكّره» بعد «تحصيل» وقبل «لن يُحصَّل» — لدين «لك» ذي متبقٍ فقط. */}
            {remindable(details.line) ? (
              <Button
                action="secondary"
                data-testid="balance-line-remind"
                onClick={() =>
                  setReminder(
                    buildDebtReminder({
                      counterpartyName: details.line.counterpartyName,
                      outstandingText: details.line.outstandingText,
                      saleTitle,
                      projectName,
                    }),
                  )
                }
              >
                {t("w.remind")}
              </Button>
            ) : null}
            <Button
              action="secondary"
              onClick={() => navigate(formTo(`/manage/op/writeoff?line=${details.line.id}`))}
            >
              {t("f.short_writeoff")}
            </Button>
          </>
        ) : (
          <Button
            action="create"
            onClick={() => navigate(formTo(`/manage/op/collect?line=${details.line.id}&pay=1`))}
          >
            {t("op.pay")}
          </Button>
        )}
      </div>

      {/* 4. الحركات على الخط (C-10) — كبستها ← P-42. */}
      {details.movements.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("s.activity")}</h2>
          <div className="micro-manage-rows">
            {details.movements.map(row => (
              <ActivityRowView key={row.operationId} row={row} twoBoxes={twoBoxes} />
            ))}
          </div>
        </section>
      ) : null}

      <Button action="quiet" onClick={() => navigate("/manage/balances")}>
        {t("a.back")}
      </Button>

      {/* و2: ورقة رسالة التذكير — لا تُفتح إلا بضغط «ذكّره» وإغلاقها يلغي التعديل. */}
      {reminder !== null ? (
        <MessageSheet title={t("w.remind")} initialText={reminder} onClose={() => setReminder(null)} />
      ) : null}
    </div>
  );
}
