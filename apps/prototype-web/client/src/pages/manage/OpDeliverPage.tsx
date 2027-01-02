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
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم التسليم نفسه، وحقيقة الشبكة من
 * useManageSave، وسؤال واحد أعلى الصفحة، وبعد الحفظ «تم التسليم» ومعها
 * الباقي أو الربح (ف9).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { effectLineStateOf, useManageForm } from "@/components/manage/useManageForm";
import { useManageEffect } from "@/components/manage/useManageEffect";
import { EffectLine } from "@/components/manage/EffectLine";
import { restoreWith } from "@/components/manage/useManageFormDraft";
import { BoxPicker, ChoiceGroup, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { t } from "@/application/manage/strings";
import {
  fill,
  jodInputText,
  jodSignedAmountText,
  parseJodInputToFils,
  saleRemainingDetail,
} from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
import {
  deliverSale,
  fetchDeliverContext,
  fetchManageFiguresWithoutLists,
  fetchSaleDetails,
  isNetworkFailure,
  manageErrorCode,
  type DeliverContextResponse,
  type ManageCompanionData,
  type ManageEffect,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
} from "@/application/manage/api";
import { manageErrorText } from "@/application/manage/presentation";
import { withSavedOperations } from "@/application/manage/returnFlow";
import { announceSave } from "@/application/manage";

type MoneyChoice = "full" | "part" | "none";
type Step = "form" | "shortfall" | "overpaid";

/** نية الضغطة: التسليم، وقرار الباقي من شاشة النقص إن أُخِذ. */
interface DeliverIntent {
  shortfall?: "write_off";
}

/** نتيجة التسليم كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type DeliverSaveResult =
  | { kind: "delivered"; operationIds: string[] }
  | { kind: "overpaid"; overpayKeptText: string; operationIds: string[] };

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
  const [partError, setPartError] = useState<string | null>(null);
  /* خطأ قراءة سياق التسليم قبل الإرسال (شاشة النقص) — نص يقول ما العمل. */
  const [formErrorText, setFormErrorText] = useState<string | null>(null);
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
  const [overpayText, setOverpayText] = useState<string | null>(null);
  /* تصحيح المالك (أمر «تم الحفظ»): رسالة «تم التسليم» المؤجَّلة لشاشة
   * «زيادة محصَّلة» — تُعلَن عند زر الإغلاق فيها كالمسار العادي. */
  const [overpayNotice, setOverpayNotice] = useState<{
    text: "delivered";
    undo: { type: "operations"; operationIds: string[] };
    target: string;
  } | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `deliver-${Math.random()}`);
  const intent = useRef<DeliverIntent>({});
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* DOC-064: القيمة المعروضة تُشتق أثناء الرسم — الافتراضي «كاملاً» إذا
   * توفر الكامل الخادمي وإلا «لا»؛ اختيار المستخدم إن وُجد يعلو عليه
   * دائماً. (كانت تحميل+جواب متأخر يكتبانها في الحالة.) */
  const moneyChoice: MoneyChoice =
    userMoneyChoice ?? ((context?.collectFullFils ?? null) !== null ? "full" : "none");
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty(
    [dateText, priceText, moneyChoice, partText, customerName, box, formResetToken],
    formResetToken,
  );
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
      setFigures(data);
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      setBox(
        (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
      );
      const sale = await fetchSaleDetails(saleId);
      setDetails(sale);
      const ctx = await fetchDeliverContext({ saleId });
      setContext(ctx);
      setContextPriceFils(null);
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

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;
  /* اشتقاقات ما بعد الإرجاعات الشرطية نفسها، هنا قبلها لأن جسم الحفظ (خطاف)
   * يُبنى قبل أي إرجاع. */
  const earlyStoredPrice = details?.sale.finalPriceFils ?? null;
  const earlyTypedPrice = priceText.length === 0 ? null : parseJodInputToFils(priceText);
  const earlyNeedsPrice = earlyStoredPrice === null;
  const earlyPartFils = partText.length === 0 ? null : parseJodInputToFils(partText);
  const earlyFullFils = moneyChoice === "full" ? (context?.collectFullFils ?? null) : earlyPartFils;
  /* مراجعة الـDiff: السياق (وفيه «الكامل») يُجلب بكتابة السعر؛ لا يُوعد
   * بأثر قبل أن يصل جواب آخر سعر كُتب — فلا يُعرض مبلغٌ لسعر سابق. */
  const contextSeq = useRef(0);
  const [contextPriceFils, setContextPriceFils] = useState<number | null>(null);
  const contextStale =
    earlyNeedsPrice &&
    earlyTypedPrice !== null &&
    moneyChoice === "full" &&
    contextPriceFils !== earlyTypedPrice;
  /* أمر أساس القالب (البند 6): جسم التسليم كما يُرسل حرفياً — الإرسال
   * والأثر بالبنّاء نفسه. null ما دام السعر الإلزامي ناقصاً أو «جزء» بلا
   * مبلغ صالح. */
  const input = useCallback((): Record<string, unknown> | null => {
    if (earlyNeedsPrice && earlyTypedPrice === null) return null;
    if (moneyChoice === "part" && (partText.length === 0 || parseJodInputToFils(partText) === null)) {
      return null;
    }
    return {
      requestId: requestId.current,
      saleId,
      ...(dateText.length > 0 ? { actualDeliveryOn: dateText } : {}),
      ...(customerName.trim().length > 0 ? { customerName: customerName.trim() } : {}),
      ...(earlyNeedsPrice && earlyTypedPrice !== null ? { finalPriceFils: earlyTypedPrice } : {}),
      ...(moneyChoice !== "none" && earlyFullFils !== null && earlyFullFils > 0
        ? {
            collection: {
              amountFils: earlyFullFils,
              box,
              ...(intent.current.shortfall === undefined ? {} : { shortfall: intent.current.shortfall }),
            },
          }
        : {}),
    };
  }, [
    earlyNeedsPrice,
    earlyTypedPrice,
    moneyChoice,
    partText,
    saleId,
    dateText,
    customerName,
    earlyFullFils,
    box,
    requestId,
  ]);
  /* الإرسال: طلب واحد (س3) — الاسم والسعر مع التسليم في معاملة الخادم. */
  const send = useCallback(
    async (_body: Record<string, unknown>): Promise<DeliverSaveResult> => {
      /* #7 (المرحلة 2-ج): طلب بلا سعر محفوظ — «الكامل» يُقرأ من رد التأكيد
       * الحديث بالسعر المكتوب، لا من حالة الفتح الفارغة. */
      let fullFilsNow = earlyFullFils;
      if (earlyNeedsPrice && earlyTypedPrice !== null && moneyChoice === "full") {
        const ctx = await fetchDeliverContext({ saleId, finalPriceFils: earlyTypedPrice });
        setContext(ctx);
        fullFilsNow = ctx.collectFullFils;
      }
      const body = input();
      if (body === null) throw new Error("E-PRICE-REQUIRED");
      const result = await deliverSale({
        ...(body as Record<string, unknown>),
        ...(moneyChoice !== "none" && fullFilsNow !== null && fullFilsNow > 0
          ? {
              collection: {
                amountFils: fullFilsNow,
                box,
                ...(intent.current.shortfall === undefined ? {} : { shortfall: intent.current.shortfall }),
              },
            }
          : {}),
      } as never);
      /* P-72: زيادة محصَّلة على متبقي طلب — من نتيجة الرفيق. */
      const companion = (result.result.data as { companion?: ManageCompanionData } | undefined)?.companion;
      const operationIds = [result.result.operationId, companion?.operationId].filter(
        (id): id is string => typeof id === "string",
      );
      if (companion?.messages?.includes("S-OVERPAY-KEPT") === true) {
        return { kind: "overpaid", overpayKeptText: companion.overpayKeptText ?? "", operationIds };
      }
      return { kind: "delivered", operationIds };
    },
    [earlyFullFils, earlyNeedsPrice, earlyTypedPrice, moneyChoice, saleId, input, box],
  );
  const effectInput = useCallback(
    (): Record<string, unknown> | null => (contextStale ? null : input()),
    [contextStale, input],
  );
  /* مراجعة الـDiff: قرار «لن يُحصَّل» يغيّر الربح وما لك، فله أثره الخاص
   * المطلوب من الخادم بجسمه نفسه (البنّاء نفسه + قرار النقص) ويُعرض على
   * شاشة القرار فوق زره. */
  const writeOffBody = useCallback((): Record<string, unknown> | null => {
    const body = effectInput();
    const collection = body?.collection as { amountFils: number; box: string } | undefined;
    if (body === null || collection === undefined) return null;
    return { ...body, collection: { ...collection, shortfall: "write_off" as const } };
  }, [effectInput]);
  const writeOffEffectState = useManageEffect(
    step === "shortfall" && writeOffBody() !== null ? { kind: "deliver", body: writeOffBody()! } : null,
  );
  const form = useManageForm<DeliverSaveResult>({
    kind: "deliver",
    effectInput,
    /* «انتهاء الجلسة» (البند 4): ما كُتب هنا يُستعاد بعد الدخول مجدداً. */
    draft: {
      key: "op/deliver",
      values: [dateText, priceText, userMoneyChoice, partText, customerName, box],
      restore: restoreWith([
        setDateText,
        setPriceText,
        setUserMoneyChoice,
        setPartText,
        setCustomerName,
        setBox,
      ]),
    },
    input,
    send,
    onSaved: result => {
      if (result.kind === "overpaid") {
        setOverpayText(result.overpayKeptText);
        setOverpayNotice({
          text: "delivered",
          undo: { type: "operations", operationIds: result.operationIds },
          target: backTo(),
        });
        setStep("overpaid");
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم التسليم» مع «تراجع» عن التسليم
       * ورفيقه؛ وف9: معها الباقي، فإن لم يبق شيء فربح هذا الطلب. */
      const remainingDetail = saleRemainingDetail(rawEffectRef.current);
      const profitFils = details?.sale.expectedProfitFils ?? null;
      announceSave({
        text: "delivered",
        undo: { type: "operations", operationIds: result.operationIds },
        target: backTo(),
        ...(remainingDetail !== null && remainingDetail !== t("fx.remaining_none")
          ? { detail: remainingDetail }
          : profitFils !== null
            ? { detail: fill("s.profit_now", { amount: visibleMoneyText(jodSignedAmountText(profitFils)) }) }
            : {}),
      });
      /* أمر «راجع فلوسك» 29/12/2026 (ر4): جواب المراجعة يرجع إليها حاملاً
       * معرَّفي التسليم ورفيقه (إن وُجد) فتعرض رسالة «تراجع» (ر3). */
      navigate(withSavedOperations(backTo(), result.operationIds, "deliver"));
    },
  });
  rawEffectRef.current = form.rawEffect;
  const busy = form.saveState.status === "saving" || form.saveState.status === "checking";
  /* س4: رفض الخادم E-NAME-REQUIRED-FOR-DEBT (قراره بعد كل الكتابات) — الحقل
   * يظهر والرسالة عنده ويبقى كل ما كُتب؛ والتأكيد الثاني يرسل الاسم. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    if (manageErrorCode(form.saveState.error) === "E-NAME-REQUIRED-FOR-DEBT") {
      setForceNameField(true);
      setStep("form");
    }
  }, [form.saveState.status, form.saveState.error]);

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
  const storedPrice = earlyStoredPrice;
  const typedPrice = earlyTypedPrice;
  const effectivePrice = typedPrice ?? storedPrice;
  const needsPrice = earlyNeedsPrice;
  /* السؤال مخفي إذا الدفعات المقدمة ≥ السعر (لا متبقي لتحصيله). */
  const questionVisible = !(effectivePrice !== null && (context?.prepaymentsFils ?? 0) >= effectivePrice);
  const partFils = earlyPartFils;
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

  /** التسليم: فحص، ثم توجيه شاشة النقص إن لزم، ثم إرسال واحد بالقالب. */
  async function startDeliver(next: DeliverIntent & { fromShortfall?: boolean }): Promise<void> {
    if (needsPrice && (typedPrice === null || typedPrice <= 0)) {
      setPriceError(t("E-PRICE-REQUIRED"));
      return;
    }
    if (moneyChoice === "part" && (partText.length === 0 || partFils === null)) {
      setPartError(t("E-AMOUNT"));
      return;
    }
    /* P-71 (تدقيق V2): «جزء» أقل من المتبقي — قرار الخادم الحرفي بقراءة
     * حديثة بالمرشَّح نفسه؛ جملة النافذة = المتبقي بعد المرشَّح (الرقم
     * نفسه لا طرح في الواجهة؛ «الكامل» يغطي بحكم تعريفه فلا سؤال له). */
    if (
      next.fromShortfall !== true &&
      next.shortfall === undefined &&
      moneyChoice === "part" &&
      partFils !== null &&
      partFils > 0
    ) {
      try {
        const ctx = await fetchDeliverContext({
          saleId,
          ...(typedPrice === null ? {} : { finalPriceFils: typedPrice }),
          collectFils: partFils,
        });
        setContext(ctx);
        if (ctx.remainingAfterFils !== null) {
          setStep("shortfall");
          return;
        }
      } catch (error) {
        setStep("form");
        setFormErrorText(isNetworkFailure(error) ? t("s.not_sent") : manageErrorText(error));
        return;
      }
    }
    /* س4: بقي مبلغ بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال، وكل ما
     * كُتب باقٍ. («لن يُحصَّل» للباقي لا يترك ديناً فلا اسم مطلوباً.) من
     * خطوة السؤال يعود المستخدم للنموذج والحقل حاضر بمكانه. */
    if (nameFieldVisible && next.shortfall !== "write_off" && customerName.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      setStep("form");
      return;
    }
    setNameError(null);
    intent.current = next.shortfall === undefined ? {} : { shortfall: next.shortfall };
    void form.submit();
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

  /* P-71 — تحصيل أقل من المتبقي (خط واحد: خط بقية هذا الطلب): شاشة قرار
   * بفعلين؛ وحقيقة الشبكة نصوصها من الكتالوج كما في القالب. */
  if (step === "shortfall") {
    const unconfirmed = form.saveState.status === "unconfirmed";
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("f.prepayment_part")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-deliver-shortfall">
            {t("d.short_remaining").replace("{amount}", context?.remainingAfterText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          {form.frame.formError ? (
            <Notice tone="error" role="alert">
              {form.frame.formError}
            </Notice>
          ) : null}
          {form.saveState.status === "not-sent" ? <Notice tone="error">{t("s.not_sent")}</Notice> : null}
          {unconfirmed ? <Notice tone="error">{t("s.unconfirmed")}</Notice> : null}
          {form.saveState.status === "checking" ? (
            <p className="micro-manage-form__status" role="status">
              {t("s.checking")}
            </p>
          ) : null}
          {unconfirmed ? (
            <Button action="commit" block loading={busy} onClick={() => void form.check()}>
              {t("a.check_now")}
            </Button>
          ) : (
            <>
              {/* أثر كل قرار بجسمه نفسه: الباقي ديناً، أو «لن يُحصَّل». */}
              <EffectLine
                state={form.effect}
                caption={fill("s.effect_if", { action: t("f.short_remain") })}
                testId="manage-effect-remain"
              />
              <Button
                action="commit"
                block
                loading={busy}
                onClick={() => void startDeliver({ fromShortfall: true })}
              >
                {t("f.short_remain")}
              </Button>
              <EffectLine
                state={effectLineStateOf(writeOffEffectState)}
                caption={fill("s.effect_if", { action: t("f.short_writeoff") })}
                testId="manage-effect-writeoff"
              />
              <Button
                action="secondary"
                block
                loading={busy}
                onClick={() => void startDeliver({ shortfall: "write_off", fromShortfall: true })}
              >
                {t("f.short_writeoff")}
              </Button>
            </>
          )}
          <Button action="quiet" block onClick={() => setStep("form")} disabled={busy}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  /* ف9: سؤال واحد — «هل استلمت {amount} الباقية؟»، فإن لم يبق شيء فسؤال
   * التسليم وحده. */
  const question =
    questionVisible && context?.collectFullText != null
      ? fill("q.deliver", { amount: context.collectFullText })
      : t("q.deliver_paid");
  const serverNameError = form.fieldError("name");
  /* أمر أساس القالب (البند 6): النموذج على القالب المشترك. */
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.deliver")}
      question={question}
      mainLabel={t("op.deliver")}
      onMain={() => void startDeliver({})}
      dirty={dirty}
      onBack={() => navigate(backTo())}
      testId="manage-deliver-form"
    >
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
            error={priceError ?? form.fieldError("amount")}
            testId="manage-deliver-price"
            onTextChange={text => {
              setPriceText(text);
              setPriceError(null);
              /* «الكامل» يتبع السعر المرشَّح — رقم خادمي متجدد: يُحدَّث
               * السياق (والافتراضي المشتق منه أثناء الرسم) — أما اختيار
               * المستخدم الصريح فلا يُمس (DOC-064). */
              const candidateFils = parseJodInputToFils(text);
              /* جواب آخر سعر وحده يُقبل (DOC-064): جواب متأخر لسعر سابق يُسقط. */
              const seq = ++contextSeq.current;
              void fetchDeliverContext({
                saleId,
                ...(candidateFils === null ? {} : { finalPriceFils: candidateFils }),
              })
                .then(ctx => {
                  if (seq !== contextSeq.current) return;
                  setContext(ctx);
                  setContextPriceFils(candidateFils);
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
              setPartError(null);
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
              error={partError ?? undefined}
              testId="manage-deliver-part"
              onTextChange={text => {
                setPartText(text);
                setPartError(null);
              }}
            />
          ) : null}
          {/* 5. C-02 الصندوق (مع مبلغ). */}
          {moneyChoice !== "none" && twoBoxes ? (
            <BoxPicker value={box} onChange={setBox} testId="manage-deliver-box" />
          ) : null}
          {/* 6. اسم العميل — بس إذا الطلب بدون اسم وبقي مبلغ: حقل إدخال
           * (P-70 بند 6) يُحفظ مع التسليم في المعاملة نفسها (س1/س3) —
           * وبلا اسم: «أدخل الاسم» عند الحقل بلا إرسال (س4). */}
          {nameFieldVisible || serverNameError !== undefined ? (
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
              {nameError !== null || serverNameError !== undefined ? (
                <p className="micro-manage-field__error" role="alert" data-testid="manage-deliver-name-error">
                  {nameError ?? serverNameError}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </ManageFormFrame>
  );
}
