/**
 * M5.9 (UX P-70 «تم التسليم» + P-71/P-72 + §5 OP-DELIVER): تسجيل التسليم
 * ومعه التحصيل الفوري — ورقة عمق من P-10/P-12/P-20/P-21. التاريخ الفعلي
 * بقاعدة OP-DELIVER (تعبئة خادمية من deliver-context) ولا مستقبل؛ بلا
 * سعر نهائي: إدخاله إجباري (E-PRICE-REQUIRED) و«المبلغ كاملاً» يتبع
 * السعر المرشَّح (رقم الخادم — لا طرح في الواجهة)؛ والسؤال مخفي إذا
 * الدفعات غطت السعر. التحصيل الفوري حركة منفصلة في معاملة التسليم
 * (الرفيق M2.4) وP-71 «لن يُحصَّل» يمر بجسم التسليم، وP-72 تُعرض من
 * نتيجة الرفيق (S-OVERPAY-KEPT). T56: E-OFFLINE ولا يُحفظ شيء.
 *
 * تدقيق ما بعد التنفيذ (R-23 V2): قرار «يتبقى مبلغ؟» (سؤال P-71)
 * خادمي حصرًا — كانت الواجهة تجمع الدفعات + التحصيل المرشَّح؛ الآن يوم
 * التأكيد تُقرأ deliver-context بالمرشَّح نفسه ويُبنى القرار على
 * remainingAfterFils وحده (جملة النافذة نفسها)، وحقل الاسم يظهر بمقارنة
 * التحصيل المكتوب مع «الكامل» الخادمي (مقارنة عرض لا حساب).
 *
 * س1/س3/س4 (أمر المالك 29/12/2026 — customer-debt-name): بقي مبلغ على
 * بيع بلا اسم → الاسم مطلوب عند الحقل (E-NAME-REQUIRED بلا إرسال) وكل
 * ما كُتب باقٍ؛ والطلب واحد: الاسم والسعر (لبيع بلا سعر) يمران مع
 * التسليم نفسه (س3) — لا طلبَي تعديل ثم تسليم يترك الأول إن رُفض
 * الثاني.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, ChoiceGroup, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  deliverSale,
  fetchDeliverContext,
  fetchManageFigures,
  fetchSaleDetails,
  isNetworkFailure,
  manageErrorCode,
  type DeliverContextResponse,
  type ManageCompanionData,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
} from "@/application/manage/api";
import { withSavedOperations } from "@/application/manage/returnFlow";
import { announceSave } from "@/application/manage";

type MoneyChoice = "full" | "part" | "none";
type Step = "form" | "shortfall" | "overpaid";

export default function OpDeliverPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const today = todayInAmman();
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [context, setContext] = useState<DeliverContextResponse | null>(null);
  const [step, setStep] = useState<Step>("form");
  const [dateText, setDateText] = useState("");
  const [priceText, setPriceText] = useState("");
  const [priceError, setPriceError] = useState<string | null>(null);
  /* DOC-064 (WS-262 — sale-money-choice-race): اختيار المستخدم للتحصيل
   * وحده يُحفظ في الحالة (null حتى يختار). القيمة المعروضة تُحسب أثناء
   * الرسم (أسفل): اختياره إن وُجد وإلا الافتراضي — «المبلغ كاملاً» إذا
   * توفر خادمياً (الدفعات < السعر) وإلا «لا» — فجواب السياق المتأخر
   * (تحديث deliver-context عند كتابة السعر) يجدد الأرقام (setContext)
   * فقط ولا يكتب «كاملاً» فوق اختيار المستخدم المتأخر. */
  const [userMoneyChoice, setUserMoneyChoice] = useState<MoneyChoice | null>(null);
  const [partText, setPartText] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [forceNameField, setForceNameField] = useState(false);
  const [box, setBox] = useState<BoxKind>("cash");
  const [formError, setFormError] = useState<string | null>(null);
  const [overpayText, setOverpayText] = useState<string | null>(null);
  /* تصحيح المالك (أمر «تم الحفظ»): رسالة «تم التسليم» المؤجَّلة لشاشة
   * «زيادة محصَّلة» — تُعلَن عند زر الإغلاق فيها كالمسار العادي. */
  const [overpayNotice, setOverpayNotice] = useState<{
    text: "delivered";
    undo: { type: "operations"; operationIds: string[] };
    target: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `deliver-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* DOC-064: القيمة المعروضة تُشتق أثناء الرسم — الافتراضي «كاملاً» إذا
   * توفر الكامل الخادمي وإلا «لا»؛ اختيار المستخدم إن وُجد يعلو عليه
   * دائماً. (كانت تحميل+جواب متأخر يكتبانها في الحالة.) */
  const moneyChoice: MoneyChoice =
    userMoneyChoice ?? ((context?.collectFullFils ?? null) !== null ? "full" : "none");
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(
    useFormDirty(
      [dateText, priceText, moneyChoice, partText, customerName, box, formResetToken],
      formResetToken,
    ),
  );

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
      const ctx = await fetchDeliverContext({ saleId });
      setContext(ctx);
      setDateText(ctx.defaultActualOn);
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

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const storedPrice = details?.sale.finalPriceFils ?? null;
  const typedPrice = priceText.length === 0 ? null : parseJodInputToFils(priceText);
  const effectivePrice = typedPrice ?? storedPrice;
  const needsPrice = storedPrice === null;
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;
  /* السؤال مخفي إذا الدفعات المقدمة ≥ السعر (لا متبقي لتحصيله). */
  const questionVisible = !(effectivePrice !== null && (context?.prepaymentsFils ?? 0) >= effectivePrice);
  const partFils = partText.length === 0 ? null : parseJodInputToFils(partText);
  /* P-71: التحصيل الفوري على خط واحد (خط البقية الجديد) والمبلغ أقل من
   * متبقيه — السؤال قبل التسجيل. المتبقي = السعر − الدفعات (خادمي
   * deliver-context للسعر المرشَّح)؛ المقارنة قرار عرض لا حساب معروض. */
  const fullFils = moneyChoice === "full" ? (context?.collectFullFils ?? null) : partFils;
  /* س4 (أمر المالك 29/12/2026): حقل الاسم يظهر حين يبقى مبلغ على بيع بلا
   * اسم («جزء» لا يغطي الكامل الخادمي، أو «لا جمع» مع وجود كامل) — أو
   * حين يرفض الخادم بـE-NAME-REQUIRED-FOR-DEBT (القرار الخادمي الأخير). */
  const nameFieldVisible =
    forceNameField ||
    (moneyChoice !== "full" &&
      (details?.sale.customerName ?? "").trim().length === 0 &&
      ((moneyChoice === "part" &&
        (partFils === null ||
          ((context?.collectFullFils ?? null) !== null && partFils < context!.collectFullFils!))) ||
        (moneyChoice === "none" && (context?.collectFullFils ?? null) !== null)));

  async function doDeliver(shortfall?: "write_off"): Promise<void> {
    /* س4: بقي مبلغ بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال، وكل ما
     * كُتب باقٍ. («لن يُحصَّل» للباقي لا يترك ديناً فلا اسم مطلوباً.) من
     * خطوة السؤال يعود المستخدم للنموذج والحقل حاضر بمكانه. */
    if (nameFieldVisible && shortfall !== "write_off" && customerName.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      setFormError(null);
      setStep("form");
      setBusy(false);
      return;
    }
    setBusy(true);
    setFormError(null);
    setNameError(null);
    try {
      /* #7 (المرحلة 2-ج): طلب بلا سعر محفوظ — «الكامل» يُقرأ من رد التأكيد
       * الحديث بالسعر المكتوب (قراءة deliver-context بfinalPriceFils عند
       * التأكيد)، لا من حالة الفتح الفارغة بلا سعر. */
      let fullFilsNow = fullFils;
      if (needsPrice && typedPrice !== null && moneyChoice === "full") {
        const ctx = await fetchDeliverContext({ saleId, finalPriceFils: typedPrice });
        setContext(ctx);
        fullFilsNow = ctx.collectFullFils;
      }
      /* س3 (أمر المالك 29/12/2026): طلب واحد — الاسم والسعر (لبيع بلا
       * سعر فقط) يمران مع التسليم نفسه في معاملة الخادم الواحدة، فلا
       * يبقى حفظ الاسم/السعر إذا رُفض التسليم (كما كان طلباً سابقاً
       * منفصلاً). */
      const result = await deliverSale({
        requestId: requestId.current,
        saleId,
        ...(dateText.length > 0 ? { actualDeliveryOn: dateText } : {}),
        ...(customerName.trim().length > 0 ? { customerName: customerName.trim() } : {}),
        ...(needsPrice && typedPrice !== null ? { finalPriceFils: typedPrice } : {}),
        ...(moneyChoice !== "none" && fullFilsNow !== null && fullFilsNow > 0
          ? {
              collection: {
                amountFils: fullFilsNow,
                box,
                ...(shortfall === undefined ? {} : { shortfall }),
              },
            }
          : {}),
      });
      /* P-72: زيادة محصَّلة على متبقي طلب — من نتيجة الرفيق (شكل الخادم
       * المسطّح: الرسائل داخل companion نفسه). */
      const companion = (result.result.data as { companion?: ManageCompanionData } | undefined)?.companion;
      if (companion?.messages?.includes("S-OVERPAY-KEPT") === true) {
        setOverpayText(companion.overpayKeptText ?? "");
        setOverpayNotice({
          text: "delivered",
          undo: {
            type: "operations",
            operationIds: [result.result.operationId, companion.operationId].filter(
              (id): id is string => typeof id === "string",
            ),
          },
          target: backTo(),
        });
        setStep("overpaid");
        setBusy(false);
        return;
      }
      const deliverOperationIds = [result.result.operationId, companion?.operationId].filter(
        (id): id is string => typeof id === "string",
      );
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم التسليم» مع «تراجع» (ت1) عن
       * التسليم ورفيقه؛ والرجوع إلى شاشة المراجعة بلا رسالة هنا (لها
       * رسالتها الخاصة — مصدر الحقيقة isReviewReturnPath). */
      announceSave({
        text: "delivered",
        undo: { type: "operations", operationIds: deliverOperationIds },
        target: backTo(),
      });
      /* أمر «راجع فلوسك» 29/12/2026 (ر4): جواب المراجعة يرجع إليها حاملاً
       * معرَّفي التسليم ورفيقه (إن وُجد) فتعرض رسالة «تراجع» (ر3). */
      navigate(withSavedOperations(backTo(), deliverOperationIds, "deliver"));
    } catch (error) {
      /* س4: رفض الخادم E-NAME-REQUIRED-FOR-DEBT (قراره بعد كل الكتابات)
       * — يظهر الحقل والرسالة عنده ويبقى كل ما كُتب؛ التأكيد الثاني
       * يرسل الاسم مع العملية. */
      if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") {
        setForceNameField(true);
        setNameError(t("E-NAME-REQUIRED-FOR-DEBT"));
        setBusy(false);
        return;
      }
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  async function onConfirm(): Promise<void> {
    if (needsPrice) {
      if (typedPrice === null || typedPrice <= 0) {
        setPriceError(t("E-PRICE-REQUIRED"));
        return;
      }
    }
    if (moneyChoice === "part" && (partText.length === 0 || partFils === null)) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    /* P-71 (تدقيق V2): «جزء» أقل من المتبقي — قرار الخادم الحرفي بقراءة
     * حديثة بالمرشَّح نفسه؛ جملة النافذة = المتبقي بعد المرشَّح (الرقم
     * نفسه لا طرح في الواجهة؛ «الكامل» يغطي بحكم تعريفه فلا سؤال له). */
    if (moneyChoice === "part" && partFils !== null && partFils > 0) {
      setBusy(true);
      try {
        const ctx = await fetchDeliverContext({
          saleId,
          ...(typedPrice === null ? {} : { finalPriceFils: typedPrice }),
          collectFils: partFils,
        });
        setContext(ctx);
        setBusy(false);
        if (ctx.remainingAfterFils !== null) {
          setStep("shortfall");
          return;
        }
      } catch (error) {
        setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
        setBusy(false);
        return;
      }
    }
    await doDeliver();
  }

  /* P-72 — الزيادة المحصَّلة. */
  if (step === "overpaid") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-deliver-overpaid">
            {t("S-OVERPAY-KEPT").replace("{amount}", overpayText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          <Button
            action="commit"
            block
            onClick={() => {
              /* تصحيح المالك: الرسالة تُعلَن من زر الإغلاق هنا كالمسار العادي. */
              if (overpayNotice !== null) announceSave(overpayNotice);
              navigate(backTo());
            }}
          >
            {t("a.ok")}
          </Button>
        </div>
      </div>
    );
  }

  /* P-71 — تحصيل أقل من المتبقي (خط واحد: خط بقية هذا الطلب). */
  if (step === "shortfall") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("f.prepayment_part")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-deliver-shortfall">
            {t("d.short_remaining").replace("{amount}", context?.remainingAfterText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          {formError ? (
            <Notice tone="error" role="alert">
              {formError}
            </Notice>
          ) : null}
          <Button action="commit" block loading={busy} onClick={() => void doDeliver()}>
            {t("f.short_remain")}
          </Button>
          <Button action="secondary" block loading={busy} onClick={() => void doDeliver("write_off")}>
            {t("f.short_writeoff")}
          </Button>
          <Button action="quiet" block onClick={() => setStep("form")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.deliver")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. تاريخ التسليم الفعلي — تعبئة خادمية ولا مستقبل (تدقيق L2:
         * التسمية f.actual_date فوق C-04 كما في P-70 بند 2). */}
        <p className="micro-manage-field__label">{t("f.actual_date")}</p>
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-deliver-date" />

        {/* 3. بلا سعر نهائي: إدخاله إجباري (E-PRICE-REQUIRED تسميةً). */}
        {needsPrice ? (
          <div className="micro-manage-field">
            <AmountField
              label={t("E-PRICE-REQUIRED")}
              value={priceText}
              error={priceError ?? undefined}
              testId="manage-deliver-price"
              onTextChange={text => {
                setPriceText(text);
                setPriceError(null);
                /* «الكامل» يتبع السعر المرشَّح — رقم خادمي متجدد: يُحدَّث
                 * السياق (والافتراضي المشتق منه أثناء الرسم) — أما اختيار
                 * المستخدم الصريح فلا يُمس (DOC-064). */
                const candidateFils = parseJodInputToFils(text);
                void fetchDeliverContext({
                  saleId,
                  ...(candidateFils === null ? {} : { finalPriceFils: candidateFils }),
                })
                  .then(ctx => {
                    setContext(ctx);
                  })
                  .catch(() => undefined);
              }}
            />
          </div>
        ) : null}

        {/* 4. سؤال التحصيل الفوري — مخفي إذا الدفعات ≥ السعر. */}
        {questionVisible ? (
          <>
            {/* #54 (المرحلة 2-ج): «بقي {amount}» فوق السؤال برقم الخادم —
             * ما تبقّى للتحصيل الفوري الكامل (السعر − الدفعات المقدمة). */}
            {context?.collectFullText != null ? (
              <p className="micro-manage-card__line" data-testid="manage-deliver-remaining">
                {t("d.short_remaining").replace("{amount}", context.collectFullText)}
              </p>
            ) : null}
            <ChoiceGroup<MoneyChoice>
              label={t("t.collected_now")}
              value={moneyChoice}
              onChange={choice => {
                if (choice === "full" && (context?.collectFullFils ?? null) === null) return;
                setUserMoneyChoice(choice);
              }}
              testId="manage-deliver-money"
              options={[
                ...((context?.collectFullFils ?? null) !== null
                  ? [
                      {
                        value: "full" as const,
                        label: t("f.prepayment_full"),
                        testId: "manage-deliver-money-full",
                      },
                    ]
                  : []),
                {
                  value: "part" as const,
                  label: t("f.prepayment_part"),
                  testId: "manage-deliver-money-part",
                },
                { value: "none" as const, label: t("f.no"), testId: "manage-deliver-money-none" },
              ]}
            />
            {moneyChoice === "part" ? (
              /* G1 (أمر المالك — الدفعة الأخيرة): حقل مبلغ «جزء» ينفتح جاهزًا
               * للكتابة لحاله عند اختيار «جزء» — نمط باقي النماذج
               * (OpOwnerPage/OpReturnPage autoFocus). */
              <AmountField
                label={t("f.amount")}
                value={partText}
                autoFocus
                testId="manage-deliver-part"
                onTextChange={setPartText}
              />
            ) : null}
            {/* 5. C-02 الصندوق (مع مبلغ). */}
            {moneyChoice !== "none" && twoBoxes ? (
              <BoxPicker value={box} onChange={setBox} testId="manage-deliver-box" />
            ) : null}
            {/* 6. اسم العميل — بس إذا الطلب بدون اسم وبقي مبلغ: حقل إدخال
             * (P-70 بند 6) يُحفظ مع التسليم في المعاملة نفسها (س1/س3) —
             * وبلا اسم: «أدخل الاسم» عند الحقل بلا إرسال (س4). */}
            {nameFieldVisible ? (
              <div className="micro-manage-field">
                <label className="micro-manage-field__label" htmlFor="manage-deliver-customer">
                  {t("f.customer")}
                </label>
                <input
                  id="manage-deliver-customer"
                  data-testid="manage-deliver-customer"
                  type="text"
                  value={customerName}
                  onChange={event => {
                    setCustomerName(event.target.value);
                    if (nameError !== null) setNameError(null);
                  }}
                  className="micro-manage-field__input"
                />
                {nameError !== null ? (
                  <p
                    className="micro-manage-field__error"
                    role="alert"
                    data-testid="manage-deliver-name-error"
                  >
                    {nameError}
                  </p>
                ) : null}
              </div>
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
          {t("op.deliver")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
