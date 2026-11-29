/**
 * M5.8 (UX P-64 «مصروف أو شراء» + §5 OP-EXPENSE): تسجيل أي تكلفة — ورقة
 * عمق كاملة. التركيز التلقائي على المبلغ، والتصنيف إجباري (G-08: الحفظ
 * معطَّل حتى يُختار)، وتكلفة التوصيل ظاهرة دائمًا (قرار صاحب المنتج)،
 * والدفع بقيوده الثلاثة (كامل/آجل/جزئي) والمورد إجباري مع الآجل.
 *
 * وضع المطابقة (P-52 r.less.expense ?recon=1): مدفوع بالكامل من صندوق
 * الفرق والحقول 4 و5 و7 مخفية (G-21). وضع التصحيح (?correct=): الحقول
 * معبّأة والتاريخ الأصلي (OP-CORRECT). T56: انقطاع الشبكة = E-OFFLINE
 * ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ChoiceGroup, DateLine, SourcePicker, resolveSource } from "@/components/manage/opFormParts";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  isNetworkFailure,
  recordExpense,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

/** R-10: التصنيفات التسعة بترتيب R-10 (بلا «توصيل طلب»). */
const CATEGORIES: ReadonlyArray<ManageStringKey> = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
];

type PaymentChoice = "full" | "credit" | "partial";

