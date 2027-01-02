/**
 * أمر «مواعيد الدفع» وربح الشهر 30/12/2026 (د2+د3): شاشة «مواعيد الدفع»
 * (/manage/payment-dates) — قائمة بما سيدفعه صاحب المشروع ومتى، تذكيراً
 * لا قيداً (الموعد ليس مصروفاً حتى «دفعت» — PS-3).
 *
 * كل الأرقام نصوص الخادم من القراءة الواحدة القائمة (readPaymentDates —
 * R-23: لا حساب في الواجهة)، والمجموعات من bucket لا حالة مخزنة. ما فات
 * موعده تذكير لا خطأ: بلا لون الخطأ (§3.1). المبالغ تحترم «إخفاء
 * المبالغ»، والرأس: «رصيدك» و«عليك حتى {آخر الشهر}» ثم «يبقى بعدها»
 * (سالب = «ينقصك»؛ صندوق غير معروف: «عليك حتى» وحده — L10).
 *
 * د3: ورقة «أضف موعداً» (الاسم والمبلغ وتاريخ الدفع و«يتكرر كل شهر»
 * والتصنيف وافتراضه «أخرى») وورقة تفاصيل الصف («عدّل»، و«لن أدفعه هذه
 * المرة»، و«أوقف الموعد» بسؤال تأكيد) — وضغط صف الدين يفتح صفحته في
 * «لمين عليك».
 *
 * المداخل (د5): زرّا البطاقة في «مشروعي الآن» وصف «يحتاجك». لا رسالة
 * نجاح ولا «تراجع» هنا — ملك أمر آخر (نص الأمر 8).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { useManageForm } from "@/components/manage/useManageForm";
import { useManageSave } from "@/components/manage/useManageSave";
import { NameField } from "@/components/manage/NameField";
import { t, type ManageStringKey } from "@/application/manage/strings";
import {
  fill,
  formatDateR21,
  jodInputText,
  manageErrorText,
  parseJodInputToFils,
} from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import {
  createPaymentSchedule,
  fetchPaymentDates,
  isNetworkFailure,
  skipPaymentOccurrence,
  stopPaymentSchedule,
  updatePaymentSchedule,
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

/** التصنيفات (R-10 كما في نموذج المصروف — بلا «توصيل طلب»)؛ افتراضي
 * ورقة الإضافة «أخرى» (§3.2). */
const CATEGORIES: ReadonlyArray<ManageStringKey> = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  "wages",
  "subscriptions",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
];

const GROUPS: ReadonlyArray<{ bucket: PaymentDatesRow["bucket"]; key: ManageStringKey }> = [
  { bucket: "overdue", key: "g.overdue_dates" },
  { bucket: "this_week", key: "g.this_week" },
  { bucket: "later_this_month", key: "g.later_this_month" },
  { bucket: "next_month", key: "g.next_month" },
];

type PageState =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; data: PaymentDatesResponse };

/** الورقة المفتوحة: الإضافة، أو تفاصيل صف موعد، أو تعديله. */
type SheetState =
  | { kind: "closed" }
  | { kind: "add" }
  | { kind: "details"; row: PaymentDatesRow }
  | {
      kind: "edit";
      row: PaymentDatesRow;
      /** تاريخ أقرب دفعة لم يفت موعدها (§3.1) — مرسى اشتقاق القادمات. */
      editDueOn: string;
    };

/** مفتاح سطر فريد: موعد بتاريخه، ودين بخطه. */
function rowKey(row: PaymentDatesRow): string {
  return row.source === "schedule" ? `s:${row.scheduleId}:${row.dueOn}` : `d:${row.lineId}`;
}

/** «دفعت» (د4/د5): هدف مشترك لشاشة المواعيد و«مشروعي الآن» — الموعد يفتح
 * نموذج المصروف بمعاملات دفعة مفردة كما في شاشة المراجعة، والدين يفتح
 * نموذج السداد بمعاملات دين فات موعده — لا يُسجَّل شيء قبل «حفظ» النموذج
 * (L2)، وfrom الصفحة فالرجوع إليها. */
export function paidTarget(pageFrom: string, row: PaymentDatesRow): string {
  const from = encodeURIComponent(pageFrom);
  if (row.source === "schedule") {
    return `/manage/op/expense?review=1&schedule=${encodeURIComponent(row.scheduleId ?? "")}&dueOn=${row.dueOn}&amountFils=${row.amountFils}&category=${encodeURIComponent(row.category ?? "")}&from=${from}`;
  }
  return `/manage/op/collect?review=1&pay=1&line=${encodeURIComponent(row.lineId ?? "")}&amountFils=${row.amountFils}&from=${from}`;
}

