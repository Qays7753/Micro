/**
 * M5.8 (UX P-67 «تكلفة التوصيل التي دفعتها» + §5 OP-SALE-DELIVERY-COST
 * Q8): توصيل طلب دفعه صاحب المشروع لهذا الطلب — ورقة عمق من P-21/P-42.
 * مسموحة بأي حالة إلا «ملغى» وأكثر من مرة. صندوق واحد: مفتاح «من مالي
 * الشخصي» وحده (C-03)؛ صندوقان: ثلاثة خيارات.
 *
 * وضع التصحيح (?correct=): الحقول معبّأة والتاريخ الأصلي (OP-CORRECT).
 * T56: انقطاع الشبكة = E-OFFLINE ولا يُحفظ شيء.
 *
 * أمر أساس القالب 2/1/2027 (البند 6): النموذج على القالب المشترك — سؤال
 * واحد، وسطر «ماذا سيتغير» بجسم الحفظ نفسه (الأثر من الخادم)، وحقيقة الشبكة
 * من useManageSave، و«الرصيد الجديد» بعد الحفظ من أثر الخادم نفسه.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { DateLine, SourcePicker, resolveSource } from "@/components/manage/opFormParts";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { restoreWith } from "@/components/manage/useManageFormDraft";
import { boxesAfterDetail } from "@/application/manage/presentation";
import { t } from "@/application/manage/strings";
import { jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import { announceSave } from "@/application/manage";
import { todayInAmman } from "@/application/time";
import {
  addSaleDeliveryCost,
  correctOperation,
  fetchManageFiguresWithoutLists,
  fetchOperationDetails,
  isNetworkFailure,
  type ManageEffect,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

type DeliveryCostSaveResult = { kind: "correct"; operationId: string } | { kind: "saved" };

export default function OpSaleDeliveryPage() {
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
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [amountText, setAmountText] = useState("");
  const [personal, setPersonal] = useState(false);
  const [source, setSource] = useState<"cash" | "account" | "personal">("cash");
  const [dateText, setDateText] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `sdcost-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة. */
  const dirty = useFormDirty([amountText, personal, source, dateText, formResetToken], formResetToken);
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
      setFigures(data);
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      if (correctId === null) {
        /* #10 (المرحلة 2-أ): بلا أي قيمة من lastBoxKind في وضع التعديل —
         * المصدر يأتي من inputs الحركة نفسها أدناه. */
        setSource(
          (data.lastBoxKind as "cash" | "account" | null) ??
            (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      }
      if (correctId !== null) {
        const details = await fetchOperationDetails(correctId);
        setCorrectOriginal(details);
        /* #37/#10 (المرحلة 2-أ): المبلغ والمصدر والتاريخ من inputs
         * المحفوظة وحدها — المصدر نقد/حساب/مال شخصي كما دُفع فعلاً. */
        const inputs = details.inputs;
        if (inputs !== null) {
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          } else if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (inputs.source === "personal") {
            setPersonal(true);
            setSource("personal");
          } else if (inputs.source === "cash" || inputs.source === "account") {
            setSource(inputs.source);
          }
          if (typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0) {
            setDateText(inputs.effectiveOn);
          } else {
            setDateText(details.effectiveOn);
          }
        } else {
          if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          setDateText(details.effectiveOn);
          if (details.personalMoney) {
            setPersonal(true);
            setSource("personal");
          }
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

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : saleId.length > 0
        ? `/manage/sale/${saleId}`
        : "/manage/activity";

  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — الإرسال والأثر
   * بالبنّاء نفسه؛ null ما دام المبلغ ناقصاً. */
  const buildBody = useCallback((): Record<string, unknown> | null => {
    const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
    if (amountFils === null || amountFils <= 0) return null;
    return {
      requestId: requestId.current,
      saleId: correctId !== null && correctOriginal !== null ? (correctOriginal.saleId ?? saleId) : saleId,
      amountFils,
      source: resolveSource({ twoBoxes, personal, source }),
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
    };
  }, [amountText, correctId, correctOriginal, dateText, personal, saleId, source, twoBoxes, requestId]);
  /* جسم التصحيح (operationId + inputs) يُبنى هنا أيضاً فيستعمله الإرسال
   * وطلب الأثر معاً. */
  const input = useCallback((): Record<string, unknown> | null => {
    const body = buildBody();
    if (body === null) return null;
    if (correctId === null) return body;
    return {
      requestId: body.requestId as string,
      operationId: correctId,
      inputs: {
        saleId: body.saleId,
        amountFils: body.amountFils,
        source: body.source,
        ...(body.effectiveOn === undefined ? {} : { effectiveOn: body.effectiveOn }),
      },
    };
  }, [buildBody, correctId]);
  const send = useCallback(
    async (body: Record<string, unknown>): Promise<DeliveryCostSaveResult> => {
      if (correctId !== null) {
        const outcome = await correctOperation(body as never);
        return { kind: "correct", operationId: outcome.result.operationId };
      }
      await addSaleDeliveryCost(body as never);
      return { kind: "saved" };
    },
    [correctId],
  );
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const form = useManageForm<DeliveryCostSaveResult>({
    kind: correctId !== null ? "correct" : "sale-delivery-cost",
    /* «انتهاء الجلسة» (البند 4): ما كُتب هنا يُستعاد بعد الدخول مجدداً. */
    draft: {
      key: "op/sale-delivery",
      values: [amountText, personal, source, dateText],
      restore: restoreWith([setAmountText, setPersonal, setSource, setDateText]),
    },
    input,
    send,
    onSaved: result => {
      if (result.kind === "correct") {
        /* #50 (المرحلة 2-أ): بعد التعديل تظهر العملية الجديدة غير ملغاة،
         * والرجوع لا يعيد نموذج التعديل (replace). وت2: بلا تراجع. */
        announceSave({ text: "saved", target: `/manage/activity/${result.operationId}` });
        navigate(`/manage/activity/${result.operationId}`, { replace: true });
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2): تكلفة التوصيل «تم الحفظ» وحدها بلا
       * تراجع (جدول الرسائل — نص الأمر)؛ وف18: معها «الرصيد الجديد». */
      announceSave({
        text: "saved",
        target: backTo,
        detail: boxesAfterDetail(rawEffectRef.current) ?? undefined,
      });
      navigate(backTo);
    },
  });
  rawEffectRef.current = form.rawEffect;
  /* #30 (المرحلة 2-ج): رفض تعديل مكسور للتوازن — P-80 بقائمة الحركات. */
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
          <Button action="secondary" block onClick={() => navigate(`/manage/sale/${saleId}`)}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("f.sale_delivery")}
        operations={refused}
        testId="manage-sdelivery"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* ن2: المبلغ الناقص أو غير الصالح — رسالة عند الحقل نفسه عند الضغط على
   * «حفظ» (الزر لا يُعطَّل)، ولا يُرسل طلب. */
  function onSave(): void {
    const fils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
    if (fils === null || fils <= 0) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    setAmountError(null);
    void form.submit();
  }

  return (
    <ManageFormFrame
      {...form.frame}
      title={t("f.sale_delivery")}
      question={t(correctId !== null ? "q.correct" : "q.delivery_cost")}
      mainLabel={t("a.save")}
      onMain={onSave}
      dirty={dirty}
      onBack={() => navigate(backTo)}
      testId="manage-sdelivery-form"
    >
      {/* 1. المبلغ (C-01). */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        error={amountError ?? form.fieldError("amount")}
        autoFocus
        testId="manage-sdelivery-amount"
        onTextChange={text => {
          setAmountText(text);
          setAmountError(null);
        }}
      />

      {/* 2. C-03 المصدر. */}
      <SourcePicker
        twoBoxes={twoBoxes}
        personal={personal}
        onPersonalChange={setPersonal}
        source={source}
        onSourceChange={setSource}
        testId="manage-sdelivery-source"
      />

      {/* 3. C-04 التاريخ. */}
      <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-sdelivery-date" />
    </ManageFormFrame>
  );
}
