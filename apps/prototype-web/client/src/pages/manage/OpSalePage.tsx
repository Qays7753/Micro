/**
 * M5.8 (UX P-60 «بيع أو طلب» + P-61 «اختيار بند» + P-62 «تعديل البند»):
 * نموذج واحد للطلب والبيع المباشر — ورقة عمق كاملة بثلاث خطوات متصلة
 * (النموذج ← لوحة اختيار البند ← تحرير البند) وثلاثة أوضاع:
 *
 *  - جديد (C-07/P-20): ينفتح على P-61 مباشرة (أكثر عملية بتتكرر).
 *  - تعديل (P-21 ?id=): البنود والكميات والسعر والتاريخ قبل التسليم،
 *    والحقول الدائمة دومًا؛ بعد التسليم البنود للقراءة (E-LINES-LOCKED)
 *    والملغى الاسم والتسجيل والملاحظة فقط — حفظ مباشر R-17 بلا عملية.
 *  - مطابقة (P-52 r.more.sale ?recon=1): التاريخ مقفول على اليوم، وزر
 *    وحيد «حفظ وتم التسليم»، والتحصيل «المبلغ كاملاً» على صندوق الفرق
 *    (G-21).
 *
 * القاعدة الذهبية: كل رقم (السعر المقترح، الربح المتوقع، تكلفة الوحدة)
 * نص الخادم من قراءة sale-draft — الواجهة تعرض وتحلّل مدخلات المستخدم
 * للإرسال فقط. سلسلة الحفظ: «حفظ وتم التسليم» فعل سيرفر واحد بطلب
 * واحد (س3 — أمر المالك 29/12/2026: إنشاء + تسليم + قبض فوري + توصيل في
 * معاملة واحدة)؛ و«حفظ فقط»/الطلب المستقبلي كما كانا: OP-SALE-CREATE
 * ثم OP-PREPAYMENT ثم OP-SALE-DELIVERY-COST إن وُجد توصيل — كل كتابة
 * بمفتاح تكرارها (R-25/T56). انقطاع الشبكة = E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Minus, Plus } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { LinePickerStep, LineEditStep } from "@/components/manage/OpSaleLineSteps";
import {
  BoxPicker,
  ChoiceGroup,
  DateLine,
  SourcePicker,
  resolveSource,
  type BoxKind,
} from "@/components/manage/opFormParts";
import { NameField } from "@/components/manage/NameField";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { normalizeAsciiNumericInput } from "@/application/input";
import {
  fill,
  jodInputText,
  manageErrorText,
  nextLocalDate,
  parseJodInputToFils,
} from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  addSaleDeliveryCost,
  fetchNameSuggestions,
  createSale,
  deliverSale,
  fetchLineSuggestions,
  fetchManageFigures,
  fetchManageProducts,
  fetchSaleDetails,
  fetchSaleDraft,
  isNetworkFailure,
  manageErrorCode,
  recordPrepayment,
  saveDeliveredSale,
  updateSaleFields,
  type LineSuggestionsResponse,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
  type SaleDraftResponse,
  type ManageCompanionData,
} from "@/application/manage/api";

/* M5.9 (قسمة السطح): مسودة البند المشتركة مع خطوتي P-61/P-62 —
 * المكوّن يملكها والصفحة تستوردها (الاتجاه المسموح R7). */
import type { LineDraft } from "@/components/manage/OpSaleLineSteps";

type Step = "form" | "picker" | "line" | "shortfall" | "overpaid";
type MoneyChoice = "full" | "part" | "none";

/** فروع الظهور المشتركة بين الأوضاع. */
interface FormFlags {
  twoBoxes: boolean;
  defaultBox: BoxKind;
  lastBoxKind: BoxKind | null;
}

function parseQuantityToMilli(text: string): number | null {
  return parseJodInputToFils(text);
}

/** بنود الإرسال للخادم (قراءة المسودة والحفظ) — أو null عند مدخل فاسد. */
function apiLinesOf(lines: LineDraft[]): Array<Record<string, unknown>> | null {
  const result: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    const quantityMilli = parseQuantityToMilli(line.quantityText);
    if (quantityMilli === null) return null;
    const row: Record<string, unknown> = {
      ...(line.productId === null ? { description: line.description } : { productId: line.productId }),
      quantityMilli,
    };
    if (line.unitPriceText.length > 0) {
      const price = parseJodInputToFils(line.unitPriceText);
      if (price === null) return null;
      row.unitPriceFils = price;
    }
    if (line.editedComponents !== null) {
      const components: Array<{ name: string; costFils: number }> = [];
      for (const component of line.editedComponents) {
        const cost = component.costText.length === 0 ? null : parseJodInputToFils(component.costText);
        if (cost === null) return null;
        components.push({ name: component.name, costFils: cost });
      }
      row.editedComponents = components;
    }
    result.push(row);
  }
  return result;
}

/** تاريخ اليوم التالي (خيار «غداً») — نواة التاريخ المشتركة (R5). */

