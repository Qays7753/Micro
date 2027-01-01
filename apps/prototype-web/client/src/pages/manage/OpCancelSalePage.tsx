/**
 * M5.9 (UX P-73 «إلغاء الطلب» + §5 OP-CANCEL-SALE): ورقة عمق من P-21/P-12.
 * «سيُلغى الطلب.» ثم إن عليه دفعات: «كم المبلغ الذي ستحتفظ به؟»
 * (الافتراضي كامل الدفعات — نص الخادم، صفر مقبول) وإن كان المحتفَظ به
 * أقل: سؤال الرد (الآن بصندوقه أو لاحقًا). الإلغاء نهائي. C-04 تاريخ
 * الإلغاء (تدقيق ما بعد التنفيذ M4): §5 OP-CANCEL-SALE «Effective on the
 * cancellation date (R-26)» والإلغاء ليس في استثناءات R-26 — فالخلاصة
 * السابقة «عقد بلا تاريخ» كانت قراءة معاكسة؛ C-04 بامتلائه (الافتراضي
 * اليوم، بلا مستقبل) هو الصواب.
 * T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  cancelSale,
  fetchManageFigures,
  fetchSaleDetails,
  isNetworkFailure,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
} from "@/application/manage/api";

type RefundChoice = "now" | "later";

export default function OpCancelSalePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [keepText, setKeepText] = useState("");
  /* C-04 تاريخ الإلغاء (تدقيق M4) — الافتراضي اليوم. */
  const [dateText, setDateText] = useState("");
  const [refund, setRefund] = useState<RefundChoice>("now");
  const [box, setBox] = useState<BoxKind>("cash");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `cancel-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([keepText, dateText, refund, box, formResetToken], formResetToken));

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month", { lists: false });
      setFigures(data);
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      setBox(
        (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
      );
      const sale = await fetchSaleDetails(saleId);
      setDetails(sale);
      /* الافتراضي: كامل الدفعات (نص الخادم جاهزًا للحقول — jodInputText). */
      if (sale.sale.prepaymentFils > 0) {
        setKeepText(jodInputText(sale.sale.prepaymentFils));
      }
      setPhase("ready");
      setFormResetToken(token => token + 1);
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFatalError(t("E-OFFLINE"));
        setPhase("error");
        return;
      }
      setPhase("missing");
    }
  }, [saleId]);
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
          <Button action="secondary" block onClick={() => navigate(backTo())}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const prepayments = details?.sale.prepaymentFils ?? 0;
  const keepFils = keepText.length === 0 ? 0 : parseJodInputToFils(keepText);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;
  /* سؤال الرد يظهر إذا المحتفَظ به أقل من الدفعات (مقارنة قرار عرض). */
  const refundVisible = prepayments > 0 && (keepFils ?? 0) < prepayments;

  async function onConfirm(): Promise<void> {
    if (keepFils === null) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    if (keepFils < 0 || keepFils > prepayments) {
      setFormError(t("E-OVERPAY"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await cancelSale({
        requestId: requestId.current,
        saleId,
        keptFils: keepFils,
        ...(refundVisible && refund === "now" ? { refund: { mode: "now", box } } : {}),
        ...(refundVisible && refund === "later" ? { refund: { mode: "later" } } : {}),
        ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
      });
      /* أمر «تم الحفظ» مع «تراجع» (ت2): إلغاء الطلب «تم الحفظ» وحدها. */
      announceSave({ text: "saved", target: backTo() });
      navigate(backTo());
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.cancel_sale")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 1. الجملة. */}
        <p className="micro-manage-card__line" data-testid="manage-cancel-sentence">
          {t("d.cancel_sale")}
        </p>

        {/* 2. كم المبلغ الذي ستحتفظ به؟ (بس إذا عليه دفعات). */}
        {prepayments > 0 ? (
          <AmountField
            label={t("f.keep_amount")}
            value={keepText}
            testId="manage-cancel-keep"
            onTextChange={setKeepText}
          />
        ) : null}

        {/* 4. C-04 تاريخ الإلغاء (تدقيق M4 — الافتراضي اليوم، بلا مستقبل). */}
        <DateLine value={dateText} onChange={setDateText} max={todayInAmman()} testId="manage-cancel-date" />

        {/* 3. سؤال الرد إذا المحتفَظ به أقل من الدفعات. */}
        {refundVisible ? (
          <>
            <div className="micro-manage-choice" role="group" data-testid="manage-cancel-refund">
              <label className="micro-manage-choice__option">
                <input
                  type="radio"
                  name="cancel-refund"
                  checked={refund === "now"}
                  onChange={() => setRefund("now")}
                />
                <span>{t("f.refund_now")}</span>
              </label>
              <label className="micro-manage-choice__option">
                <input
                  type="radio"
                  name="cancel-refund"
                  checked={refund === "later"}
                  onChange={() => setRefund("later")}
                />
                <span>{t("f.refund_later")}</span>
              </label>
            </div>
            {refund === "now" && twoBoxes ? (
              <BoxPicker value={box} onChange={setBox} testId="manage-cancel-box" />
            ) : null}
          </>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block loading={busy} onClick={() => void onConfirm()}>
          {t("a.confirm")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
