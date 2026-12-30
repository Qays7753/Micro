/**
 * M5.9 (UX P-77 «لن يُحصَّل» + §5 OP-WRITE-OFF Q17): ورقة عمق من
 * P-21/P-45/P-42 — الجملة حسب نوع الخط (إيراد الطلب / الرصيد الافتتاحي /
 * سحبًا شخصيًا) والمبلغ بافتراض كامل المتبقي (نص الخادم جاهزًا للحقول).
 * T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { DateLine } from "@/components/manage/opFormParts";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { fill, jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  isNetworkFailure,
  writeOffLine,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

/** جملة P-77 حسب نوع الخط (الأموال: كل خط ليس بيعًا ولا سلفة «سابق»). */
function sentenceKeyOf(kind: string): ManageStringKey {
  if (kind === "sale_remainder") return "d.writeoff_sale";
  if (kind === "loan_given") return "d.writeoff_loan";
  return "d.writeoff_prior";
}

export default function OpWriteOffPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const saleParam = params.get("sale");
  const lineParam = params.get("line");
  const correctId = params.get("correct");
  const fromPath = params.get("from");
  const today = todayInAmman();

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [lineId, setLineId] = useState<string>("");
  const [amountText, setAmountText] = useState("");
  /* #29 (المرحلة 2-ج): سطر التاريخ C-04 ظاهر دائماً بالتعديل (P-42) —
   * بالتاريخ الأصلي؛ الشطب الجديد يبقى بلا حقل تاريخ (P-77: الخادم
   * يثبّته على اليوم لsale_remainder حسب §4). */
  const [dateText, setDateText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `woff-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([lineId, amountText, dateText, formResetToken], formResetToken));

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month");
      setFigures(data);
      /* الخط: مباشرة (?line=) أو خط الطلب المفتوح (?sale=). */
      let target = lineParam !== null ? data.balanceLines.find(row => row.id === lineParam) : undefined;
      if (target === undefined && saleParam !== null) {
        target = data.balanceLines.find(
          row => row.saleId === saleParam && row.direction === "to_me" && row.outstandingFils > 0,
        );
      }
      if (correctId !== null) {
        /* وضع التصحيح: الحقول معبّأة من الحركة الأصلية — الخط الهدف
         * يحقنه الخادم من الأصل (لا يتغير في التصحيح). #37: المبلغ من
         * inputs المحفوظة وحدها (احتياط نص العرض للصفوف القديمة). */
        const operation = await fetchOperationDetails(correctId);
        setCorrectOriginal(operation);
        const inputs = operation.inputs;
        if (inputs !== null && typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
          setAmountText(jodInputText(inputs.amountFils));
        } else if (operation.amountText !== null) {
          setAmountText(operation.amountText.replace(` ${t("l.currency")}`, ""));
        }
        setDateText(
          inputs !== null && typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0
            ? inputs.effectiveOn
            : operation.effectiveOn,
        );
        setPhase("ready");
        setFormResetToken(token => token + 1);
        return;
      }
      if (target === undefined) {
        setPhase("missing");
        return;
      }
      setLineId(target.id);
      /* الافتراضي كامل المتبقي (نص الخادم جاهزًا للحقول). */
      if (target.outstandingFils > 0) setAmountText(jodInputText(target.outstandingFils));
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
  }, [correctId, lineParam, saleParam]);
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

  const line = figures?.balanceLines.find(row => row.id === lineId) ?? null;
  const sentenceKey = sentenceKeyOf(line?.kind ?? "");
  const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : lineParam !== null
        ? `/manage/balances/${lineParam}`
        : saleParam !== null
          ? `/manage/sale/${saleParam}`
          : "/manage/activity";

  async function onConfirm(): Promise<void> {
    if (amountFils === null || amountFils <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    if (lineId.length === 0 && correctId === null) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      if (correctId !== null) {
        const outcome = await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            amountFils,
            /* #29 (المرحلة 2-ج): التاريخ يُرسل عند تغييره — وبلا تغيير
             * يبقى تاريخ الأصل (يحقنه الخادم في حقل داخلي لا من الجسم). */
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
          },
        });
        /* #50 (المرحلة 2-أ): بعد التعديل تظهر العملية الجديدة غير ملغاة —
         * لا صفحة الأصل «الملغاة»، والرجوع لا يعيد نموذج التعديل (replace). */
        /* أمر «تم الحفظ» مع «تراجع» (ت2): الشطب «تم الحفظ» وحدها بلا تراجع. */
        announceSave({ text: "saved", target: `/manage/activity/${outcome.result.operationId}` });
        navigate(`/manage/activity/${outcome.result.operationId}`, { replace: true });
        return;
      }
      await writeOffLine({ requestId: requestId.current, balanceLineId: lineId, amountFils });
      announceSave({ text: "saved", target: backTo() });
      navigate(backTo());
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
        title={t("f.short_writeoff")}
        operations={refused}
        testId="manage-woff"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("f.short_writeoff")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 1. الجملة حسب نوع الخط — {amount} يُعبَّى من الحقل ويتبعه
         * (تدقيق ما بعد التنفيذ H3: كان يُعرض الحرفان حرفيًا للمستخدم). */}
        <p className="micro-manage-card__line" data-testid="manage-woff-sentence">
          {fill(sentenceKey, { amount: `${amountText} ${t("l.currency")}`.trim() })}
        </p>

        {/* 2. المبلغ — الافتراضي كامل المتبقي. */}
        <AmountField
          label={t("f.amount")}
          value={amountText}
          testId="manage-woff-amount"
          onTextChange={setAmountText}
        />

        {/* 3. C-04 التاريخ — بالتعديل فقط (P-42: ظاهر دائماً بالتاريخ
         * الأصلي؛ الشطب الجديد بلا حقل تاريخ كما في P-77). */}
        {correctId !== null ? (
          <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-woff-date" />
        ) : null}
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block loading={busy} onClick={() => void onConfirm()}>
          {t("a.confirm")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
