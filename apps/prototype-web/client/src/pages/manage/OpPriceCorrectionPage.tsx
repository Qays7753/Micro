/**
 * M5.9 (UX P-76 «تصحيح السعر» + §5 OP-PRICE-CORRECTION): ورقة عمق من
 * P-21/P-42 — السعر النهائي معبّأ بالحالي (نص الحقل من jodInputText)
 * وتلميح الخصم الحرفي. الحفظ بتحديث السعر بعد التسليم — بتاريخ التسليم
 * الأصلي (الخادم). T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  correctPrice,
  fetchSaleDetails,
  isNetworkFailure,
  type SaleDetailsResponse,
} from "@/application/manage/api";

export default function OpPriceCorrectionPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [priceText, setPriceText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `pcorr-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([priceText, formResetToken], formResetToken));

  const load = useCallback(async () => {
    try {
      const sale = await fetchSaleDetails(saleId);
      setDetails(sale);
      setPriceText(sale.sale.finalPriceFils === null ? "" : jodInputText(sale.sale.finalPriceFils));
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

  const priceFils = priceText.length === 0 ? null : parseJodInputToFils(priceText);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  async function onSave(): Promise<void> {
    if (priceFils === null || priceFils <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await correctPrice({ requestId: requestId.current, saleId, newPriceFils: priceFils });
      /* #42 (المرحلة 2-ج): بعد الحفظ ← صفحة الطلب دائماً (P-76) حتى مع
       * from؛ وزر «رجوع» وحده يعود إلى المصدر. */
      navigate(`/manage/sale/${saleId}`);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.price_correction")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 1. السعر النهائي (معبّى بالحالي). */}
        <AmountField
          label={t("f.final_price")}
          value={priceText}
          autoFocus
          testId="manage-pcorr-price"
          onTextChange={setPriceText}
        />

        {/* 2. تلميح الخصم. */}
        <p
          className="micro-manage-card__line micro-manage-card__line--secondary"
          data-testid="manage-pcorr-hint"
        >
          {t("d.price_hint")}
        </p>
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block loading={busy} onClick={() => void onSave()}>
          {t("a.save")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
