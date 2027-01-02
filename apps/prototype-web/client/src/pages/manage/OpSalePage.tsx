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
 * بمفتاح تكرارها (R-25/T56).
 *
 * أمر أساس القالب 2/1/2027 (البند 6): النموذج يقف على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه (تعديل ← sale-update، تسليم
 * ← sale-deliver، «حفظ فقط» ← سلسلة الأثر بالخطوات نفسها التي ستُرسل)،
 * وحقيقة الشبكة من useManageSave، و«شارك الملخص» الخطوة التالية بعد الحفظ
 * (البند 8). الزر الرئيسي واحد، و«حفظ فقط» فعل ثانوي بلا كبسة إضافية.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Minus, Plus } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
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
  saleRemainingDetail,
} from "@/application/manage/presentation";
import { CHAIN_CREATED_SALE, type ManageEffect, type ManageEffectStep } from "@/application/manage/api";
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
/** خانة يقف بجانبها خطأ الفحص قبل الإرسال (أو سطر عام تحت الحقول). */
type FieldSlot = "lines" | "price" | "part" | "delivery";
type MoneyChoice = "full" | "part" | "none";

/** نية الحفظ كما ضُغطت: تسليم أو حفظ فقط، وقرار الباقي من شاشة النقص. */
interface SaveIntent {
  deliver: boolean;
  shortfall?: "write_off";
}

