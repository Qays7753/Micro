/**
 * M5.9 (UX P-74 «المرتجع» + §5 OP-RETURN Q16): ورقة عمق من P-21/P-42.
 * المبلغ، وسؤال الرد إذا كان أكبر من المتبقي على العميل (المتبقي من
 * موديول القراءة بخط الطلب — إيجاد لا حساب)، وC-04 التاريخ.
 * T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import {
  fill,
  formatDateR21,
  jodInputText,
  manageErrorText,
  parseJodInputToFils,
} from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  isNetworkFailure,
  returnSale,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

type RefundChoice = "now" | "later";

export default function OpReturnPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const today = todayInAmman();
  const correctId = params.get("correct");
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  /* #12 (المرحلة 2-ج): التفاصيل تحمل ما خصه المرتجع الأصلي من المتبقي
   * (رقم خادمي) — يستثنى الأصل من شرط سؤال الرد في وضع التعديل. */
  const [correctOriginal, setCorrectOriginal] = useState<
    (OperationVersion & { returnedFromRemainderFils?: number | null }) | null
  >(null);
  const [amountText, setAmountText] = useState("");
  const [refund, setRefund] = useState<RefundChoice>("now");
  const [box, setBox] = useState<BoxKind>("cash");
  const [dateText, setDateText] = useState("");
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  /* M-29 (المرحلة 2-ج — القرار 12 المعتمد): تنبيه لا منع — مرتجع بتاريخ
   * قبل يوم تسليم الطلب الفعّال يسأل قبل الإرسال؛ «نعم، احفظ» يرسل بتاريخه
   * و«غيّر التاريخ» يعيد للنموذج بلا إرسال. الخادم يقبل التاريخ كما اليوم. */
  const [askBeforeDelivery, setAskBeforeDelivery] = useState(false);
  const [beforeDeliveryOn, setBeforeDeliveryOn] = useState<string | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `return-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty([amountText, refund, box, dateText, formResetToken], formResetToken);
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month");
      setFigures(data);
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      if (correctId === null) {
        /* #10 (المرحلة 2-أ): بلا أي قيمة من lastBoxKind في وضع التعديل —
         * الصندوق يأتي من inputs الحركة نفسها أدناه. */
        setBox(
          (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      }
      if (correctId !== null) {
        const operation = await fetchOperationDetails(correctId);
        setCorrectOriginal(operation);
        /* #37/#10 (المرحلة 2-أ): المبلغ وطريقة الرد وصندوقه والتاريخ من
         * inputs المحفوظة وحدها — طريقة الرد كما سُجلت (now بصندوقه أو
         * later) لا الافتراضي «رد فوري». */
        const inputs = operation.inputs;
        if (inputs !== null) {
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          } else if (operation.amountText !== null) {
            setAmountText(operation.amountText.replace(` ${t("l.currency")}`, ""));
          }
          const refundSaved = inputs.refund as { mode?: unknown; box?: unknown } | undefined;
          if (refundSaved !== null && typeof refundSaved === "object") {
            if (refundSaved.mode === "later") {
              setRefund("later");
            } else if (refundSaved.mode === "now") {
              setRefund("now");
              if (refundSaved.box === "cash" || refundSaved.box === "account") {
                setBox(refundSaved.box);
              }
            }
          }
          if (typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0) {
            setDateText(inputs.effectiveOn);
          } else {
            setDateText(operation.effectiveOn);
          }
        } else {
          if (operation.amountText !== null) {
            setAmountText(operation.amountText.replace(` ${t("l.currency")}`, ""));
          }
          setDateText(operation.effectiveOn);
        }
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
  }, [correctId]);
  useEffect(() => {
    void load();
  }, [load]);

  const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً، وnull قبل اكتمال المبلغ. */
  const input = useCallback((): Record<string, unknown> | null => {
    if (amountFils === null || amountFils <= 0) return null;
    /* §5: جواب الرد لازم دائمًا (now بصندوقه أو later). */
    const refundBody = refund === "now" ? { mode: "now", box } : { mode: "later" };
    const fields = {
      amountFils,
      refund: refundBody,
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
    };
    return correctId !== null
      ? { requestId: requestId.current, operationId: correctId, inputs: { saleId, ...fields } }
      : { requestId: requestId.current, saleId, ...fields };
  }, [amountFils, refund, box, dateText, correctId, saleId, requestId]);
  const form = useManageForm({
    kind: correctId !== null ? "correct" : "return",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/return",
      values: [amountText, refund, box, dateText],
      restore: values => {
        setAmountText(values[0] as typeof amountText);
        setRefund(values[1] as typeof refund);
        setBox(values[2] as typeof box);
        setDateText(values[3] as typeof dateText);
      },
    },
    input,
    send: body => (correctId !== null ? correctOperation(body as never) : returnSale(body as never)),
    /* أمر أساس القالب (البند 8): المرتجع يعكسه الخادم حقاً — «تم الحفظ»
     * مع «تراجع» (تعديل المرتجع نفسه «تم الحفظ» وحدها). */
    onSaved: outcome => {
      const saved = outcome as { result?: { operationId?: string } };
      announceSave({
        text: "saved",
        ...(correctId === null && saved.result?.operationId !== undefined
          ? { undo: { type: "operations" as const, operationIds: [saved.result.operationId] } }
          : {}),
        target: backTo(),
      });
      navigate(backTo());
    },
  });
  /* #30 (المرحلة 2-ج): رفض E-CORRECTION-BREAKS-BALANCES — P-80 بالمكوّن المشترك. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    const blocked = blockingOperationsOf(form.saveState.error);
    if (blocked !== null) setRefused(blocked);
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
  /* المتبقي على العميل: مجموع متبقي كل سطور sale_remainder للطلب (#2 —
   * كان يجد أول سطر فقط فبعد التراجع وإعادة التسليم يظهر سطر قديم ميت
   * أو يخفي الباقي الحي؛ والمجموع صفر بلا سطور فسؤال الرد يظهر لأي
   * مرتجع على طلب غطته دفعة مقدمة). */
  const remainderOutstandingFils =
    figures?.balanceLines
      .filter(row => row.saleId === saleId && row.direction === "to_me" && row.kind === "sale_remainder")
      .reduce((sum, row) => sum + row.outstandingFils, 0) ?? null;
  /* #12 (المرحلة 2-ج): بتعديل المرتجع يُستثنى الأصل — المتبقي للتحقق
   * يُجمَع إليه ما خصه المرتجع الأصلي (رقم الخادم) فلا يظهر سؤال الرد
   * خطأً لمرتجع أخذ كامل المتبقي. */
  const remainderForValidation =
    remainderOutstandingFils === null
      ? null
      : correctId !== null && correctOriginal !== null
        ? remainderOutstandingFils + (correctOriginal.returnedFromRemainderFils ?? 0)
        : remainderOutstandingFils;
  const refundVisible =
    amountFils !== null &&
    remainderForValidation !== null &&
    amountFils > Math.max(remainderForValidation, 0);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  /** M-29: يوم تسليم الطلب الفعّال من قراءة الخادم (salesList) —
   *  مقارنة نصية قرار عرض لا حساب. */
  function beforeDeliveryDue(): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
    const deliveredOn = figures?.salesList.find(row => row.id === saleId)?.deliveredOn ?? null;
    if (deliveredOn === null) return false;
    if (dateText < deliveredOn) {
      setBeforeDeliveryOn(deliveredOn);
      return true;
    }
    return false;
  }

  /** M-29: السؤال قبل الإرسال (وبعده مباشرة إن أُجيب «نعم»). */
  async function onSubmit(): Promise<void> {
    if (!askBeforeDelivery && beforeDeliveryDue()) {
      setAskBeforeDelivery(true);
      return;
    }
    setAskBeforeDelivery(false);
    await form.submit();
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("a.return")}
        operations={refused}
        testId="manage-return"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.return")}
      mainLabel={askBeforeDelivery ? t("a.save_anyway") : t("a.save")}
      onMain={() => void onSubmit()}
      notice={
        askBeforeDelivery ? (
          <>
            <p className="micro-manage-card__line" data-testid="manage-return-before-delivery">
              {fill("d.before_delivery", { date: formatDateR21(beforeDeliveryOn ?? "") })}
            </p>
            <Button action="secondary" block onClick={() => setAskBeforeDelivery(false)}>
              {t("a.change_date")}
            </Button>
          </>
        ) : null
      }
      dirty={dirty}
      onBack={() => navigate(backTo())}
      testId="manage-return"
    >
      {/* 2. المبلغ. */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        autoFocus
        error={form.fieldError("amount")}
        testId="manage-return-amount"
        onTextChange={setAmountText}
      />

      {/* 3. سؤال الرد إذا المبلغ أكبر من المتبقي على العميل. */}
      {refundVisible ? (
        <>
          <div className="micro-manage-choice" role="group" data-testid="manage-return-refund">
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="return-refund"
                checked={refund === "now"}
                onChange={() => setRefund("now")}
              />
              <span>{t("f.refund_now")}</span>
            </label>
            <label className="micro-manage-choice__option">
              <input
                type="radio"
                name="return-refund"
                checked={refund === "later"}
                onChange={() => setRefund("later")}
              />
              <span>{t("f.refund_later")}</span>
            </label>
          </div>
          {refund === "now" && twoBoxes ? (
            <BoxPicker value={box} onChange={setBox} testId="manage-return-box" />
          ) : null}
        </>
      ) : null}

      {/* 4. C-04 التاريخ. */}
      <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-return-date" />
    </ManageFormFrame>
  );
}
