/**
 * M5.8 (UX P-67 «تكلفة التوصيل التي دفعتها» + §5 OP-SALE-DELIVERY-COST
 * Q8): توصيل طلب دفعه صاحب المشروع لهذا الطلب — ورقة عمق من P-21/P-42.
 * مسموحة بأي حالة إلا «ملغى» وأكثر من مرة. صندوق واحد: مفتاح «من مالي
 * الشخصي» وحده (C-03)؛ صندوقان: ثلاثة خيارات.
 *
 * وضع التصحيح (?correct=): الحقول معبّأة والتاريخ الأصلي (OP-CORRECT).
 * T56: انقطاع الشبكة = E-OFFLINE ولا يُحفظ شيء.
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
import { t } from "@/application/manage/strings";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { announceSave } from "@/application/manage";
import { todayInAmman } from "@/application/time";
import {
  addSaleDeliveryCost,
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  isNetworkFailure,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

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
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `sdcost-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(
    useFormDirty([amountText, personal, source, dateText, formResetToken], formResetToken),
  );

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month", { lists: false });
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

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : saleId.length > 0
        ? `/manage/sale/${saleId}`
        : "/manage/activity";

  async function onSave(): Promise<void> {
    if (amountFils === null || amountFils <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const effectiveSource = resolveSource({ twoBoxes, personal, source });
      if (correctId !== null && correctOriginal !== null) {
        await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            saleId: correctOriginal.saleId ?? saleId,
            amountFils,
            source: effectiveSource,
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
          },
        });
      } else {
        await addSaleDeliveryCost({
          requestId: requestId.current,
          saleId,
          amountFils,
          source: effectiveSource,
          ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
        });
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2): تكلفة التوصيل «تم الحفظ» وحدها
       * بلا تراجع (جدول الرسائل — نص الأمر). */
      announceSave({ text: "saved", target: backTo });
      navigate(backTo);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      /* #30 (المرحلة 2-ج): رفض E-CORRECTION-BREAKS-BALANCES — P-80 بالمكوّن
       * المشترك بقائمة الحركات المعتمِدة. */
      if (!isNetworkFailure(error)) {
        const blocked = blockingOperationsOf(error);
        if (blocked !== null) setRefused(blocked);
      }
      setBusy(false);
    }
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

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("f.sale_delivery")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. المبلغ (C-01). */}
        <AmountField
          label={t("f.amount")}
          value={amountText}
          autoFocus
          testId="manage-sdelivery-amount"
          onTextChange={setAmountText}
        />

        {/* 3. C-03 المصدر. */}
        <SourcePicker
          twoBoxes={twoBoxes}
          personal={personal}
          onPersonalChange={setPersonal}
          source={source}
          onSourceChange={setSource}
          testId="manage-sdelivery-source"
        />

        {/* 4. C-04 التاريخ. */}
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-sdelivery-date" />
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
        <Button action="quiet" block onClick={() => navigate(backTo)}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