/** نتيجة سلسلة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type SaleSaveResult =
  | { kind: "edit" }
  | { kind: "delivered"; saleId: string; overpayKeptText: string | null }
  | { kind: "created"; saleId: string; requestIds: string[] }
  | { kind: "incomplete" };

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
  const [draft, setDraft] = useState<SaleDraftResponse | null>(null);
  /* أخطاء الفحص قبل الإرسال (حقول ناقصة) بجانب خانتها؛ أما رفض الخادم
   * وحقيقة الشبكة فمن القالب المشترك (useManageForm). */
  const [fieldError, setFieldError] = useState<{ text: string; field: FieldSlot } | null>(null);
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
  /* نفس اشتقاقات ما بعد الإرجاعات الشرطية، هنا قبلها لأن جسم الحفظ والأثر
   * (خطافات) تُبنى قبل أي إرجاع. */
  const earlyEditLocked =
    mode === "edit" &&
    (editDetails?.sale.status === "delivered" ||
      editDetails?.sale.status === "delivered_unpaid" ||
      editDetails?.sale.status === "completed" ||
      editDetails?.sale.status === "cancelled");
  const earlyTwoBoxes = flags?.twoBoxes ?? false;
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
  const dirty = useFormDirty(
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
  );
  useBeforeUnloadGuard(dirty);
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

  /* ── أمر أساس القالب (البند 6): أجسام الحفظ كما تُرسل حرفياً — بنّاء
   * واحد لكل طلب يستعمله الإرسال وطلب الأثر معاً، فلا يختلف الأثر عن
   * المحفوظ. نية الضغطة (تسليم/حفظ فقط/قرار الباقي) تُقرأ وقت الإرسال. ── */
  const intent = useRef<SaveIntent>({ deliver: false });
  const editBody = useCallback((): Record<string, unknown> | null => {
    if (apiLines === null || editSaleId === null) return null;
    return {
      saleId: editSaleId,
      customerName: customerName.trim().length === 0 ? null : customerName.trim(),
      /* ق2: العنوان دائم الإرسال في التعديل — والفراغ يمسحه (R-17). */
      title: titleInput.trim().length === 0 ? null : titleInput.trim(),
      ...(registeredText.length === 0 ? {} : { registeredOn: registeredText }),
      note: noteText.trim().length === 0 ? null : noteText.trim(),
      ...(earlyEditLocked
        ? {}
        : {
            plannedDeliveryOn: plannedDate,
            ...(earlyHasPrice
              ? { finalPriceFils: earlyEffectivePriceFils ?? undefined }
              : { finalPriceFils: null }),
            lines: apiLines,
          }),
    };
  }, [
    apiLines,
    editSaleId,
    customerName,
    titleInput,
    registeredText,
    noteText,
    earlyEditLocked,
    plannedDate,
    earlyHasPrice,
    earlyEffectivePriceFils,
  ]);
  const deliverBody = useCallback((): Record<string, unknown> | null => {
    if (apiLines === null || apiLines.length === 0) return null;
    const partFilsNow = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
    /* «جزء» بلا مبلغ صالح: حقل إلزامي ناقص — لا جسم ولا أثر. */
    if (moneyChoice === "part" && partFilsNow === null) return null;
    const collectFils =
      moneyChoice === "full" ? earlyEffectivePriceFils : moneyChoice === "part" ? partFilsNow : null;
    const deliveryFilsNow = deliveryText.length > 0 ? parseJodInputToFils(deliveryText) : null;
    return {
      requestId: requestIds.current.sale,
      lines: apiLines,
      plannedDeliveryOn: plannedDate,
      ...(earlyHasPrice ? { finalPriceFils: earlyEffectivePriceFils ?? undefined } : {}),
      ...(customerName.trim().length === 0 ? {} : { customerName: customerName.trim() }),
      ...(titleInput.trim().length === 0 ? {} : { title: titleInput.trim() }),
      /* ق3 (27/12/2026): «حفظ وتم التسليم» يرسل tracked: false ما لم يختر
       * المستخدم غير ذلك — البيع الفوري المسلَّم لا يدخل «الطلبات». */
      ...(trackTouched ? { tracked: trackToggle } : { tracked: false }),
      ...(registeredText.length > 0 ? { registeredOn: registeredText } : {}),
      ...(noteText.trim().length > 0 ? { note: noteText.trim() } : {}),
      ...(collectFils !== null && collectFils > 0
        ? {
            collection: {
              amountFils: collectFils,
              box,
              ...(intent.current.shortfall === undefined ? {} : { shortfall: intent.current.shortfall }),
            },
          }
        : {}),
      ...(deliveryFilsNow !== null && deliveryFilsNow > 0
        ? {
            deliveryCost: {
              amountFils: deliveryFilsNow,
              source: resolveSource({
                twoBoxes: earlyTwoBoxes,
                personal: deliveryPersonal,
                source: deliverySource,
              }),
            },
          }
        : {}),
    };
  }, [
    apiLines,
    moneyChoice,
    partText,
    earlyEffectivePriceFils,
    deliveryText,
    customerName,
    titleInput,
    trackTouched,
    trackToggle,
    registeredText,
    noteText,
    box,
    earlyTwoBoxes,
    deliveryPersonal,
    deliverySource,
    plannedDate,
    earlyHasPrice,
    requestIds,
  ]);
  const createBody = useCallback((): Record<string, unknown> | null => {
    if (apiLines === null || apiLines.length === 0) return null;
    return {
      requestId: requestIds.current.sale,
      lines: apiLines,
      plannedDeliveryOn: plannedDate,
      ...(earlyHasPrice ? { finalPriceFils: earlyEffectivePriceFils ?? undefined } : {}),
      ...(customerName.trim().length === 0 ? {} : { customerName: customerName.trim() }),
      ...(titleInput.trim().length === 0 ? {} : { title: titleInput.trim() }),
      /* #28 (المرحلة 2-أ): tracked يُرسل إذا لمس المستخدم المفتاح لا بمجرد
       * فتح اللوحة. */
      ...(trackTouched ? { tracked: trackToggle } : {}),
      ...(registeredText.length > 0 ? { registeredOn: registeredText } : {}),
      ...(noteText.trim().length > 0 ? { note: noteText.trim() } : {}),
    };
  }, [
    apiLines,
    requestIds,
    plannedDate,
    earlyHasPrice,
    earlyEffectivePriceFils,
    customerName,
    titleInput,
    trackTouched,
    trackToggle,
    registeredText,
    noteText,
  ]);
  const prepaymentStep = useCallback(
    (saleId: string): Record<string, unknown> => {
      const partFils = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
      const prepayFils = moneyChoice === "full" ? earlyEffectivePriceFils : partFils;
      return {
        requestId: requestIds.current.money,
        saleId,
        amountFils: prepayFils,
        box,
        ...(earlyIsFuture && paymentDate.length > 0 ? { effectiveOn: paymentDate } : {}),
      };
    },
    [moneyChoice, partText, earlyEffectivePriceFils, requestIds, box, earlyIsFuture, paymentDate],
  );
  const deliveryCostStep = useCallback(
    (saleId: string): Record<string, unknown> => ({
      requestId: requestIds.current.delivery,
      saleId,
      amountFils: parseJodInputToFils(deliveryText),
      source: resolveSource({ twoBoxes: earlyTwoBoxes, personal: deliveryPersonal, source: deliverySource }),
    }),
    [requestIds, deliveryText, earlyTwoBoxes, deliveryPersonal, deliverySource],
  );
  /* هل خطوة المال (دفعة مقدمة) ستُرسل في سلسلة «حفظ فقط»؟ */
  const prepaymentDue =
    moneyChoice !== "none" &&
    (moneyChoice === "full" ? earlyHasPrice : parseJodInputToFils(partText) !== null) &&
    (moneyChoice === "full" ? earlyEffectivePriceFils : parseJodInputToFils(partText)) !== null &&
    (moneyChoice === "full" ? earlyEffectivePriceFils : parseJodInputToFils(partText))! > 0;
  const deliveryCostDue =
    deliveryText.length > 0 &&
    parseJodInputToFils(deliveryText) !== null &&
    parseJodInputToFils(deliveryText)! > 0;
  /* الزر الرئيسي في هذا الوضع: تعديل ← حفظ؛ مطابقة أو بيع اليوم ← «حفظ وتم
   * التسليم»؛ الطلب المستقبلي ← «حفظ» (سلسلة). */
  const mainDelivers = mode !== "edit" && (mode === "recon" || !earlyIsFuture);
  const input = useCallback((): Record<string, unknown> | null => {
    if (mode === "edit") return editBody();
    return mainDelivers ? deliverBody() : createBody();
  }, [mode, mainDelivers, editBody, deliverBody, createBody]);
  /* أثر «حفظ فقط»: الخطوات نفسها التي سترسلها السلسلة، بالترتيب نفسه،
   * و«$created» يعود بالطلب الذي تنشئه الخطوة الأولى. */
  const chain = useCallback(
    (body: Record<string, unknown>): ManageEffectStep[] | null => {
      const steps: ManageEffectStep[] = [{ kind: "sale-create", body }];
      if (prepaymentDue) steps.push({ kind: "prepayment", body: prepaymentStep(CHAIN_CREATED_SALE) });
      if (deliveryCostDue)
        steps.push({ kind: "sale-delivery-cost", body: deliveryCostStep(CHAIN_CREATED_SALE) });
      return steps;
    },
    [prepaymentDue, deliveryCostDue, prepaymentStep, deliveryCostStep],
  );
  /* الإرسال: سلسلة الطلبات الحقيقية كلٌ بمفتاح تكراره. فشل خطوة بعد
   * الإنشاء ينقل لصفحة الطلب المحفوظ (#46) ويعود «غير مكتمل» لا خطأ. */
  const send = useCallback(
    async (_body: Record<string, unknown>): Promise<SaleSaveResult> => {
      const current = intent.current;
      if (mode === "edit") {
        const body = editBody();
        if (body === null) throw new Error("E-NO-LINES");
        await updateSaleFields(body as never);
        return { kind: "edit" };
      }
      if (current.deliver) {
        const body = deliverBody();
        if (body === null) throw new Error("E-NO-LINES");
        const outcome = await saveDeliveredSale(body as never);
        /* P-72: زيادة محصَّلة على متبقي الطلب — من نتيجة الفعل. */
        if (outcome.result.messages?.includes("S-OVERPAY-KEPT") === true) {
          return {
            kind: "delivered",
            saleId: outcome.result.saleId,
            overpayKeptText: outcome.result.overpayKeptText ?? "",
          };
        }
        return { kind: "delivered", saleId: outcome.result.saleId, overpayKeptText: null };
      }
      const body = createBody();
      if (body === null) throw new Error("E-NO-LINES");
      const created = await createSale(body as never);
      const saleId = String(created.result.data?.saleId ?? "");
      if (saleId.length === 0) throw new Error("no sale id");
      createdSaleId.current = saleId;
      /* أمر «تم الحفظ» مع «تراجع» (ت3): معرّفات طلبات هذا الحفظ — تُرسل مع
       * «تراجع» فيطابقها السيرفر مع حجوزات manage_v2_idempotency. */
      const saveRequestIds: string[] = [requestIds.current.sale];
      /* #46: الخطوة الجارية بعد الإنشاء — تُضبط قبل كل طلب لاحق. */
      let stepAfterCreation: "prepayment" | "delivery-cost" | null = null;
      try {
        if (prepaymentDue) {
          stepAfterCreation = "prepayment";
          await recordPrepayment(prepaymentStep(saleId) as never);
          saveRequestIds.push(requestIds.current.money);
        }
        stepAfterCreation = null;
        if (deliveryCostDue) {
          stepAfterCreation = "delivery-cost";
          await addSaleDeliveryCost(deliveryCostStep(saleId) as never);
          saveRequestIds.push(requestIds.current.delivery);
        }
        stepAfterCreation = null;
      } catch (error) {
        /* س4: رفض الاسم قراره بعد كل الكتابات → الحقل والرسالة عنده (القالب). */
        if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") throw error;
        if (stepAfterCreation !== null) {
          /* #46: الخطوة بعد الإنشاء فشلت — صفحة الطلب المحفوظ بالنص المعتمد
           * وسبب الخطأ، والخطوة تُكمل من هناك. */
          const reason = isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error);
          navigate(
            `/manage/sale/${saleId}?incomplete=${stepAfterCreation}&error=${encodeURIComponent(reason)}`,
          );
          return { kind: "incomplete" };
        }
        throw error;
      }
      return { kind: "created", saleId, requestIds: saveRequestIds };
    },
    [
      mode,
      editBody,
      deliverBody,
      createBody,
      prepaymentDue,
      deliveryCostDue,
      prepaymentStep,
      deliveryCostStep,
      requestIds,
      navigate,
    ],
  );
  /* أثر آخر رسم (الخادم) لجملة «ماذا تغيّر» بعد الحفظ — يُقرأ وقت النجاح. */
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const form = useManageForm<SaleSaveResult>({
    kind: mode === "edit" ? "sale-update" : mainDelivers ? "sale-deliver" : "sale-create",
    input,
    ...(mainDelivers || mode === "edit" ? {} : { chain }),
    send,
    onSaved: result => {
      const target = reconMode ? reconBackTo : backTo;
      if (result.kind === "incomplete") return;
      if (result.kind === "edit") {
        /* أمر «تم الحفظ» مع «تراجع» (ت2): تعديل الطلب «تم الحفظ» وحدها،
         * والخطوة التالية (ف10) هي صفحة الطلب نفسها. */
        announceSave({ text: "saved", target: `/manage/sale/${editSaleId}` });
        navigate(`/manage/sale/${editSaleId}`);
        return;
      }
      /* البند 8: الخطوة التالية بعد حفظ البيع «شارك الملخص» (موجودة اليوم
       * في صفحة الطلب، و?share=1 يفتح ورقتها مباشرة). */
      const shareTo = `/manage/sale/${result.saleId}?share=1`;
      if (result.kind === "delivered") {
        const undo = { type: "sale" as const, saleId: result.saleId, requestIds: [requestIds.current.sale] };
        if (result.overpayKeptText !== null) {
          setOverpayText(result.overpayKeptText);
          setOverpayNotice({ text: "delivered", undo, target, silent: reconMode });
          setStep("overpaid");
          return;
        }
        /* أمر «تم الحفظ» مع «تراجع» (ت2/ت3): «تم التسليم» مع «تراجع» عن
         * البيع كاملًا؛ وف9: معها الباقي أو الربح. */
        const remainingDetail = saleRemainingDetail(rawEffectRef.current);
        const profitText = draft?.expectedProfitText ?? null;
        announceSave({
          text: "delivered",
          undo,
          target,
          silent: reconMode,
          /* ف9: مع «تم التسليم» الباقي، فإن لم يبق شيء فربح هذا البيع. */
          ...(remainingDetail !== null && remainingDetail !== t("fx.remaining_none")
            ? { detail: remainingDetail }
            : profitText !== null && profitText.length > 0
              ? { detail: fill("s.profit_now", { amount: profitText }) }
              : {}),
          next: { label: t("w.share_summary"), to: shareTo },
        });
        navigate(target);
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2/ت3): «تم الحفظ» مع «تراجع» عن البيع
       * كاملًا — والشاشة ترسل معرّفات طلباتها (حتى 3) فيطابقها السيرفر. */
      announceSave({
        text: "saved",
        undo: { type: "sale", saleId: result.saleId, requestIds: result.requestIds },
        target,
        silent: reconMode,
        next: { label: t("w.share_summary"), to: shareTo },
      });
      navigate(target);
    },
  });
  rawEffectRef.current = form.rawEffect;
  const busy = form.saveState.status === "saving" || form.saveState.status === "checking";
  /* رفض الاسم (س4) يصل من أي شاشة (النقص) — الحقل ظاهر على النموذج. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    if (manageErrorCode(form.saveState.error) === "E-NAME-REQUIRED-FOR-DEBT") setStep("form");
  }, [form.saveState.status, form.saveState.error]);
  /* رفض تعديل الطلب: طلب غريب/محذوف — فراغ صادق كالقراءة. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    if (manageErrorCode(form.saveState.error) === "not_found") setPhase("missing");
  }, [form.saveState.status, form.saveState.error]);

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

  const twoBoxes = earlyTwoBoxes;
  const isFuture = earlyIsFuture;
  const editLocked = earlyEditLocked;
  const editState = editDetails?.sale.status ?? "";
  const cancelled = mode === "edit" && editState === "cancelled";
  const effectivePriceFils = earlyEffectivePriceFils;
  const hasPrice = earlyHasPrice;

  /* بعد التسليم: البنود للقراءة — الكبسة تعرض E-LINES-LOCKED. */
  function onLockedLineTap(): void {
    setFieldError({ text: t("E-LINES-LOCKED"), field: "lines" });
  }

  /* فحص قبل الإرسال (الخادم يعيد التحقق من كل شيء): الخطأ بجانب خانته.
   * الاسم اختياري للطلب المستقبلي (ق1 27/12/2026) ويلزم التسليم الذي يبقى
   * منه مبلغ (س4 29/12/2026). */
  function precheck(deliver: boolean, shortfall: "write_off" | undefined): boolean {
    if (apiLines === null || apiLines.length === 0) {
      setFieldError({ text: apiLines === null ? t("E-QTY") : t("E-NO-LINES"), field: "lines" });
      return false;
    }
    if (deliver && !hasPrice) {
      setFieldError({ text: t("E-PRICE-REQUIRED"), field: "price" });
      return false;
    }
    if (moneyChoice === "part" && (partText.length === 0 || parseJodInputToFils(partText) === null)) {
      setFieldError({ text: t("E-AMOUNT"), field: "part" });
      return false;
    }
    /* #28 (المرحلة 2-أ): مبلغ توصيل غير صالح = E-AMOUNT ووقف الحفظ قبل
     * أي إنشاء — لا طلب ولا حركة. */
    if (deliveryText.length > 0 && parseJodInputToFils(deliveryText) === null) {
      setFieldError({ text: t("E-AMOUNT"), field: "delivery" });
      return false;
    }
    /* س4: بقي مبلغ بلا اسم → «أدخل الاسم» عند الحقل بلا إرسال وكل ما كُتب
     * باقٍ («لن يُحصَّل» للباقي لا يترك ديناً فلا اسم مطلوباً). */
    if (deliver && shortfall !== "write_off") {
      const partFilsPre = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
      const debtRemains =
        hasPrice &&
        (moneyChoice === "none" ||
          (moneyChoice === "part" && partFilsPre !== null && partFilsPre < (effectivePriceFils ?? 0)));
      if (debtRemains && customerName.trim().length === 0) {
        setNameError(t("E-NAME-REQUIRED"));
        setStep("form");
        return false;
      }
    }
    return true;
  }

  /** الحفظ — فحص، ثم توجيه شاشة النقص إن لزم، ثم إرسال واحد بالقالب. */
  function startSave(next: SaveIntent & { fromShortfall?: boolean }): void {
    if (!precheck(next.deliver, next.shortfall)) return;
    /* M5.9 (P-71 من P-60): تحصيل فوري جزئي على خط البقية الجديد — سؤال
     * «يبقى مستحقاً/لن يُحصَّل» قبل التسجيل، والمتبقي رقم خادمي من قراءة
     * المسودة (لا طرح في الواجهة). */
    if (
      next.fromShortfall !== true &&
      next.deliver &&
      next.shortfall === undefined &&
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
    setFieldError(null);
    setNameError(null);
    intent.current = {
      deliver: next.deliver,
      ...(next.shortfall === undefined ? {} : { shortfall: next.shortfall }),
    };
    void form.submit();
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

  /* ── P-71: تحصيل أقل من المتبقي (قبل التسجيل؛ خط البقية الجديد). ──
   * شاشة قرار بفعلين (يبقى ديناً / لن يُحصَّل)؛ وحقيقة الشبكة نصوصها من
   * الكتالوج كما في القالب، وحين يجهض الحفظ لا يُعاد التسجيل. */
  if (step === "shortfall") {
    const unconfirmed = form.saveState.status === "unconfirmed";
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("f.prepayment_part")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-sale-shortfall">
            {t("d.short_remaining").replace("{amount}", draft?.remainingAfterCollectText ?? "")}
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
              <Button
                action="commit"
                block
                loading={busy}
                onClick={() => startSave({ deliver: true, fromShortfall: true })}
              >
                {t("f.short_remain")}
              </Button>
              <Button
                action="secondary"
                block
                loading={busy}
                onClick={() => startSave({ deliver: true, shortfall: "write_off", fromShortfall: true })}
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

  /* ── P-60: النموذج على القالب المشترك. ── */
  /* اسم العميل ظاهر للطلب وللبيع المباشر الذي يبقى منه مبلغ (س4 29/12/2026)،
   * وفي وضع التعديل دائمًا (P-60: «اسم العميل» متاح قبل التسليم وبعده —
   * تحديث R-17 بلا أثر مالي)، وعند خطئه؛ وإلا فهو حقل نادر تحت «إظهار
   * المزيد» مع توصيل البيع المدفوع كاملًا. */
  const serverNameError = form.fieldError("name");
  const nameVisible =
    mode === "edit" ||
    isFuture ||
    moneyChoice !== "full" ||
    nameError !== null ||
    serverNameError !== undefined;
  const serverFieldError =
    form.fieldError("amount") ??
    form.fieldError("date") ??
    form.fieldError("box") ??
    form.fieldError("category");
  /* خطأ الفحص بجانب خانته؛ ورفض الخادم الذي لا يخص خانة معروفة سطر عام تحت
   * الحقول (إلا «لا بنود»/«كمية» فبجانب البنود). */
  const beside = (slot: FieldSlot): string | undefined =>
    fieldError !== null && fieldError.field === slot ? fieldError.text : undefined;
  const linesError =
    beside("lines") ??
    (serverFieldError === t("E-NO-LINES") || serverFieldError === t("E-QTY") ? serverFieldError : undefined);
  const generalError =
    serverFieldError !== undefined &&
    serverFieldError !== t("E-NO-LINES") &&
    serverFieldError !== t("E-QTY")
      ? serverFieldError
      : null;
  /* حقل الاسم (C-05) — ظاهر حيث يلزم، وإلا أول الحقول النادرة. */
  const nameField = (
    <NameField
      label={t("f.customer")}
      value={customerName}
      testId="manage-sale-customer"
      error={nameError ?? serverNameError}
      onTextChange={text => {
        setCustomerName(text);
        if (nameError !== null) setNameError(null);
      }}
      suggestions={nameSuggestions}
    />
  );
  /* 8. «إظهار المزيد» (على القالب): التوصيل والتتبع وتاريخ التسجيل والعنوان
   * والملاحظة (والاسم إن كان مخفياً). #28: الإرسال بالقيمة المكتوبة لا
   * بشرط فتح اللوحة. */
  const moreFields = (
    <div className="micro-manage-picker">
      {mode !== "edit" ? (
        <>
          <AmountField
            label={t("f.sale_delivery")}
            value={deliveryText}
            error={beside("delivery")}
            testId="manage-sale-delivery"
            onTextChange={text => {
              setDeliveryText(text);
              if (fieldError !== null) setFieldError(null);
            }}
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
      {!nameVisible ? nameField : null}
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
  );
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("op.sale")}
      question={t(mode === "edit" ? "q.sale_edit" : "q.sale")}
      mainLabel={
        mode === "edit" ? t("a.save") : mode === "recon" || !isFuture ? t("a.deliver_now") : t("a.save")
      }
      onMain={() => startSave({ deliver: mode !== "edit" && (mode === "recon" || !isFuture) })}
      secondary={
        mode === "new" && !isFuture
          ? {
              label: t("a.save_only"),
              onSecondary: () => startSave({ deliver: false }),
              testId: "manage-sale-save-only",
            }
          : undefined
      }
      more={mode !== "recon" ? moreFields : undefined}
      moreTestId="manage-sale-show-more"
      dirty={dirty}
      onBack={() => navigate(backTo)}
      testId="manage-sale-form"
    >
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
                        الرقم بتفتح لوحة أرقام بكسور حتى 3 منازل» — حقل
                        إدخال مباشر بين زرّي ± (تحرير مدخل، لا حساب). */}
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
                               العربية-الهندية والفواصل فوراً عند الكتابة. */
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
        {linesError !== undefined ? (
          <p className="micro-manage-field__error" role="alert">
            {linesError}
          </p>
        ) : null}
      </div>

      {/* 3. السعر النهائي (C-01) — تعبئة تلقائية §3.5 + الربح المتوقع §8. */}
      {mode !== "edit" || !editLocked ? (
        <>
          <AmountField
            label={t("f.final_price")}
            value={priceText}
            error={beside("price")}
            testId="manage-sale-final-price"
            onTextChange={text => {
              setPriceText(text);
              setPriceTouched(true);
              setFieldError(null);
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

      {/* 5. اسم العميل (C-05) — ظاهر حيث يلزم، وإلا تحت «إظهار المزيد». */}
      {nameVisible ? nameField : null}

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
                   للكتابة لحاله — نمط باقي النماذج (autoFocus). */
                <AmountField
                  label={t("f.amount")}
                  value={partText}
                  autoFocus
                  error={beside("part")}
                  testId="manage-sale-part"
                  onTextChange={text => {
                    setPartText(text);
                    if (fieldError !== null) setFieldError(null);
                  }}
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

      {generalError !== null ? (
        <p className="micro-manage-field__error" role="alert">
          {generalError}
        </p>
      ) : null}
    </ManageFormFrame>
  );
}
