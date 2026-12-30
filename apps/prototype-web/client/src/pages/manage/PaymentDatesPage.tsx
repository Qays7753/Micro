/**
 * أمر «مواعيد الدفع» وربح الشهر 30/12/2026 (د2): شاشة «مواعيد الدفع»
 * (/manage/payment-dates) — قائمة بما سيدفعه صاحب المشروع ومتى، تذكيراً
 * لا قيداً (الموعد ليس مصروفاً حتى «دفعت» — PS-3).
 *
 * كل الأرقام نصوص الخادم من القراءة الواحدة القائمة (readPaymentDates —
 * R-23: لا حساب في الواجهة)، والمجموعات من bucket لا حالة مخزنة. ما فات
 * موعده تذكير لا خطأ: بلا لون الخطأ (§3.1). المبالغ تحترم «إخفاء
 * المبالغ»، والرأس: «رصيدك» و«عليك حتى {آخر الشهر}» ثم «يبقى بعدها»
 * (سالب = «ينقصك»؛ صندوق غير معروف: «عليك حتى» وحده — L10).
 *
 * المداخل (د5): زرّا البطاقة في «مشروعي الآن» وصف «يحتاجك». لا رسالة
 * نجاح ولا «تراجع» هنا — ملك أمر آخر (نص الأمر 8).
 */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { fill, formatDateR21, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import {
  fetchPaymentDates,
  isNetworkFailure,
  type PaymentDatesResponse,
  type PaymentDatesRow,
} from "@/application/manage/api";

/** نوع الدين في سطر المواعيد — خريطة أنواع الخط نفسها في تفاصيل الخط. */
const DEBT_KIND_KEYS: Readonly<Record<string, ManageStringKey>> = {
  sale_remainder: "l.kind_sale_remainder",
  supplier: "l.kind_supplier",
  customer_refund: "l.kind_customer_refund",
  prior_receivable: "f.prior_receivable",
  prior_payable: "f.prior_payable",
  borrowed: "f.source_borrowed",
  loan_given: "f.withdraw_loan",
};

const GROUPS: ReadonlyArray<{ bucket: PaymentDatesRow["bucket"]; key: ManageStringKey }> = [
  { bucket: "overdue", key: "g.overdue_dates" },
  { bucket: "this_week", key: "g.this_week" },
  { bucket: "later_this_month", key: "g.later_this_month" },
  { bucket: "next_month", key: "g.next_month" },
];

type PageState =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; data: PaymentDatesResponse };

/** مفتاح سطر فريد: موعد بتاريخه، ودين بخطه. */
function rowKey(row: PaymentDatesRow): string {
  return row.source === "schedule" ? `s:${row.scheduleId}:${row.dueOn}` : `d:${row.lineId}`;
}

/** «دفعت» (د4): الموعد يفتح نموذج المصروف بمعاملات دفعة مفردة كما في
 * شاشة المراجعة، والدين يفتح نموذج السداد بمعاملات دين فات موعده — لا
 * يُسجَّل شيء قبل «حفظ» النموذج (L2)، وfrom هذه الشاشة فالرجوع إليها. */
function paidTarget(pageFrom: string, row: PaymentDatesRow): string {
  const from = encodeURIComponent(pageFrom);
  if (row.source === "schedule") {
    return `/manage/op/expense?review=1&schedule=${encodeURIComponent(row.scheduleId ?? "")}&dueOn=${row.dueOn}&amountFils=${row.amountFils}&category=${encodeURIComponent(row.category ?? "")}&from=${from}`;
  }
  return `/manage/op/collect?review=1&pay=1&line=${encodeURIComponent(row.lineId ?? "")}&amountFils=${row.amountFils}&from=${from}`;
}

