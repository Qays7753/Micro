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
 * للإرسال فقط. سلسلة الحفظ: OP-SALE-CREATE ثم OP-DELIVER بتحصيله الفوري
 * (اليوم/قبل) أو OP-PREPAYMENT (طلب/حفظ فقط) ثم OP-SALE-DELIVERY-COST
 * إن وُجد توصيل — كل كتابة بمفتاح تكرارها (R-25/T55). انقطاع الشبكة =
 * E-OFFLINE ولا يُحفظ شيء (T56).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Minus, Plus } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import {
  BoxPicker,
  ChoiceGroup,
  DateLine,
  SourcePicker,
  resolveSource,
  type BoxKind,
} from "@/components/manage/opFormParts";
import { t } from "@/application/manage/strings";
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
  createSale,
  deliverSale,
  fetchLineSuggestions,
  fetchManageFigures,
  fetchManageProducts,
  fetchSaleDetails,
  fetchSaleDraft,
  isNetworkFailure,
  recordPrepayment,
  updateSaleFields,
  type LineSuggestionsResponse,
  type ManageFiguresResponse,
  type SaleDetailsResponse,
  type SaleDraftResponse,
} from "@/application/manage/api";

/** مسودة بند في النموذج — نصوص المستخدم الخام + هوية البند. */
interface LineDraft {
  key: string;
  productId: string | null;
  description: string;
  quantityText: string;
  unitPriceText: string;
  unitLabel: string | null;
  /** مكونات معدَّلة لهذا الطلب فقط (§3.5) — null = لم تُعدَّل بعد. */
  editedComponents: Array<{ name: string; costText: string }> | null;
}

