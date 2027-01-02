/**
 * M5.9 (UX P-76 «تصحيح السعر» + §5 OP-PRICE-CORRECTION): ورقة عمق من
 * P-21/P-42 — السعر النهائي معبّأ بالحالي (نص الحقل من jodInputText)
 * وتلميح الخصم الحرفي. الحفظ بتحديث السعر بعد التسليم — بتاريخ التسليم
 * الأصلي (الخادم). T56: E-OFFLINE ولا يُحفظ شيء.
 *
 * س4 (أمر المالك 29/12/2026 — customer-debt-name): رفض الخادم
 * E-NAME-REQUIRED-FOR-DEBT (تصحيح إلى أعلى فبقي مبلغ على بيع مسلَّم بلا
 * اسم) → يظهر حقل الاسم في الشاشة نفسها والرسالة عند الحقل وكل المدخلات
 * باقية؛ والتأكيد الثاني يرسل العملية مع الاسم.
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه، و«هذا الإجراء نهائي» قبل
 * الزر (الخادم لا يعكس تصحيح السعر)، وحقيقة الشبكة من useManageSave.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  correctPrice,
  fetchSaleDetails,
  isNetworkFailure,
  manageErrorCode,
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
  const [priceError, setPriceError] = useState<string | null>(null);
  /* س4 (أمر المالك 29/12/2026): حقل الاسم يظهر عند رفض الخادم
   * E-NAME-REQUIRED-FOR-DEBT — والتأكيد الثاني يرسل العملية مع الاسم. */
  const [customerName, setCustomerName] = useState("");
  const [nameFieldShown, setNameFieldShown] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `pcorr-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty([priceText, customerName, formResetToken], formResetToken);
  useBeforeUnloadGuard(dirty);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — الإرسال
   * والأثر بالبنّاء نفسه؛ null ما دام السعر ناقصاً. */
  const input = useCallback((): Record<string, unknown> | null => {
    const fils = priceText.length === 0 ? null : parseJodInputToFils(priceText);
    if (fils === null || fils <= 0) return null;
    return {
      requestId: requestId.current,
      saleId,
      newPriceFils: fils,
      ...(customerName.trim().length > 0 ? { customerName: customerName.trim() } : {}),
    };
  }, [priceText, saleId, customerName, requestId]);
  const send = useCallback(async (body: Record<string, unknown>) => correctPrice(body as never), []);
  const form = useManageForm({
    kind: "price-correction",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/price-correction",
      values: [priceText, customerName],
      restore: values => {
        setPriceText(values[0] as typeof priceText);
        setCustomerName(values[1] as typeof customerName);
      },
    },
    input,
    send,
    onSaved: () => {
      /* #42 (المرحلة 2-ج): بعد الحفظ ← صفحة الطلب دائماً (P-76) حتى مع
       * from؛ وت2: «تم الحفظ» وحدها بلا تراجع (ف11: الخطوة التالية صفحة الطلب). */
      announceSave({ text: "saved", target: `/manage/sale/${saleId}` });
      navigate(`/manage/sale/${saleId}`);
    },
  });
  /* س4: رفض الخادم E-NAME-REQUIRED-FOR-DEBT → الحقل في الشاشة نفسها
   * والرسالة عنده وكل المدخلات باقية (لا شيء حُفظ). */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    if (manageErrorCode(form.saveState.error) === "E-NAME-REQUIRED-FOR-DEBT") setNameFieldShown(true);
  }, [form.saveState.status, form.saveState.error]);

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

  function onSave(): void {
    if (priceFils === null || priceFils <= 0) {
      setPriceError(t("E-AMOUNT"));
      return;
    }
    /* س4: الحقل ظهر والاسم فارغ → «أدخل الاسم» عند الحقل بلا إرسال. */
    if (nameFieldShown && customerName.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      return;
    }
    setPriceError(null);
    setNameError(null);
    void form.submit();
  }

  /* أمر أساس القالب (البند 6 و8): النموذج على القالب المشترك — سؤال واحد
   * (ف11) و«هذا الإجراء نهائي» قبل الزر: الخادم لا يعكس تصحيح السعر. */
  const serverNameError = form.fieldError("name");
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.price_correction")}
      question={t("q.price_correction")}
      mainLabel={t("a.save")}
      onMain={onSave}
      final
      dirty={dirty}
      onBack={() => navigate(backTo())}
      testId="manage-pcorr-form"
    >
      {/* 1. السعر النهائي (معبّى بالحالي). */}
      <AmountField
        label={t("f.final_price")}
        value={priceText}
        autoFocus
        error={priceError ?? form.fieldError("amount")}
        testId="manage-pcorr-price"
        onTextChange={text => {
          setPriceText(text);
          setPriceError(null);
        }}
      />

      {/* 2. تلميح الخصم. */}
      <p
        className="micro-manage-card__line micro-manage-card__line--secondary"
        data-testid="manage-pcorr-hint"
      >
        {t("d.price_hint")}
      </p>

      {/* س4 (29/12/2026): حقل الاسم — يظهر عند رفض الخادم
       * E-NAME-REQUIRED-FOR-DEBT، والتأكيد الثاني يرسله مع العملية. */}
      {nameFieldShown || serverNameError !== undefined ? (
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-pcorr-customer">
            {t("f.customer")}
          </label>
          <input
            id="manage-pcorr-customer"
            data-testid="manage-pcorr-customer"
            type="text"
            value={customerName}
            onChange={event => {
              setCustomerName(event.target.value);
              if (nameError !== null) setNameError(null);
            }}
            className="micro-manage-field__input"
          />
          {nameError !== null || serverNameError !== undefined ? (
            <p className="micro-manage-field__error" role="alert" data-testid="manage-pcorr-name-error">
              {nameError ?? serverNameError}
            </p>
          ) : null}
        </div>
      ) : null}
    </ManageFormFrame>
  );
}