export default function PaymentDatesPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  /* د5: الرجوع مرة واحدة يعيد إلى ما قبل الشاشة — من المصدر إن كان مساراً
   * داخلياً آمناً، وإلا الرئيسية (نمط originPath القائم). */
  const fromParam = new URLSearchParams(search).get("from");
  const originPath =
    fromParam !== null && (fromParam === "/" || fromParam.startsWith("/manage/")) ? fromParam : "/";

  const [state, setState] = useState<PageState>({ phase: "loading" });
  /** ورقة «أضف موعداً» (د3) — الزر يفتحها، وحالتها هنا. */
  const [addOpen, setAddOpen] = useState(false);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", data: await fetchPaymentDates() });
    } catch (error) {
      setState({
        phase: "error",
        message: isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error),
      });
    }
  }, []);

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
          {t("a.retry")}
        </Button>
      </div>
    );
  }

  const { header, rows } = state.data;
  const groups = GROUPS.map(group => ({
    ...group,
    rows: rows.filter(row => row.bucket === group.bucket),
  }));
  /* §3.4: «لا مواعيد دفع» حين لا صفوف ولا مواعيد أصلاً؛ و«دفعت كل مواعيد
   * هذا الشهر» حين توجد مواعيد ولا شيء يستحق حتى آخر الشهر (hasSchedules
   * هو الحقل الواحد الذي يميّز الحالتين). */
  const noSchedules = rows.length === 0 && !state.data.hasSchedules;
  const paidAllMonth = state.data.hasSchedules && header.dueUntilMonthEndFils === 0;

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.payment_dates")}</h1>
      </header>
      <Button action="quiet" onClick={() => navigate(originPath)}>
        {t("a.back")}
      </Button>

      {/* الرأس (§3.1): «رصيدك» و«عليك حتى {آخر الشهر}» ثم «يبقى بعدها» —
       * صندوق غير معروف: «عليك حتى» وحده (L10). */}
      <section className="micro-manage-card" data-testid="payment-dates-header">
        {header.unknownBalance ? null : (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {fill("s.balance", { amount: visibleMoneyText(header.balanceText ?? "") })}
          </p>
        )}
        <p className="micro-manage-card__line micro-manage-card__line--secondary">
          <span>{fill("f.due_until", { date: header.monthEndText })}</span>
          <span>{visibleMoneyText(header.dueUntilMonthEndText)}</span>
        </p>
        {header.unknownBalance ? null : (
          <>
            <hr className="micro-manage-card__rule" />
            {header.negative ? (
              <p
                className="micro-manage-card__line micro-manage-card__line--amount"
                data-testid="payment-dates-remains"
              >
                {fill("f.missing_amount", { amount: visibleMoneyText(header.remainsAfterText ?? "") })}
              </p>
            ) : (
              <p
                className="micro-manage-card__line micro-manage-card__line--amount"
                data-testid="payment-dates-remains"
              >
                <span>{t("f.remains_after")}</span>
                <span>{visibleMoneyText(header.remainsAfterText ?? "")}</span>
              </p>
            )}
          </>
        )}
      </section>

      {/* §3.4: الحالتان المعتمدتان — فوق المجموعات لا مكانهما. */}
      {paidAllMonth ? (
        <p className="micro-manage-card__line" data-testid="payment-dates-paid-all">
          {t("e.paid_all_month")}
        </p>
      ) : null}

      {groups.map(group =>
        group.rows.length === 0 ? null : (
          <section
            className="micro-manage-section"
            key={group.bucket}
            data-testid={`payment-dates-group-${group.bucket}`}
          >
            <h2 className="micro-manage-section__title">{t(group.key)}</h2>
            <div className="micro-manage-rows">
              {group.rows.map(row => (
                <div
                  className="micro-manage-row"
                  key={rowKey(row)}
                  data-testid={`payment-dates-row-${rowKey(row)}`}
                >
                  <div className="micro-manage-row__main">
                    <span className="micro-manage-row__title">
                      {row.name.length > 0 ? row.name : t("l.no_name")}
                    </span>
                  </div>
                  <div className="micro-manage-row__meta">
                    <span>{formatDateR21(row.dueOn)}</span>
                    <span>
                      {row.source === "schedule"
                        ? row.repeat === "monthly"
                          ? t("f.every_month")
                          : null
                        : DEBT_KIND_KEYS[row.kind ?? ""] === undefined
                          ? (row.kind ?? "")
                          : t(DEBT_KIND_KEYS[row.kind ?? ""]!)}
                    </span>
                  </div>
                  <div className="micro-manage-row__actions">
                    <span>{visibleMoneyText(row.amountText)}</span>
                    <Button action="secondary" onClick={() => navigate(paidTarget(originPath, row))}>
                      {t("a.paid")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ),
      )}

      {/* «أضف موعداً» — الفعل الأساسي (§3.1: زر أساسي، لا شريط هنا)؛
       * ورقة الإضافة نفسها في بند الإضافة (د3). */}
      {noSchedules ? (
        <EmptyState
          title={t("e.no_payment_dates")}
          action={
            <Button action="create" onClick={() => setAddOpen(true)}>
              {t("a.add_schedule")}
            </Button>
          }
        />
      ) : (
        <div className="micro-manage-card__actions">
          <Button action="create" block onClick={() => setAddOpen(true)}>
            {t("a.add_schedule")}
          </Button>
        </div>
      )}
    </div>
  );
}