export default function OpExpensePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();
  const reconMode = params.get("recon") === "1";
  const correctId = params.get("correct");
  const reconBox = params.get("box") === "account" ? "account" : "cash";
  const reconAmountText = (params.get("amount") ?? "").replace(/[^\d.,]/g, "");
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [amountText, setAmountText] = useState(reconMode ? reconAmountText : "");
  const [category, setCategory] = useState<ManageStringKey | null>(null);
  const [deliveryText, setDeliveryText] = useState("");
  const [payment, setPayment] = useState<PaymentChoice>("full");
  const [paidText, setPaidText] = useState("");
  const [personal, setPersonal] = useState(false);
  const [source, setSource] = useState<"cash" | "account" | "personal">("cash");
  const [supplier, setSupplier] = useState("");
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [dateText, setDateText] = useState("");
  const [note, setNote] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `expense-${Math.random()}`);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month");
      setFigures(data);
      if (!reconMode) {
        const activeBoxes = data.boxes.filter(box => box.status === "active");
        setSource(
          (data.lastBoxKind as "cash" | "account" | null) ??
            (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      } else {
        setSource(reconBox);
      }
      if (correctId !== null) {
        const details = await fetchOperationDetails(correctId);
        setCorrectOriginal(details);
        if (details.amountText !== null) setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
        if (details.category !== null) {
          const key = CATEGORIES.find(item => t(item) === details.category);
          if (key !== undefined) setCategory(key);
        }
        if (details.deliveryCostText !== null)
          setDeliveryText(details.deliveryCostText.replace(` ${t("l.currency")}`, ""));
        setDateText(details.effectiveOn);
        if (details.name !== null) setSupplier(details.name);
        if (details.note !== null) setNote(details.note);
      }
      setPhase("ready");
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFatalError(t("E-OFFLINE"));
        setPhase("error");
        return;
      }
      setPhase("missing");
    }
  }, [correctId, reconBox, reconMode]);
  useEffect(() => {
    void load();
  }, [load]);

  if (phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (phase === "error" || phase === "missing") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error" role="alert">
            {phase === "error" ? fatalError : t("e.empty_search")}
          </Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate(fromPath ?? "/")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : "/manage/activity";
  /** وجهة الرجوع في وضع المطابقة: P-52 بالموجود المحفوظ (from) إن وُجد،
   * وإلا شاشة المطابقة (P-52: «بعد الحفظ: رجوع لـP-52 والفرق محسوب من جديد»). */
  const reconBackTo =
    fromPath !== null && fromPath.startsWith("/manage/reconcile") ? fromPath : "/manage/reconcile";

  async function onSave(): Promise<void> {
    if (amountFils === null || amountFils <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    if (category === null) {
      setFormError(t("f.category"));
      return;
    }
    if (payment === "partial" && (paidText.length === 0 || parseJodInputToFils(paidText) === null)) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    if ((payment === "credit" || payment === "partial") && supplier.trim().length === 0) {
      setSupplierError(t("E-NAME-REQUIRED"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const deliveryFils = deliveryText.length === 0 ? 0 : parseJodInputToFils(deliveryText);
      const body = {
        requestId: requestId.current,
        amountFils,
        category,
        ...(deliveryFils !== null && deliveryFils > 0 ? { deliveryCostFils: deliveryFils } : {}),
        payment: reconMode
          ? ({ type: "full" } as const)
          : payment === "partial"
            ? { type: "partial" as const, paidFils: parseJodInputToFils(paidText)! }
            : ({ type: payment } as { type: "full" } | { type: "credit" }),
        ...(payment !== "credit" || reconMode
          ? { source: resolveSource({ twoBoxes, personal, source }) }
          : {}),
        ...((payment === "credit" || payment === "partial") && supplier.trim().length > 0
          ? { supplierName: supplier.trim() }
          : {}),
        ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
        ...(note.trim().length > 0 ? { note: note.trim() } : {}),
      };
      if (correctId !== null) {
        await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            amountFils: body.amountFils,
            category: body.category,
            ...(body.deliveryCostFils === undefined ? {} : { deliveryCostFils: body.deliveryCostFils }),
            payment: body.payment,
            ...(body.supplierName === undefined ? {} : { supplierName: body.supplierName }),
            ...(body.source === undefined ? {} : { source: body.source }),
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
            ...(note.trim().length > 0 ? { note: note.trim() } : {}),
          },
        });
      } else {
        await recordExpense(body);
      }
      navigate(reconMode ? reconBackTo : backTo);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  const saveDisabled = busy || category === null || amountText.length === 0;

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.expense")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 1. المبلغ — التركيز التلقائي. */}
        <AmountField
          label={t("f.amount")}
          value={amountText}
          autoFocus
          testId="manage-expense-amount"
          onTextChange={setAmountText}
        />

        {/* 2. التصنيف (R-10 بلا «توصيل طلب») — بلا افتراضي (G-08). */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label">{t("f.category")}</span>
          <div className="micro-manage-choice" role="radiogroup" data-testid="manage-expense-category">
            {CATEGORIES.map(key => (
              <label key={key} className="micro-manage-choice__option">
                <input
                  type="radio"
                  name="expense-category"
                  checked={category === key}
                  onChange={() => setCategory(key)}
                  data-testid={`manage-expense-category-${key}`}
                />
                <span>{t(key)}</span>
              </label>
            ))}
          </div>
        </div>

        {/* 3. تكلفة التوصيل — ظاهرة دائمًا (قرار صاحب المنتج). */}
        {!reconMode ? (
          <AmountField
            label={t("f.delivery_cost")}
            value={deliveryText}
            testId="manage-expense-delivery"
            onTextChange={setDeliveryText}
          />
        ) : null}

        {/* 4. الدفع + 5. المصدر + 6. المورد — مخفية بالمطابقة (G-21). */}
        {!reconMode ? (
          <>
            <ChoiceGroup<PaymentChoice>
              label={t("f.pay_full")}
              value={payment}
              onChange={setPayment}
              testId="manage-expense-payment"
              options={[
                { value: "full", label: t("f.pay_full") },
                { value: "credit", label: t("f.pay_credit") },
                { value: "partial", label: t("f.pay_partial") },
              ]}
            />
            {payment === "partial" ? (
              <AmountField
                label={t("f.paid_amount")}
                value={paidText}
                testId="manage-expense-paid"
                onTextChange={setPaidText}
              />
            ) : null}
            {payment !== "credit" ? (
              <SourcePicker
                twoBoxes={twoBoxes}
                personal={personal}
                onPersonalChange={setPersonal}
                source={source}
                onSourceChange={setSource}
                testId="manage-expense-source"
              />
            ) : null}
            {payment === "credit" || payment === "partial" ? (
              <div className="micro-manage-field">
                <label className="micro-manage-field__label" htmlFor="manage-expense-supplier">
                  {t("f.supplier")}
                </label>
                <input
                  id="manage-expense-supplier"
                  data-testid="manage-expense-supplier"
                  type="text"
                  value={supplier}
                  onChange={event => {
                    setSupplier(event.target.value);
                    setSupplierError(null);
                  }}
                  className="micro-manage-field__input"
                />
                {supplierError ? (
                  <p className="micro-manage-field__error" role="alert">
                    {supplierError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {/* 7. C-04 التاريخ — مخفي بالمطابقة. */}
        {!reconMode ? (
          <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-expense-date" />
        ) : null}

        {/* 8. «إظهار المزيد» ← الملاحظة. */}
        <div className="micro-manage-field">
          <button type="button" className="micro-manage-link" onClick={() => setShowMore(!showMore)}>
            {t("a.show_more")}
          </button>
          {showMore ? (
            <div className="micro-manage-field">
              <label className="micro-manage-field__label" htmlFor="manage-expense-note">
                {t("f.note")}
              </label>
              <input
                id="manage-expense-note"
                data-testid="manage-expense-note"
                type="text"
                value={note}
                onChange={event => setNote(event.target.value)}
                className="micro-manage-field__input"
              />
            </div>
          ) : null}
        </div>

        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="commit" block disabled={saveDisabled} loading={busy} onClick={() => void onSave()}>
          {t("a.save")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(reconMode ? reconBackTo : backTo)}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