type Step = "form" | "picker" | "line";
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
  const [moneyChoice, setMoneyChoice] = useState<MoneyChoice>(reconMode ? "full" : "none");
  const [partText, setPartText] = useState("");
  const [box, setBox] = useState<BoxKind>(reconBox);
  const [paymentDate, setPaymentDate] = useState("");
  const [deliveryText, setDeliveryText] = useState("");
  const [deliveryPersonal, setDeliveryPersonal] = useState(false);
  const [deliverySource, setDeliverySource] = useState<"cash" | "account" | "personal">("cash");
  const [trackToggle, setTrackToggle] = useState(false);
  const [registeredText, setRegisteredText] = useState("");
  const [noteText, setNoteText] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [draft, setDraft] = useState<SaleDraftResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* R-25/T55: مفتاح طلب ثابت لكل محاولة حفظ — إعادة المحاولة لا تكرر. */
  const requestIds = useRef({
    sale: globalThis.crypto?.randomUUID() ?? `sale-${Math.random()}`,
    money: globalThis.crypto?.randomUUID() ?? `money-${Math.random()}`,
    deliver: globalThis.crypto?.randomUUID() ?? `deliver-${Math.random()}`,
    delivery: globalThis.crypto?.randomUUID() ?? `dcost-${Math.random()}`,
  });

  /* ── التحميل: الأعلام + تفاصيل التعديل. ── */
  const load = useCallback(async () => {
    try {
      const figures: ManageFiguresResponse = await fetchManageFigures("month");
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
        setRegisteredText(details.sale.registeredOn);
        setNoteText(details.sale.note ?? "");
      }
      setPhase("ready");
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
  const editLocked =
    mode === "edit" && (editState === "delivered" || editState === "completed" || editState === "cancelled");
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
    /* إجباريات قبل الإرسال (الخادم يعيد التحقق من كل شيء). */
    if (isFuture && customerName.trim().length === 0) {
      setFieldError(t("E-NAME-REQUIRED"));
      return;
    }
    if (deliver && !hasPrice) {
      setFieldError(t("E-PRICE-REQUIRED"));
      return;
    }
    if (moneyChoice === "part" && (partText.length === 0 || parseJodInputToFils(partText) === null)) {
      setFieldError(t("E-AMOUNT"));
      return;
    }
    if (
      mode !== "edit" &&
      !isFuture &&
      customerName.trim().length === 0 &&
      moneyChoice !== "full" &&
      (deliver || moneyChoice === "part")
    ) {
      setFieldError(t("E-NAME-REQUIRED-FOR-DEBT"));
      return;
    }
    setBusy(true);
    setFieldError(null);
    setFormError(null);
    try {
      if (mode === "edit" && editSaleId !== null) {
        /* وضع التعديل: تحديث مباشر R-17 — الحقول المتاحة حسب الحالة. */
        await updateSaleFields({
          saleId: editSaleId,
          customerName: customerName.trim().length === 0 ? null : customerName.trim(),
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
        navigate(`/manage/sale/${editSaleId}`);
        return;
      }

      /* الإنشاء — البنود والسعر والتاريخ والاسم والتتبع والملاحظة. */
      const created = await createSale({
        requestId: requestIds.current.sale,
        lines: apiLines,
        plannedDeliveryOn: plannedDate,
        ...(hasPrice ? { finalPriceFils: effectivePriceFils ?? undefined } : {}),
        ...(customerName.trim().length === 0 ? {} : { customerName: customerName.trim() }),
        ...(showMore ? { tracked: trackToggle } : {}),
        ...(showMore && registeredText.length > 0 ? { registeredOn: registeredText } : {}),
        ...(showMore && noteText.trim().length > 0 ? { note: noteText.trim() } : {}),
      });
      const saleId = String(created.result.data?.saleId ?? "");
      if (saleId.length === 0) throw new Error("no sale id");

      /* المال: تحصيل فوري مع التسليم (حركة منفصلة في معاملة OP-DELIVER)
       * أو دفعة مقدمة OP-PREPAYMENT للطلب/«حفظ فقط». */
      const partFils = moneyChoice === "part" ? parseJodInputToFils(partText) : null;
      if (deliver) {
        if (moneyChoice !== "none" && hasPrice) {
          const fullFils = moneyChoice === "full" ? effectivePriceFils : partFils;
          if (fullFils !== null && fullFils > 0) {
            await deliverSale({
              requestId: requestIds.current.deliver,
              saleId,
              collection: { amountFils: fullFils, box },
            });
          } else {
            await deliverSale({ requestId: requestIds.current.deliver, saleId });
          }
        } else {
          await deliverSale({ requestId: requestIds.current.deliver, saleId });
        }
      } else if (moneyChoice !== "none" && (moneyChoice === "full" ? hasPrice : true)) {
        const prepayFils = moneyChoice === "full" ? effectivePriceFils : partFils;
        if (prepayFils !== null && prepayFils > 0) {
          await recordPrepayment({
            requestId: requestIds.current.money,
            saleId,
            amountFils: prepayFils,
            box,
            ...(isFuture && paymentDate.length > 0 ? { effectiveOn: paymentDate } : {}),
          });
        }
      }

      /* التوصيل إن وُجد (Q8) — من الصندوق أو المال الشخصي. */
      if (showMore && deliveryText.length > 0) {
        const deliveryFils = parseJodInputToFils(deliveryText);
        if (deliveryFils !== null && deliveryFils > 0) {
          await addSaleDeliveryCost({
            requestId: requestIds.current.delivery,
            saleId,
            amountFils: deliveryFils,
            source: resolveSource({ twoBoxes, personal: deliveryPersonal, source: deliverySource }),
          });
        }
      }
      navigate(reconMode ? "/manage/reconcile" : backTo);
    } catch (error) {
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
        onBack={() => setStep(lines.length > 0 ? "form" : "form")}
        canClose={lines.length > 0}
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
                      <span className="micro-manage-line__meta">{line.quantityText}</span>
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
        ) : (
          <p className="micro-manage-card__line">{`${t("f.final_price")}: ${priceText.length > 0 ? priceText : t("l.unknown_balance")}`}</p>
        )}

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

        {/* 5. اسم العميل (C-05) — ظاهر وإجباري للطلب؛ مخفي تحت «إظهار المزيد» للبيع المباشر. */}
        {mode !== "edit" && (isFuture || showMore || moneyChoice !== "full") ? (
          <div className="micro-manage-field">
            <label className="micro-manage-field__label" htmlFor="manage-sale-customer">
              {t("f.customer")}
            </label>
            <input
              id="manage-sale-customer"
              data-testid="manage-sale-customer"
              type="text"
              value={customerName}
              onChange={event => setCustomerName(event.target.value)}
              className="micro-manage-field__input"
            />
          </div>
        ) : null}

        {/* 6. سؤال الفلوس حسب التاريخ (ليس في وضع التعديل). */}
        {mode !== "edit" ? (
          <>
            <ChoiceGroup<MoneyChoice>
              label={isFuture ? t("f.prepayment_q") : t("t.collected_now")}
              value={moneyChoice}
              onChange={choice => {
                if (choice === "full" && !hasPrice) return;
                setMoneyChoice(choice);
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
                  <AmountField
                    label={t("f.amount")}
                    value={partText}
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
                        onChange={event => setTrackToggle(event.target.checked)}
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
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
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

/* ── P-61: لوحة اختيار البند ──────────────────────────────────────────── */

function LinePickerStep(props: { onPick: (line: LineDraft) => void; onBack: () => void; canClose: boolean }) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<LineSuggestionsResponse | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      fetchLineSuggestions(query)
        .then(response => {
          if (active) {
            setSuggestions(response);
            setOffline(false);
          }
        })
        .catch(() => {
          if (active) setOffline(true);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const trimmed = query.trim();

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.add_product")}</h1>
      <div className="micro-manage-sheet__body">
        <div className="micro-manage-field">
          <label className="micro-manage-field__label" htmlFor="manage-picker-search">
            {t("t.search")}
          </label>
          <input
            id="manage-picker-search"
            data-testid="manage-picker-search"
            type="text"
            autoFocus
            autoComplete="off"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="micro-manage-field__input"
          />
        </div>
        {offline ? (
          <Notice tone="error" role="alert">
            {t("E-OFFLINE")}
          </Notice>
        ) : null}
        <div className="micro-manage-picker">
          {/* المنتجات النشطة المطابقة (الأكثر استخداماً أولًا). */}
          {suggestions?.products.map(product => (
            <button
              key={product.productId}
              type="button"
              className="micro-manage-picker__row"
              data-testid={`manage-picker-product-${product.name}`}
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: product.productId,
                  description: product.name,
                  quantityText: "1",
                  unitPriceText: product.unitPriceText,
                  unitLabel: product.unitLabel,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{product.name}</span>
              <span className="micro-manage-line__meta">{`${product.unitPriceText} ${t("l.currency")}`}</span>
            </button>
          ))}
          {/* الأوصاف النصية السابقة المطابقة. */}
          {suggestions?.descriptions.map(item => (
            <button
              key={item.description}
              type="button"
              className="micro-manage-picker__row micro-manage-picker__row--muted"
              data-testid={`manage-picker-description-${item.description}`}
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: null,
                  description: item.description,
                  quantityText: "1",
                  unitPriceText: "",
                  unitLabel: null,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{item.description}</span>
              <span className="micro-manage-line__meta">{t("t.description")}</span>
            </button>
          ))}
          {/* النص غير المطابق تمامًا: صف «وصف نصي» جديد. */}
          {suggestions !== null && trimmed.length > 0 && !suggestions.exactMatch ? (
            <button
              type="button"
              className="micro-manage-picker__row micro-manage-picker__row--muted"
              data-testid="manage-picker-free-text"
              onClick={() =>
                props.onPick({
                  key: globalThis.crypto?.randomUUID() ?? `line-${Math.random()}`,
                  productId: null,
                  description: trimmed,
                  quantityText: "1",
                  unitPriceText: "",
                  unitLabel: null,
                  editedComponents: null,
                })
              }
            >
              <span className="micro-manage-line__desc">{trimmed}</span>
              <span className="micro-manage-line__meta">{t("t.description")}</span>
            </button>
          ) : null}
          {/* لا منتجات: تلميح دون زر — الإضافة من P-22 فقط. */}
          {suggestions !== null && suggestions.products.length === 0 && trimmed.length === 0 ? (
            <p className="micro-manage-card__line micro-manage-card__line--secondary">
              {t("e.empty_products")}
            </p>
          ) : null}
        </div>
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="quiet" block onClick={props.onBack}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}

/* ── P-62: تحرير البند ────────────────────────────────────────────────── */

function LineEditStep(props: {
  line: LineDraft;
  unitCostText: string | null;
  locked: boolean;
  onSave: (line: LineDraft) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const [description, setDescription] = useState(props.line.description);
  const [quantityText, setQuantityText] = useState(props.line.quantityText);
  const [priceText, setPriceText] = useState(props.line.unitPriceText);
  const [components, setComponents] = useState<Array<{ name: string; costText: string }>>(
    props.line.editedComponents ?? [],
  );
  const [componentsLoaded, setComponentsLoaded] = useState(props.line.editedComponents !== null);
  const [error, setError] = useState<string | null>(null);

  /* بند منتج لم تُعدَّل مكوناته بعد: مكونات المنتج الحالية نقطة الانطلاق. */
  useEffect(() => {
    if (props.line.productId === null || componentsLoaded) return;
    let active = true;
    fetchManageProducts()
      .then(response => {
        if (!active) return;
        const product = [...response.active, ...response.archived].find(
          item => item.productId === props.line.productId,
        );
        if (product !== undefined) {
          setComponents(
            product.components.map(component => ({
              name: component.name,
              costText: jodInputText(component.costFils),
            })),
          );
        }
        setComponentsLoaded(true);
      })
      .catch(() => {
        if (active) setComponentsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [props.line.productId, componentsLoaded]);

  const isProductLine = props.line.productId !== null;

  function save(): void {
    if (parseJodInputToFils(quantityText) === null || quantityText.length === 0) {
      setError(t("E-QTY"));
      return;
    }
    if (priceText.length > 0 && parseJodInputToFils(priceText) === null) {
      setError(t("E-AMOUNT"));
      return;
    }
    props.onSave({
      ...props.line,
      description: isProductLine ? props.line.description : description.trim(),
      quantityText,
      unitPriceText: priceText,
      ...(isProductLine ? { editedComponents: components } : {}),
    });
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.edit")}</h1>
      <div className="micro-manage-sheet__body">
        {/* تلميح INV-7: التعديل لهذا الطلب فقط (بند من منتجاتي بس). */}
        {isProductLine ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("l.line_only_this")}
          </p>
        ) : null}

        {/* الوصف: بند منتج = الاسم للقراءة؛ بند نصي = قابل للتعديل. */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label">
            {isProductLine ? t("t.description") : t("t.description")}
          </span>
          {isProductLine ? (
            <p className="micro-manage-card__line">{props.line.description}</p>
          ) : (
            <input
              data-testid="manage-line-description"
              type="text"
              value={description}
              onChange={event => setDescription(event.target.value)}
              className="micro-manage-field__input"
            />
          )}
        </div>

        {/* الكمية. */}
        <AmountField
          label={t("f.quantity")}
          value={quantityText}
          testId="manage-line-quantity"
          onTextChange={setQuantityText}
        />

        {/* سعر البيع للوحدة (C-01). */}
        <AmountField
          label={t("f.unit_price")}
          value={priceText}
          testId="manage-line-price"
          onTextChange={setPriceText}
        />

        {/* المكونات (بند منتج بس) + تكلفة الوحدة من الخادم. */}
        {isProductLine ? (
          <div className="micro-manage-field">
            <span className="micro-manage-field__label">{t("f.component_name")}</span>
            <div className="micro-manage-components">
              {components.map((component, index) => (
                <div key={index} className="micro-manage-component">
                  <input
                    data-testid={`manage-line-component-name-${index}`}
                    type="text"
                    value={component.name}
                    onChange={event =>
                      setComponents(
                        components.map((row, i) =>
                          i === index ? { ...row, name: event.target.value } : row,
                        ),
                      )
                    }
                    className="micro-manage-field__input"
                  />
                  <AmountField
                    label={t("f.component_cost")}
                    value={component.costText}
                    testId={`manage-line-component-cost-${index}`}
                    onTextChange={text =>
                      setComponents(
                        components.map((row, i) => (i === index ? { ...row, costText: text } : row)),
                      )
                    }
                  />
                  <Button
                    action="quiet"
                    onClick={() => setComponents(components.filter((_, i) => i !== index))}
                  >
                    {t("a.delete_line")}
                  </Button>
                </div>
              ))}
              <Button
                action="secondary"
                onClick={() => setComponents([...components, { name: "", costText: "" }])}
              >
                {t("a.add_component")}
              </Button>
            </div>
            <p
              className="micro-manage-card__line micro-manage-card__line--secondary"
              data-testid="manage-line-unit-cost"
            >
              {`${t("f.unit_cost")}: ${props.unitCostText ?? t("l.unit_cost_unknown")}`}
            </p>
          </div>
        ) : null}

        {error ? (
          <p className="micro-manage-field__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="commit" block onClick={save}>
          {t("a.save")}
        </Button>
        <Button action="secondary" block onClick={props.onDelete}>
          {t("a.delete_line")}
        </Button>
        <Button action="quiet" block onClick={props.onBack}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