export default function OpSalePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();
  const tomorrow = nextLocalDate(today);

  /* الوضع: مطابقة ← تعديل ← جديد. */
  const reconMode = params.get("recon") === "1";
  const editSaleId = params.get("id");
  const mode: "new" | "edit" | "recon" = reconMode ? "recon" : editSaleId !== null ? "edit" : "new";
  const fromPath = params.get("from");
  const homeOf = mode === "edit" && editSaleId !== null ? `/manage/sale/${editSaleId}` : "/";
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/") ? fromPath : homeOf;
  /** وجهة الرجوع في وضع المطابقة: P-52 بالموجود المحفوظ (from) إن وُجد،
   * وإلا شاشة المطابقة (P-52: «بعد الحفظ: رجوع لـP-52 والفرق محسوب من جديد»). */
  const reconBackTo =
    fromPath !== null && fromPath.startsWith("/manage/reconcile") ? fromPath : "/manage/reconcile";
  const reconBox = params.get("box") === "account" ? "account" : "cash";
  const reconAmountText = (params.get("amount") ?? "").replace(/[^\d.,]/g, "");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  /* بيع جديد (أو بيع مطابقة): تنفتح P-61 مباشرة — توفير الكبسة الأكثر
   * تكرارًا؛ وضع التعديل يفتح على النموذج معبّأ. */
  const [step, setStep] = useState<Step>(mode === "edit" ? "form" : "picker");
  const [flags, setFlags] = useState<FormFlags | null>(null);
  const [editDetails, setEditDetails] = useState<SaleDetailsResponse | null>(null);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [lineEditing, setLineEditing] = useState<number | null>(null);
  const [plannedDate, setPlannedDate] = useState<string>(today);
  const [priceText, setPriceText] = useState<string>(reconMode ? reconAmountText : "");
  const [priceTouched, setPriceTouched] = useState(reconMode);
  const [customerName, setCustomerName] = useState("");
  /* س4 (أمر المالك 29/12/2026 — customer-debt-name): خطأ الاسم عند الحقل
   * — «أدخل الاسم» بلا إرسال حين يبقى مبلغ، أو رفض الخادم
   * E-NAME-REQUIRED-FOR-DEBT فيظهر الحقل والرسالة عنده. */
  const [nameError, setNameError] = useState<string | null>(null);
  /* ق2 (27/12/2026): العنوان الحر الاختياري — نص مقصوص، والفراغ بلا عنوان. */
  const [titleInput, setTitleInput] = useState("");
  /* C-05/R-14 (تدقيق H2): الأسماء السابقة — قراءة واحدة عند الفتح. */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  /* DOC-064 (WS-262 — sale-money-choice-race): اختيار المستخدم للفلوس
   * وحده يُحفظ في الحالة (null حتى يختار؛ المطابقة تبدأ «كاملاً»
   * كاختيار أولي كما كانت G-21). القيمة المعروضة تُحسب أثناء الرسم
   * (أسفل) — لا أثر يكتب الافتراضي في الحالة بعد كبسة المستخدم
   * فيطمسها (سباق CI run 52604644705: «لا» قُبلت ثم استُبدلت بقبض
   * كامل 25 د عند الإرسال). */
  const [userMoneyChoice, setUserMoneyChoice] = useState<MoneyChoice | null>(reconMode ? "full" : null);
  const [partText, setPartText] = useState("");
  const [box, setBox] = useState<BoxKind>(reconBox);
  const [paymentDate, setPaymentDate] = useState("");
  const [deliveryText, setDeliveryText] = useState("");
  const [deliveryPersonal, setDeliveryPersonal] = useState(false);
  const [deliverySource, setDeliverySource] = useState<"cash" | "account" | "personal">("cash");
  const [trackToggle, setTrackToggle] = useState(false);
  const [trackTouched, setTrackTouched] = useState(false);
  const [registeredText, setRegisteredText] = useState("");
  const [noteText, setNoteText] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [draft, setDraft] = useState<SaleDraftResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [overpayText, setOverpayText] = useState<string | null>(null);
  /* تصحيح المالك (أمر «تم الحفظ»): رسالة الحفظ المؤجَّلة لشاشة «زيادة
   * محصَّلة» — تُعلَن عند ضغط زر الإغلاق فيها بنفس النص و«تراجع» المسار
   * العادي (لا رسالة تظهر قبلها). */
  const [overpayNotice, setOverpayNotice] = useState<{
    text: "saved" | "delivered";
    undo: { type: "sale"; saleId: string; requestIds: string[] };
    target: string;
    silent?: boolean;
  } | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* مشتقات مبكرة (قبل الإرجاعات الشرطية — تخدم اشتقاق سؤال الفلوس
   * وأثر مفتاح التتبع أدناه). isFuture/effectivePriceFils/hasPrice نفسها
   * المعادة بعد الإرجاعات الشرطية. */
  const earlyIsFuture = plannedDate > today;
  const earlyEffectivePriceFils: number | null = priceTouched
    ? priceText.length === 0
      ? null
      : parseJodInputToFils(priceText)
    : (draft?.suggestedFinalFils ?? null);
  const earlyHasPrice = earlyEffectivePriceFils !== null && earlyEffectivePriceFils > 0;
  /* P-60 بند 6 (اليوم): «المبلغ كاملاً» افتراضي ما دام في سعر نهائي —
   * يُحسب أثناء الرسم لا يُكتب في الحالة عبر أثر: اختيار المستخدم إن
   * وُجد، وإلا الافتراضي (رحلة 3.3: ٣ كبسات بلا لمس سؤال الفلوس)،
   * والعودة إلى «لا» إن زال السعر قبل أي اختيار. الطلب المستقبلي
   * (سؤال الدفعة) افتراضه «لا» كما في المواصفة (ux-final 721/753) —
   * #49 (المرحلة 2-أ): المستقبلي لا يورّث «كاملاً» من اليوم لأن
   * الافتراضي نفسه شرط في الاشتقاق: غداً ← «لا»، والعودة لليوم ←
   * «كاملاً». ووضعا التعديل والمطابقة كما كانا: التعديل لا يعرض
   * السؤال أصلاً (قيمته «لا» كما كانت حالته)، والمطابقة تبدأ
   * «كاملاً» (اختيار أولي محفوظ). */
  const moneyChoice: MoneyChoice =
    mode === "edit" ? "none" : (userMoneyChoice ?? (!earlyIsFuture && earlyHasPrice ? "full" : "none"));
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(
    useFormDirty(
      [
        lines,
        plannedDate,
        priceText,
        customerName,
        titleInput,
        moneyChoice,
        partText,
        box,
        paymentDate,
        deliveryText,
        deliveryPersonal,
        deliverySource,
        trackToggle,
        registeredText,
        noteText,
        formResetToken,
      ],
      formResetToken,
    ),
  );
  /* R-25/T55: مفتاح طلب ثابت لكل محاولة حفظ — إعادة المحاولة لا تكرر. */
  const requestIds = useRef({
    sale: globalThis.crypto?.randomUUID() ?? `sale-${Math.random()}`,
    money: globalThis.crypto?.randomUUID() ?? `money-${Math.random()}`,
    deliver: globalThis.crypto?.randomUUID() ?? `deliver-${Math.random()}`,
    delivery: globalThis.crypto?.randomUUID() ?? `dcost-${Math.random()}`,
  });
  /* #46 (المرحلة 2-أ): الطلب المحفوظ في هذه المحاولة — كل خطوة بعد
   * الإنشاء فشلها ينقل المستخدم لصفحة الطلب المحفوظ بالنص المعتمد
   * وسبب الخطأ فيكملها من هناك: لا إنشاء ثانٍ لنفس البيع ولا تعارض
   * مفاتيح تكرار عند إعادة الحفظ بعد فشل خطوة. */
  const createdSaleId = useRef<string | null>(null);

  /* ── التحميل: الأعلام + تفاصيل التعديل. ── */
  const load = useCallback(async () => {
    try {
      const figures: ManageFiguresResponse = await fetchManageFigures("month", { lists: false });
      /* C-05 (تدقيق H2): الأسماء السابقة بلا أثر أعمال — الفشل الصامت. */
      fetchNameSuggestions()
        .then(response => setNameSuggestions(response.names))
        .catch(() => undefined);
      const activeBoxes = figures.boxes.filter(box => box.status === "active");
      const defaultBox: BoxKind =
        (figures.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash");
      setFlags({ twoBoxes: activeBoxes.length > 1, defaultBox, lastBoxKind: figures.lastBoxKind });
      if (mode === "edit" && editSaleId !== null) {
        const details = await fetchSaleDetails(editSaleId);
        setEditDetails(details);
        setLines(
          details.lines.map(line => ({
            key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
            productId: line.productId,
            description: line.description,
            quantityText: jodInputText(line.quantityMilli),
            unitPriceText: line.unitPriceFils === null ? "" : jodInputText(line.unitPriceFils),
            unitLabel: line.unitLabel,
            editedComponents: null,
          })),
        );
        setPlannedDate(details.sale.plannedDeliveryOn);
        setPriceText(details.sale.finalPriceFils === null ? "" : jodInputText(details.sale.finalPriceFils));
        setPriceTouched(details.sale.finalPriceFils !== null);
        setCustomerName(details.sale.customerName ?? "");
        setTitleInput(details.sale.title ?? "");
        setRegisteredText(details.sale.registeredOn);
        setNoteText(details.sale.note ?? "");
      }
      setPhase("ready");
      setFormResetToken(token => token + 1);
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFatalError(t("E-OFFLINE"));
        setPhase("error");
        return;
      }
      /* 404 الموحّد (R-24): طلب غريب أو غير موجود — فراغ صادق. */
      setPhase("missing");
    }
  }, [editSaleId, mode]);
  useEffect(() => {
    void load();
  }, [load]);

  /* §3.4 (ق3 27/12/2026): الافتراضي شغّال إذا التاريخ اليوم فما فوق —
   * مفتاح التتبع يتبع تاريخ التسليم المخطط ما لم يلمسه المستخدم (كان
   * ثابتًا على مطفأ فيتجاوز افتراض الخادم عند فتح «إظهار المزيد»؛ صار
   * يطابق قاعدة >= اليوم نفسها). */
  useEffect(() => {
    if (mode !== "new" || trackTouched) return;
    setTrackToggle(earlyIsFuture || plannedDate === today);
  }, [mode, trackTouched, earlyIsFuture, plannedDate, today]);

  /* ── قراءة أرقام المسودة (السعر المقترح والربح وتكلفة كل بند). ── */
  const apiLines = useMemo(() => apiLinesOf(lines), [lines]);
  useEffect(() => {
    if (phase !== "ready" || apiLines === null) return;
    let active = true;
    const timer = setTimeout(() => {
      const priceFils = priceTouched && priceText.length > 0 ? parseJodInputToFils(priceText) : null;
      const deliveryFils = deliveryText.length > 0 ? parseJodInputToFils(deliveryText) : 0;
      fetchSaleDraft({
        lines: apiLines,
        ...(priceFils === null ? {} : { finalPriceFils: priceFils }),
        ...(deliveryFils === null || deliveryFils === 0 ? {} : { deliveryCostFils: deliveryFils }),
      })
        .then(response => {
          if (!active) return;
          setDraft(response);
          /* التعبئة التلقائية §3.5: ما لم يعدّل المستخدم السعر بيده. */
          if (!priceTouched && response.suggestedFinalText !== null) {
            setPriceText(response.suggestedFinalText);
          }
        })
        .catch(() => {
          /* قراءة المعاينة فقط — الفشل الصامت يترك آخر أرقام صحيحة. */
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [apiLines, priceText, priceTouched, deliveryText, phase]);

  if (phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (phase === "error") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error" role="alert">
            {fatalError}
          </Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => void load()}>
            {t("a.ok")}
          </Button>
        </div>
      </div>
    );
  }
  if (phase === "missing") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error">{t("e.empty_search")}</Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate(backTo)}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = flags?.twoBoxes ?? false;
  const isFuture = plannedDate > today;
  const editState = editDetails?.sale.status ?? "";
  /* #17 (المرحلة 2-ج): «بانتظار الدفع» (delivered_unpaid) يقفل التعديل
   * كما تقفله «مسلَّم» — ux-final P-60 وضع التعديل: بعد التسليم والملغى
   * المتاح هو اسم العميل وتاريخ التسجيل والملاحظة فقط. */
  const editLocked =
    mode === "edit" &&
    (editState === "delivered" ||
      editState === "delivered_unpaid" ||
      editState === "completed" ||
      editState === "cancelled");
  const cancelled = mode === "edit" && editState === "cancelled";
  const effectivePriceFils: number | null = priceTouched
    ? priceText.length === 0
      ? null
      : parseJodInputToFils(priceText)
    : (draft?.suggestedFinalFils ?? null);
  const hasPrice = effectivePriceFils !== null && effectivePriceFils > 0;

  /* بعد التسليم: البنود للقراءة — الكبسة تعرض E-LINES-LOCKED. */
  function onLockedLineTap(): void {
    setFormError(t("E-LINES-LOCKED"));
  }

  /** الحفظ — سلسلة العمليات حسب الوضع والتاريخ. */
  async function onSave(deliver: boolean): Promise<void> {
    if (apiLines === null || apiLines.length === 0) {
      setFieldError(apiLines === null ? t("E-QTY") : t("E-NO-LINES"));
      return;
    }
    /* إجباريات قبل الإرسال (الخادم يعيد التحقق من كل شيء). الاسم اختياري
     * للطلب المستقبلي (ق1 27/12/2026) ويلزم التسليم الذي يبقى منه مبلغ
     * (س4 29/12/2026 — تحققه الواجهة عند الحقل والخادم بعد الكتابات). */
    if (deliver && !hasPrice) {
      setFieldError(t("E-PRICE-REQUIRED"));
      return;
    }
    if (moneyChoice === "part" && (partText.length === 0 || parseJodInputToFils(partText) === null)) {
      setFieldError(t("E-AMOUNT"));
      return;
    }
    /* M5.9 (P-71 من P-60): تحصيل فوري جزئي على خط البقية الجديد (خط
     *  واحد) — سؤال «يبقى مستحقاً/لن يُحصَّل» قبل التسجيل، والمتبقي بعد
     *  التحصيل رقم خادمي من قراءة المسودة (لا طرح في الواجهة). */
    if (
      deliver &&
      mode !== "edit" &&
      moneyChoice === "part" &&
      hasPrice &&
      parseJodInputToFils(partText) !== null &&
      (parseJodInputToFils(partText) ?? 0) < (effectivePriceFils ?? 0)
    ) {
      const partFilsNow = parseJodInputToFils(partText)!;
      void fetchSaleDraft({
        lines: apiLines!,
        ...(effectivePriceFils === null ? {} : { finalPriceFils: effectivePriceFils }),
        collectFils: partFilsNow,
      })
        .then(response => setDraft(response))
        .catch(() => undefined);
      setStep("shortfall");
      return;
    }
    void doSaveChain(deliver);
  }

  async function doSaveChain(deliver: boolean, shortfall?: "write_off"): Promise<void> {
    if (apiLines === null || apiLines.length === 0) {
      setFieldError(apiLines === null ? t("E-QTY") : t("E-NO-LINES"));
      return;
    }
    /* #28 (المرحلة 2-أ): مبلغ توصيل غير صالح = E-AMOUNT ووقف الحفظ قبل
     * أي إنشاء — لا طلب ولا حركة (القيمة المكتوبة لا تُرمى بصمت). */
    if (deliveryText.length > 0 && parseJodInputToFils(deliveryText) === null) {
      setFieldError(t("E-AMOUNT"));
      return;
    }
    /* س4 (أمر المالك 29/12/2026): بقي مبلغ بلا اسم → «أدخل الاسم» عند
     * الحقل بلا إرسال وكل ما كُتب باقٍ («لن يُحصَّل» للباقي لا يترك ديناً
     * فلا اسم مطلوباً؛ «المبلغ كاملاً» لا يترك متبقياً). */
    if (deliver && shortfall !== "write_off") {
      const partFilsPre = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
      const debtRemains =
        hasPrice &&
        (moneyChoice === "none" ||
          (moneyChoice === "part" && partFilsPre !== null && partFilsPre < (effectivePriceFils ?? 0)));
      if (debtRemains && customerName.trim().length === 0) {
        setNameError(t("E-NAME-REQUIRED"));
        setStep("form");
        return;
      }
    }
    setBusy(true);
    setFieldError(null);
    setFormError(null);
    setNameError(null);
    /* #46: الخطوة الجارية بعد الإنشاء — تُضبط قبل كل طلب لاحق. */
    let stepAfterCreation: "deliver" | "prepayment" | "delivery-cost" | null = null;
    /* أمر «تم الحفظ» مع «تراجع» (ت3): معرّفات طلبات هذا الحفظ — تُرسل مع
     * «تراجع» فيطابقها السيرفر مع حجوزات manage_v2_idempotency. */
    const saveRequestIds: string[] = [requestIds.current.sale];
    /* ن4 (المرحلة 2-ج): نص الزيادة المحصَّلة يُحفظ محلياً — الشاشة تعرض
     * بعد خطوة تكلفة التوصيل لا قبلها، فلا تسقط التكلفة برسالة الزيادة. */
    let overpayKeptText: string | null = null;
    try {
      if (mode === "edit" && editSaleId !== null) {
        /* وضع التعديل: تحديث مباشر R-17 — الحقول المتاحة حسب الحالة. */
        await updateSaleFields({
          saleId: editSaleId,
          customerName: customerName.trim().length === 0 ? null : customerName.trim(),
          /* ق2: العنوان دائم الإرسال في التعديل — والفراغ يمسحه (R-17). */
          title: titleInput.trim().length === 0 ? null : titleInput.trim(),
          ...(registeredText.length === 0 ? {} : { registeredOn: registeredText }),
          note: noteText.trim().length === 0 ? null : noteText.trim(),
          ...(editLocked
            ? {}
            : {
                plannedDeliveryOn: plannedDate,
                ...(hasPrice
                  ? { finalPriceFils: effectivePriceFils ?? undefined }
                  : { finalPriceFils: null }),
                lines: apiLines,
              }),
        });
        /* أمر «تم الحفظ» مع «تراجع» (ت2): تعديل الطلب «تم الحفظ» وحدها. */
        announceSave({ text: "saved", target: `/manage/sale/${editSaleId}` });
        navigate(`/manage/sale/${editSaleId}`);
        return;
      }

      /* س3 (أمر المالك 29/12/2026 — customer-debt-name): «حفظ وتم
       * التسليم» = فعل سيرفر واحد بطلب واحد ومفتاح تكرار واحد — إنشاء
       * البيع والتسليم والقبض الفوري وتكلفة التوصيل في معاملة واحدة:
       * لا يبقى بيع محفوظاً بلا تسليم إن رُفض الطلب (بضبط الاسم)، ولا
       * يُستهلك رقم طلب، وضغطتان تعطيان بيعاً واحداً. السجل يبقى يعرض
       * العمليات منفصلة كما اليوم (الخادم يكتبها كذلك). */
      if (deliver) {
        const partFilsNow = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
        const collectFils =
          moneyChoice === "full" ? effectivePriceFils : moneyChoice === "part" ? partFilsNow : null;
        const deliveryFilsNow = deliveryText.length > 0 ? parseJodInputToFils(deliveryText) : null;
        const outcome = await saveDeliveredSale({
          requestId: requestIds.current.sale,
          lines: apiLines,
          plannedDeliveryOn: plannedDate,
          ...(hasPrice ? { finalPriceFils: effectivePriceFils ?? undefined } : {}),
          ...(customerName.trim().length === 0 ? {} : { customerName: customerName.trim() }),
          ...(titleInput.trim().length === 0 ? {} : { title: titleInput.trim() }),
          /* ق3 (27/12/2026): «حفظ وتم التسليم» يرسل tracked: false ما لم
           * يختر المستخدم غير ذلك — البيع الفوري المسلَّم لا يدخل «الطلبات». */
          ...(trackTouched ? { tracked: trackToggle } : { tracked: false }),
          ...(registeredText.length > 0 ? { registeredOn: registeredText } : {}),
          ...(noteText.trim().length > 0 ? { note: noteText.trim() } : {}),
          ...(collectFils !== null && collectFils > 0
            ? {
                collection: {
                  amountFils: collectFils,
                  box,
                  ...(shortfall === undefined ? {} : { shortfall }),
                },
              }
            : {}),
          ...(deliveryFilsNow !== null && deliveryFilsNow > 0
            ? {
                deliveryCost: {
                  amountFils: deliveryFilsNow,
                  source: resolveSource({ twoBoxes, personal: deliveryPersonal, source: deliverySource }),
                },
              }
            : {}),
        });
        /* P-72: زيادة محصَّلة على متبقي الطلب — من نتيجة الفعل (الرفيق
         * مسطَّح في نتيجته). */
        if (outcome.result.messages?.includes("S-OVERPAY-KEPT") === true) {
          setOverpayText(outcome.result.overpayKeptText ?? "");
          setOverpayNotice({
            text: "delivered",
            undo: { type: "sale", saleId: outcome.result.saleId, requestIds: [requestIds.current.sale] },
            target: reconMode ? reconBackTo : backTo,
            silent: reconMode,
          });
          setStep("overpaid");
          setBusy(false);
          return;
        }
        /* أمر «تم الحفظ» مع «تراجع» (ت2/ت3): «تم التسليم» مع «تراجع» عن
         * البيع كاملًا بمعرّف طلب الحفظ الواحد؛ والرجوع للمراجعة بلا رسالة. */
        announceSave({
          text: "delivered",
          undo: { type: "sale", saleId: outcome.result.saleId, requestIds: [requestIds.current.sale] },
          target: reconMode ? reconBackTo : backTo,
          silent: reconMode,
        });
        navigate(reconMode ? reconBackTo : backTo);
        return;
      }

      /* #28 (المرحلة 2-أ): الإرسال حسب القيمة المكتوبة لا حسب showMore —
       * إغلاق «المزيد» بعد الكتابة لا يرمي ما كُتب؛ وtracked يُرسل إذا لمس
       * المستخدم المفتاح (trackTouched) لا بمجرد فتح اللوحة. */
      const created = await createSale({
        requestId: requestIds.current.sale,
        lines: apiLines,
        plannedDeliveryOn: plannedDate,
        ...(hasPrice ? { finalPriceFils: effectivePriceFils ?? undefined } : {}),
        ...(customerName.trim().length === 0 ? {} : { customerName: customerName.trim() }),
        ...(titleInput.trim().length === 0 ? {} : { title: titleInput.trim() }),
        ...(trackTouched ? { tracked: trackToggle } : {}),
        ...(registeredText.length > 0 ? { registeredOn: registeredText } : {}),
        ...(noteText.trim().length > 0 ? { note: noteText.trim() } : {}),
      });
      const saleId = String(created.result.data?.saleId ?? "");
      if (saleId.length === 0) throw new Error("no sale id");
      createdSaleId.current = saleId;

      /* المال (طلب/«حفظ فقط»): دفعة مقدمة OP-PREPAYMENT كما هي. */
      const partFils = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
      if (moneyChoice !== "none" && (moneyChoice === "full" ? hasPrice : true)) {
        stepAfterCreation = "prepayment";
        const prepayFils = moneyChoice === "full" ? effectivePriceFils : partFils;
        if (prepayFils !== null && prepayFils > 0) {
          await recordPrepayment({
            requestId: requestIds.current.money,
            saleId,
            amountFils: prepayFils,
            box,
            ...(isFuture && paymentDate.length > 0 ? { effectiveOn: paymentDate } : {}),
          });
          saveRequestIds.push(requestIds.current.money);
        }
      }

      stepAfterCreation = null;
      /* التوصيل إن وُجد (Q8) — من الصندوق أو المال الشخصي (#28: بالقيمة
       * المكتوبة لا بشرط showMore). */
      if (deliveryText.length > 0) {
        const deliveryFils = parseJodInputToFils(deliveryText);
        if (deliveryFils !== null && deliveryFils > 0) {
          stepAfterCreation = "delivery-cost";
          await addSaleDeliveryCost({
            requestId: requestIds.current.delivery,
            saleId,
            amountFils: deliveryFils,
            source: resolveSource({ twoBoxes, personal: deliveryPersonal, source: deliverySource }),
          });
          saveRequestIds.push(requestIds.current.delivery);
        }
      }
      stepAfterCreation = null;
      /* ن4 (المرحلة 2-ج): الزيادة المحصَّلة تعرض بعد اكتمال السلسلة —
       * التسليم والتحصيل وتكلفة التوصيل كلها مسجَّلة قبل الرسالة. */
      if (overpayKeptText !== null) {
        setOverpayText(overpayKeptText);
        setOverpayNotice({
          text: "saved",
          undo: { type: "sale", saleId, requestIds: saveRequestIds },
          target: reconMode ? reconBackTo : backTo,
          silent: reconMode,
        });
        setStep("overpaid");
        setBusy(false);
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2/ت3): «تم الحفظ» مع «تراجع» عن البيع
       * كاملًا — والشاشة ترسل معرّفات طلباتها (حتى 3: إنشاء ودفعة مقدمة
       * وتكلفة توصيل) فيطابقها السيرفر مع حجوزات التكرار. */
      announceSave({
        text: "saved",
        undo: { type: "sale", saleId, requestIds: saveRequestIds },
        target: reconMode ? reconBackTo : backTo,
        silent: reconMode,
      });
      navigate(reconMode ? reconBackTo : backTo);
    } catch (error) {
      /* س4: رفض الخادم E-NAME-REQUIRED-FOR-DEBT (قراره بعد كل الكتابات —
       * لا شيء حُفظ) → الحقل والرسالة عنده وكل المدخلات باقية؛ التأكيد
       * الثاني مع الاسم ينجح (الحجز رُجع مع المعاملة). */
      if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") {
        setNameError(t("E-NAME-REQUIRED-FOR-DEBT"));
        setStep("form");
        setBusy(false);
        return;
      }
      if (stepAfterCreation !== null && createdSaleId.current !== null) {
        /* #46: الخطوة بعد الإنشاء فشلت — صفحة الطلب المحفوظ بالنص
         * المعتمد وسبب الخطأ، والخطوة تُكمل من هناك. */
        const reason = isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error);
        navigate(
          `/manage/sale/${createdSaleId.current}?incomplete=${stepAfterCreation}&error=${encodeURIComponent(reason)}`,
        );
        return;
      }
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  /* ── P-61: لوحة اختيار البند. ── */
  if (step === "picker") {
    return (
      <LinePickerStep
        onPick={line => {
          setLines([...lines, line]);
          setStep("form");
        }}
        onBack={() => setStep("form")}
      />
    );
  }

  /* ── P-62: تحرير البند. ── */
  if (step === "line" && lineEditing !== null && lines[lineEditing] !== undefined) {
    return (
      <LineEditStep
        line={lines[lineEditing]}
        unitCostText={draft?.lines[lineEditing]?.unitCostText ?? null}
        locked={editLocked}
        onSave={next => {
          setLines(lines.map((line, index) => (index === lineEditing ? next : line)));
          setLineEditing(null);
          setStep("form");
        }}
        onDelete={() => {
          setLines(lines.filter((_, index) => index !== lineEditing));
          setLineEditing(null);
          setStep("form");
        }}
        onBack={() => {
          setLineEditing(null);
          setStep("form");
        }}
      />
    );
  }

  /* ── P-72: الزيادة المحصَّلة (بعد التسجيل). ── */
  if (step === "overpaid") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-sale-overpaid">
            {t("S-OVERPAY-KEPT").replace("{amount}", overpayText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          <Button
            action="commit"
            block
            onClick={() => {
              /* تصحيح المالك: الرسالة تُعلَن من زر الإغلاق هنا — بنفس النص
               * و«تراجع» المسار العادي وباستثناء المطابقة والمراجعة نفسه. */
              if (overpayNotice !== null) announceSave(overpayNotice);
              navigate(reconMode ? reconBackTo : backTo);
            }}
          >
            {t("a.ok")}
          </Button>
        </div>
      </div>
    );
  }

  /* ── P-71: تحصيل أقل من المتبقي (قبل التسجيل؛ خط البقية الجديد). ── */
  if (step === "shortfall") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("f.prepayment_part")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-sale-shortfall">
            {t("d.short_remaining").replace("{amount}", draft?.remainingAfterCollectText ?? "")}
          </p>
        </div>
        <div className="micro-manage-sheet__save">
          {formError ? (
            <Notice tone="error" role="alert">
              {formError}
            </Notice>
          ) : null}
          <Button action="commit" block loading={busy} onClick={() => void doSaveChain(true)}>
            {t("f.short_remain")}
          </Button>
          <Button action="secondary" block loading={busy} onClick={() => void doSaveChain(true, "write_off")}>
            {t("f.short_writeoff")}
          </Button>
          <Button action="quiet" block onClick={() => setStep("form")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  /* ── P-60: النموذج. ── */
  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.sale")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. البنود — صف لكل بند + إضافة منتج (تعديل البنود بعد التسليم مقفول). */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label">{t("f.lines")}</span>
          <div className="micro-manage-lines">
            {lines.map((line, index) => (
              <div
                key={line.key}
                className="micro-manage-line"
                onClick={editLocked ? onLockedLineTap : undefined}
              >
                <span className="micro-manage-line__main">
                  <span className="micro-manage-line__desc">{line.description}</span>
                  <span className="micro-manage-line__meta">
                    {`${t("f.quantity")}: ${line.quantityText}${line.unitLabel === null ? "" : ` ${line.unitLabel}`}`}
                  </span>
                </span>
                {!editLocked ? (
                  <>
                    <span className="micro-manage-line__qty">
                      <button
                        type="button"
                        aria-label={t("f.quantity")}
                        disabled={
                          parseQuantityToMilli(line.quantityText) === null ||
                          parseQuantityToMilli(line.quantityText)! <= 1000
                        }
                        onClick={event => {
                          event.stopPropagation();
                          const milli = parseQuantityToMilli(line.quantityText);
                          if (milli === null || milli <= 1000) return;
                          setLines(
                            lines.map((row, i) =>
                              i === index ? { ...row, quantityText: jodInputText(milli - 1000) } : row,
                            ),
                          );
                        }}
                      >
                        <Minus size={14} aria-hidden="true" />
                      </button>
                      {/* تدقيق ما بعد التنفيذ H1 (P-60 بند 2): «كبسة على
                       * الرقم بتفتح لوحة أرقام بكسور حتى 3 منازل» — حقل
                       * إدخال مباشر بين زرّي ± (تحرير مدخل، لا حساب). */}
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        lang="en"
                        autoComplete="off"
                        aria-label={t("f.quantity")}
                        data-testid={`manage-line-qty-${index}`}
                        className="micro-manage-line__qty-input"
                        value={line.quantityText}
                        onChange={event =>
                          setLines(
                            lines.map((row, i) =>
                              /* ت5 (أمر المالك 28/12/2026): تطبيع الأرقام
                               * العربية-الهندية والفواصل فوراً عند الكتابة. */
                              i === index
                                ? { ...row, quantityText: normalizeAsciiNumericInput(event.target.value) }
                                : row,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        aria-label={t("f.quantity")}
                        onClick={event => {
                          event.stopPropagation();
                          const milli = parseQuantityToMilli(line.quantityText) ?? 0;
                          setLines(
                            lines.map((row, i) =>
                              i === index ? { ...row, quantityText: jodInputText(milli + 1000) } : row,
                            ),
                          );
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    </span>
                    <Button
                      action="quiet"
                      onClick={() => {
                        setLineEditing(index);
                        setStep("line");
                      }}
                    >
                      {t("a.edit")}
                    </Button>
                  </>
                ) : null}
              </div>
            ))}
            {!editLocked ? (
              <Button action="secondary" onClick={() => setStep("picker")} data-testid="manage-sale-add-line">
                {t("a.add_product")}
              </Button>
            ) : null}
          </div>
          {fieldError === t("E-NO-LINES") || fieldError === t("E-QTY") ? (
            <p className="micro-manage-field__error" role="alert">
              {fieldError}
            </p>
          ) : null}
        </div>

        {/* 3. السعر النهائي (C-01) — تعبئة تلقائية §3.5 + الربح المتوقع §8. */}
        {mode !== "edit" || !editLocked ? (
          <>
            <AmountField
              label={t("f.final_price")}
              value={priceText}
              testId="manage-sale-final-price"
              onTextChange={text => {
                setPriceText(text);
                setPriceTouched(true);
              }}
            />
            {draft?.expectedProfitText != null ? (
              <p
                className="micro-manage-card__line micro-manage-card__line--secondary"
                data-testid="manage-sale-expected-profit"
              >
                {`${t("l.expected_profit")} ${draft.expectedProfitText}`}
              </p>
            ) : null}
          </>
        ) : priceText.length > 0 ? (
          <p className="micro-manage-card__line">{`${t("f.final_price")}: ${priceText}`}</p>
        ) : null}

        {/* 4. تاريخ التسليم المخطط — اليوم/غداً/تقويم (مقفول في المطابقة). */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label">{t("f.planned_date")}</span>
          {mode === "recon" ? (
            <p className="micro-manage-card__line" data-testid="manage-sale-recon-date">
              {t("a.today")}
            </p>
          ) : editLocked ? (
            <p className="micro-manage-card__line">{plannedDate}</p>
          ) : (
            <>
              <div className="micro-manage-choice" role="group">
                <label className="micro-manage-choice__option">
                  <input
                    type="radio"
                    name="planned-date"
                    checked={plannedDate === today}
                    onChange={() => setPlannedDate(today)}
                    data-testid="manage-sale-date-today"
                  />
                  <span>{t("a.today")}</span>
                </label>
                <label className="micro-manage-choice__option">
                  <input
                    type="radio"
                    name="planned-date"
                    checked={plannedDate === tomorrow}
                    onChange={() => setPlannedDate(tomorrow)}
                    data-testid="manage-sale-date-tomorrow"
                  />
                  <span>{t("a.tomorrow")}</span>
                </label>
                <label className="micro-manage-choice__option">
                  <input
                    type="radio"
                    name="planned-date"
                    checked={plannedDate !== today && plannedDate !== tomorrow}
                    onChange={() => setPlannedDate(plannedDate === today ? "" : plannedDate)}
                    data-testid="manage-sale-date-custom"
                  />
                  <span>{t("t.calendar")}</span>
                </label>
              </div>
              {plannedDate !== today && plannedDate !== tomorrow ? (
                <input
                  type="date"
                  value={plannedDate}
                  onChange={event => setPlannedDate(event.target.value)}
                  className="micro-manage-field__input"
                  data-testid="manage-sale-date-input"
                />
              ) : null}
            </>
          )}
        </div>

        {/* 5. اسم العميل (C-05) — ظاهر للطلب وللبيع المباشر الذي يبقى
         *  منه مبلغ (س4 29/12/2026: الدين الجديد يلزمه اسم)؛ مخفي تحت
         *  «إظهار المزيد» للبيع المباشر المدفوع كاملاً؛ وفي وضع التعديل
         *  ظاهر دائمًا (P-60 وضع التعديل: «اسم العميل» متاح قبل التسليم
         *  وبعده — تحديث R-17 بلا أثر مالي). */}
        {mode === "edit" || isFuture || showMore || moneyChoice !== "full" || nameError !== null ? (
          <NameField
            label={t("f.customer")}
            value={customerName}
            testId="manage-sale-customer"
            error={nameError}
            onTextChange={text => {
              setCustomerName(text);
              if (nameError !== null) setNameError(null);
            }}
            suggestions={nameSuggestions}
          />
        ) : null}

        {/* 6. سؤال الفلوس حسب التاريخ (ليس في وضع التعديل). */}
        {mode !== "edit" ? (
          <>
            <ChoiceGroup<MoneyChoice>
              label={isFuture ? t("f.prepayment_q") : t("t.collected_now")}
              value={moneyChoice}
              onChange={choice => {
                if (choice === "full" && !hasPrice) return;
                setUserMoneyChoice(choice);
              }}
              testId="manage-sale-money"
              options={[
                ...(hasPrice
                  ? [
                      {
                        value: "full" as const,
                        label: t("f.prepayment_full"),
                        testId: "manage-sale-money-full",
                      },
                    ]
                  : []),
                { value: "part" as const, label: t("f.prepayment_part"), testId: "manage-sale-money-part" },
                { value: "none" as const, label: t("f.no"), testId: "manage-sale-money-none" },
              ]}
            />
            {moneyChoice !== "none" ? (
              <>
                {moneyChoice === "part" ? (
                  /* G1 (أمر المالك — الدفعة الأخيرة): حقل مبلغ «جزء» ينفتح جاهزًا
                   * للكتابة لحاله — نمط باقي النماذج (autoFocus). */
                  <AmountField
                    label={t("f.amount")}
                    value={partText}
                    autoFocus
                    testId="manage-sale-part"
                    onTextChange={setPartText}
                  />
                ) : null}
                {twoBoxes && mode !== "recon" ? (
                  <BoxPicker value={box} onChange={setBox} testId="manage-sale-box" />
                ) : null}
                {isFuture ? (
                  <DateLine
                    value={paymentDate}
                    onChange={setPaymentDate}
                    max={today}
                    testId="manage-sale-payment-date"
                  />
                ) : null}
              </>
            ) : null}
          </>
        ) : null}

        {/* 8. «إظهار المزيد» — التوصيل والتتبع وتاريخ التسجيل والملاحظة (والاسم إن كان مخفيًا). */}
        {mode !== "recon" ? (
          <div className="micro-manage-field">
            <button
              type="button"
              className="micro-manage-link"
              onClick={() => setShowMore(!showMore)}
              data-testid="manage-sale-show-more"
            >
              {t("a.show_more")}
            </button>
            {showMore ? (
              <div className="micro-manage-picker">
                {mode !== "edit" ? (
                  <>
                    <AmountField
                      label={t("f.sale_delivery")}
                      value={deliveryText}
                      testId="manage-sale-delivery"
                      onTextChange={setDeliveryText}
                    />
                    <SourcePicker
                      twoBoxes={twoBoxes}
                      personal={deliveryPersonal}
                      onPersonalChange={setDeliveryPersonal}
                      source={deliverySource}
                      onSourceChange={setDeliverySource}
                      testId="manage-sale-delivery-source"
                    />
                    <label className="micro-manage-check">
                      <input
                        type="checkbox"
                        checked={trackToggle}
                        onChange={event => {
                          setTrackTouched(true);
                          setTrackToggle(event.target.checked);
                        }}
                      />
                      <span>{t("f.track")}</span>
                    </label>
                    <DateLine
                      value={registeredText}
                      onChange={setRegisteredText}
                      max={today}
                      testId="manage-sale-registered"
                    />
                  </>
                ) : (
                  <DateLine
                    value={registeredText}
                    onChange={setRegisteredText}
                    max={today}
                    testId="manage-sale-registered"
                  />
                )}
                <div className="micro-manage-field">
                  <label className="micro-manage-field__label" htmlFor="manage-sale-title">
                    {t("f.title")}
                  </label>
                  <input
                    id="manage-sale-title"
                    data-testid="manage-sale-title"
                    type="text"
                    value={titleInput}
                    onChange={event => setTitleInput(event.target.value)}
                    className="micro-manage-field__input"
                  />
                </div>
                <div className="micro-manage-field">
                  <label className="micro-manage-field__label" htmlFor="manage-sale-note">
                    {t("f.note")}
                  </label>
                  <input
                    id="manage-sale-note"
                    data-testid="manage-sale-note"
                    type="text"
                    value={noteText}
                    onChange={event => setNoteText(event.target.value)}
                    className="micro-manage-field__input"
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {fieldError !== null && fieldError !== t("E-NO-LINES") && fieldError !== t("E-QTY") ? (
          <p className="micro-manage-field__error" role="alert">
            {fieldError}
          </p>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        {mode === "edit" ? (
          <Button action="commit" block loading={busy} onClick={() => void onSave(false)}>
            {t("a.save")}
          </Button>
        ) : mode === "recon" ? (
          <Button action="commit" block loading={busy} onClick={() => void onSave(true)}>
            {t("a.deliver_now")}
          </Button>
        ) : isFuture ? (
          <Button action="commit" block loading={busy} onClick={() => void onSave(false)}>
            {t("a.save")}
          </Button>
        ) : (
          <>
            <Button action="commit" block loading={busy} onClick={() => void onSave(true)}>
              {t("a.deliver_now")}
            </Button>
            <Button action="secondary" block loading={busy} onClick={() => void onSave(false)}>
              {t("a.save_only")}
            </Button>
          </>
        )}
        <Button action="quiet" block onClick={() => navigate(backTo)}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