/** §3.2 ورقة «أضف موعداً» — وبوضع التعديل نفسها معبّأة. حقل ناقص:
 * الخطأ عنده وما كُتب يبقى (C-08). ضغطتان لا تنشئان موعدين: المعرّف
 * يولَّد مرة لكل فتح ويُعاد استعماله عند إعادة المحاولة (المفتاح هو
 * المعرّف نفسه — نمط المنتجات). */
function ScheduleSheet({
  mode,
  initial,
  onDone,
}: {
  mode: "add" | "edit";
  initial: {
    name: string;
    amountText: string;
    dueOn: string;
    repeat: boolean;
    category: string;
    scheduleId: string;
  };
  onDone: () => void;
}) {
  const [nameText, setNameText] = useState(initial.name);
  const [amountText, setAmountText] = useState(initial.amountText);
  const [dateText, setDateText] = useState(initial.dueOn);
  const [repeat, setRepeat] = useState(initial.repeat);
  const [category, setCategory] = useState<ManageStringKey | null>(
    CATEGORIES.includes(initial.category as ManageStringKey)
      ? (initial.category as ManageStringKey)
      : "other",
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  /* المعرّف واحد لكل فتح للورقة — إعادة المحاولة بعد الفشل تعيد النداء
   * بالمعرّف نفسه فلا يُنشأ موعدان (الخادم: المفتاح هو المعرّف). */
  const scheduleIdRef = useRef<string>(globalThis.crypto?.randomUUID() ?? `schedule-${Math.random()}`);
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — الإرسال
   * والأثر بالبنّاء نفسه (الأثر من الخادم: الموعد بلا قيد مالي). */
  const body = useCallback((): Record<string, unknown> | null => {
    const parsedFils = parseJodInputToFils(amountText);
    if (nameText.trim().length === 0 || parsedFils === null || parsedFils <= 0 || dateText.length === 0) {
      return null;
    }
    if (mode === "add") {
      return {
        scheduleId: scheduleIdRef.current,
        name: nameText.trim(),
        amountFils: parsedFils,
        firstDueOn: dateText,
        repeat: repeat ? "monthly" : "none",
        category: category ?? "other",
      };
    }
    const dueOnChanged = dateText !== initial.dueOn;
    const repeatChanged = repeat !== initial.repeat;
    return {
      scheduleId: initial.scheduleId,
      name: nameText.trim(),
      amountFils: parsedFils,
      ...(dueOnChanged || repeatChanged ? { firstDueOn: dateText } : {}),
      ...(repeatChanged ? { repeat: repeat ? "monthly" : "none" } : {}),
      category: category ?? "other",
    };
  }, [
    amountText,
    nameText,
    dateText,
    repeat,
    category,
    mode,
    initial.dueOn,
    initial.repeat,
    initial.scheduleId,
    scheduleIdRef,
  ]);
  const form = useManageForm({
    kind: mode === "add" ? "payment-schedule-create" : "payment-schedule-update",
    input: body,
    send: async (next: Record<string, unknown>) =>
      mode === "add" ? createPaymentSchedule(next as never) : updatePaymentSchedule(next as never),
    onSaved: () => onDone(),
  });
  const dirty = useFormDirty([nameText, amountText, dateText, repeat, category]);

  function onSave() {
    /* الفحص عند الحفظ برسالة عند الحقل الناقص (ن2) — والقيم كما كُتبت. */
    let blocked = false;
    if (nameText.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      blocked = true;
    } else setNameError(null);
    const parsedFils = parseJodInputToFils(amountText);
    if (parsedFils === null || parsedFils <= 0) {
      setAmountError(t("E-AMOUNT"));
      blocked = true;
    } else setAmountError(null);
    if (dateText.length === 0) {
      setDateError(t("E-DATE-REQUIRED"));
      blocked = true;
    } else setDateError(null);
    if (blocked || parsedFils === null) return;
    void form.submit();
  }

  /* أمر أساس القالب (البند 6): الورقة على القالب المشترك — سؤال واحد
   * (ف26) وسطر الأثر من الخادم وحقيقة الشبكة. */
  return (
    <ManageFormFrame
      {...form.frame}
      title={mode === "add" ? t("a.add_schedule") : t("a.edit_schedule")}
      question={t("q.schedule")}
      mainLabel={t("a.save")}
      onMain={onSave}
      dirty={dirty}
      onBack={onDone}
      testId="payment-dates-sheet"
    >
      {/* 1. الاسم. */}
      <NameField
        label={t("f.name")}
        value={nameText}
        autoFocus={mode === "add"}
        testId="payment-dates-sheet-name"
        error={nameError ?? form.fieldError("name")}
        onTextChange={text => {
          setNameText(text);
          if (nameError !== null) setNameError(null);
        }}
      />
      {/* 2. المبلغ — AmountField (الأرقام الإنجليزية R-20 واللاحقة «د»). */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        testId="payment-dates-sheet-amount"
        error={amountError ?? form.fieldError("amount")}
        onTextChange={text => {
          setAmountText(text);
          if (amountError !== null) setAmountError(null);
        }}
      />
      {/* 3. تاريخ الدفع — المستقبل مسموح (§3.2). */}
      <div className="micro-manage-field">
        <span className="micro-manage-field__label">{t("f.due_date")}</span>
        <input
          type="date"
          value={dateText}
          onChange={event => {
            setDateText(event.target.value);
            if (dateError !== null) setDateError(null);
          }}
          className="micro-manage-field__input"
          data-testid="payment-dates-sheet-date"
        />
        {dateError !== null || form.fieldError("date") !== undefined ? (
          <p className="micro-manage-field__error" role="alert" data-testid="payment-dates-sheet-date-error">
            {dateError ?? form.fieldError("date")}
          </p>
        ) : null}
      </div>
      {/* 4. «يتكرر كل شهر» — مغلق افتراضاً (§3.2). */}
      <label className="micro-manage-check" data-testid="payment-dates-sheet-repeat">
        <input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} />
        <span>{t("f.repeats_monthly")}</span>
      </label>
      {/* 5. التصنيف — افتراضه «أخرى». */}
      <div className="micro-manage-field">
        <span className="micro-manage-field__label">{t("f.category")}</span>
        {form.fieldError("category") !== undefined ? (
          <p className="micro-manage-field__error" role="alert">
            {form.fieldError("category")}
          </p>
        ) : null}
        <div className="micro-manage-choice" role="radiogroup" data-testid="payment-dates-sheet-category">
          {CATEGORIES.map(key => (
            <label key={key} className="micro-manage-choice__option">
              <input
                type="radio"
                name="schedule-category"
                checked={category === key}
                onChange={() => setCategory(key)}
                data-testid={`payment-dates-sheet-category-${key}`}
              />
              <span>{t(key)}</span>
            </label>
          ))}
        </div>
      </div>
    </ManageFormFrame>
  );
}

/** §3.1 تفاصيل صف موعد: «عدّل»، و«لن أدفعه هذه المرة» (هذه الدفعة
 * وحدها — PS-8)، و«أوقف الموعد» بسؤال تأكيد (PS-10: لا يُحذف ما دُفع
 * ولا ما فات موعده — يبقى مفتوحاً حتى يُدفع أو يُتخطى). */
function ScheduleDetailsSheet({
  row,
  onEdit,
  onSkip,
  onStop,
  onClose,
}: {
  row: PaymentDatesRow;
  onEdit: () => void;
  onSkip: () => Promise<void>;
  onStop: () => Promise<void>;
  onClose: () => void;
}) {
  const [confirmStop, setConfirmStop] = useState(false);
  /* أمر أساس القالب (البند 2): حقيقة الشبكة لأفعال الورقة (تخطٍّ وإيقاف). */
  const saveState = useManageSave<void>();
  const [formError, setFormError] = useState<string | null>(null);
  const busy = saveState.status === "saving" || saveState.status === "checking";

  async function run(action: () => Promise<void>) {
    const outcome = await saveState.run(action);
    if (outcome.status === "refused") setFormError(manageErrorText(outcome.error));
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{row.name.length > 0 ? row.name : t("l.no_name")}</h1>
      <div className="micro-manage-sheet__body">
        <div className="micro-manage-card" data-testid="payment-dates-details">
          <div className="micro-manage-row__meta">
            <span>{formatDateR21(row.dueOn)}</span>
            {row.repeat === "monthly" ? <span>{t("f.every_month")}</span> : null}
            <span>{visibleMoneyText(row.amountText)}</span>
          </div>
        </div>
        <div className="micro-manage-card__actions">
          <Button
            action="secondary"
            block
            disabled={busy}
            onClick={onEdit}
            data-testid="payment-dates-details-edit"
          >
            {t("a.edit_schedule")}
          </Button>
          <Button
            action="secondary"
            block
            disabled={busy}
            onClick={() => void run(onSkip)}
            data-testid="payment-dates-details-skip"
          >
            {t("r.pay_skip")}
          </Button>
          {confirmStop ? (
            <>
              <p className="micro-manage-card__line" data-testid="payment-dates-stop-question">
                {fill("d.stop_schedule_q", { name: row.name.length > 0 ? row.name : t("l.no_name") })}
              </p>
              <Button
                action="commit"
                block
                loading={busy}
                onClick={() => void run(onStop)}
                data-testid="payment-dates-stop-confirm"
              >
                {t("a.confirm")}
              </Button>
              <Button
                action="quiet"
                block
                disabled={busy}
                onClick={() => setConfirmStop(false)}
                data-testid="payment-dates-stop-cancel"
              >
                {t("a.cancel")}
              </Button>
            </>
          ) : (
            <Button
              action="secondary"
              block
              disabled={busy}
              onClick={() => setConfirmStop(true)}
              data-testid="payment-dates-details-stop"
            >
              {t("a.stop_schedule")}
            </Button>
          )}
        </div>
        {formError !== null ? (
          <Notice tone="error" role="alert" data-testid="payment-dates-details-error">
            {formError}
          </Notice>
        ) : null}
        {saveState.status === "not-sent" ? <Notice tone="error">{t("s.not_sent")}</Notice> : null}
        {saveState.status === "unconfirmed" ? <Notice tone="error">{t("s.unconfirmed")}</Notice> : null}
        {saveState.status === "checking" ? (
          <p className="micro-manage-form__status" role="status">
            {t("s.checking")}
          </p>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="quiet" block onClick={onClose}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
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
  /* ورقة «أضف موعداً» وتفاصيل الصف (د3). */
  const [sheet, setSheet] = useState<SheetState>({ kind: "closed" });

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

  /* د3: الورقة المفتوحة تحل مكان القائمة — إغلاقها يعيد إليها. */
  if (sheet.kind === "add" || sheet.kind === "edit") {
    const isAdd = sheet.kind === "add";
    return (
      <ScheduleSheet
        mode={isAdd ? "add" : "edit"}
        initial={
          isAdd
            ? { name: "", amountText: "", dueOn: "", repeat: false, category: "other", scheduleId: "" }
            : {
                name: sheet.row.name,
                amountText: jodInputText(sheet.row.amountFils),
                dueOn: sheet.editDueOn,
                repeat: sheet.row.repeat === "monthly",
                category: sheet.row.category ?? "",
                scheduleId: sheet.row.scheduleId ?? "",
              }
        }
        onDone={() => {
          setSheet({ kind: "closed" });
          void load();
        }}
      />
    );
  }
  if (sheet.kind === "details") {
    const row = sheet.row;
    return (
      <ScheduleDetailsSheet
        row={row}
        onEdit={() =>
          setSheet({
            kind: "edit",
            row,
            /* «عدّل» للشهري يعرض تاريخ أقرب دفعة لم يفت موعدها (§3.1) —
             * أول صف للموعد نفسه لم يفت موعده، وإلا تاريخ الصف المفتوح؛
             * ولمرة واحدة تاريخ دفعتها نفسه. */
            editDueOn:
              row.repeat === "monthly"
                ? (rows
                    .filter(
                      one =>
                        one.source === "schedule" &&
                        one.scheduleId === row.scheduleId &&
                        one.dueOn >= header.today,
                    )
                    .map(one => one.dueOn)
                    .sort()[0] ?? row.dueOn)
                : row.dueOn,
          })
        }
        onSkip={async () => {
          await skipPaymentOccurrence(row.scheduleId ?? "", row.dueOn);
          setSheet({ kind: "closed" });
          await load();
        }}
        onStop={async () => {
          await stopPaymentSchedule(row.scheduleId ?? "", header.today);
          setSheet({ kind: "closed" });
          await load();
        }}
        onClose={() => setSheet({ kind: "closed" })}
      />
    );
  }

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
                    <button
                      type="button"
                      className="micro-manage-row__title"
                      /* د3: موعد يفتح تفاصيله؛ ودين يفتح صفحته في
                       * «لمين عليك» (§3.1). */
                      onClick={() =>
                        row.source === "schedule"
                          ? setSheet({ kind: "details", row })
                          : navigate(`/manage/balances/${row.lineId}`)
                      }
                    >
                      {row.name.length > 0 ? row.name : t("l.no_name")}
                    </button>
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
                    {/* ص4 (تصحيحات 30/12/2026): after save the user returns to this
                     * screen — so `from` is this screen itself, never the screen's own
                     * origin (that sent the user back to the home page). */}
                    <Button
                      action="secondary"
                      onClick={() => navigate(paidTarget("/manage/payment-dates", row))}
                    >
                      {t("a.paid")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ),
      )}

      {/* «أضف موعداً» — الفعل الأساسي (§3.1: زر أساسي، لا شريط هنا). */}
      {noSchedules ? (
        <EmptyState
          title={t("e.no_payment_dates")}
          action={
            <Button action="create" onClick={() => setSheet({ kind: "add" })}>
              {t("a.add_schedule")}
            </Button>
          }
        />
      ) : (
        <div className="micro-manage-card__actions">
          <Button action="create" block onClick={() => setSheet({ kind: "add" })}>
            {t("a.add_schedule")}
          </Button>
        </div>
      )}
    </div>
  );
}
