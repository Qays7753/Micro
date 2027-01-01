/**
 * M5.8 (UX P-66 «تحويل» + §5 Q14): نقل مبلغ بين النقد والحساب — ورقة
 * عمق كاملة من P-37 «تحويل». سطر الاتجاه «من {from} إلى {to}» برصيد كل
 * صندوق (نص الخادم §8) + أيقونة تبديل + C-01 + C-04. صندوق واحد: الصفحة
 * غير موجودة أصلًا (الزر مخفي في P-37) — الوصول المباشر يعيد إلى P-37.
 *
 * وضع التصحيح (?correct=): الحقول معبّأة والتاريخ الأصلي (OP-CORRECT).
 * T56: انقطاع الشبكة = E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { ArrowLeftRight } from "lucide-react";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { DateLine, boxLabel, type BoxKind } from "@/components/manage/opFormParts";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { fill, jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { announceSave } from "@/application/manage";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  isNetworkFailure,
  transferBetweenBoxes,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

export default function OpTransferPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();
  const correctId = params.get("correct");
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [fromBox, setFromBox] = useState<BoxKind>("cash");
  const [amountText, setAmountText] = useState("");
  const [dateText, setDateText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `transfer-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([fromBox, amountText, dateText, formResetToken], formResetToken));

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month", { lists: false });
      setFigures(data);
      if (correctId !== null) {
        const details = await fetchOperationDetails(correctId);
        setCorrectOriginal(details);
        /* #38 (المرحلة 2-أ): الاتجاه من inputs.fromBox/toBox المحفوظين —
         * boxKind عمود مشتق بـLIMIT 1 على قيدي الصندوقين بلا ترتيب فقد
         * يعكس الاتجاه عند التعديل فينقلب أثر المال بالحفظ بلا تغيير. */
        const inputs = details.inputs;
        if (inputs !== null) {
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          } else if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (inputs.fromBox === "cash" || inputs.fromBox === "account") {
            setFromBox(inputs.fromBox);
          } else if (details.boxKind !== null) {
            setFromBox(details.boxKind === "account" ? "account" : "cash");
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
          if (details.boxKind !== null) setFromBox(details.boxKind === "account" ? "account" : "cash");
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
          <Button action="secondary" block onClick={() => navigate("/manage/boxes")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const activeBoxes = figures?.boxes.filter(box => box.status === "active") ?? [];
  /* صندوق واحد: الصفحة غير موجودة (P-37 يخفي زرها) — عودة صادقة. */
  if (activeBoxes.length < 2) {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error">{t("E-BOX-STATE")}</Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate("/manage/boxes")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const toBox: BoxKind = fromBox === "cash" ? "account" : "cash";
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/") ? fromPath : "/manage/boxes";
  const boxText = (kind: BoxKind): string => {
    const box = activeBoxes.find(row => row.kind === kind);
    if (box === undefined) return boxLabel(kind);
    return box.balanceFils === null
      ? `${boxLabel(kind)}: ${t("l.unknown_balance")}`
      : `${boxLabel(kind)}: ${visibleMoneyText(box.textDashboard ?? "")}`;
  };
  const amountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);

  async function onSave(): Promise<void> {
    if (amountFils === null || amountFils <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const input = {
        requestId: requestId.current,
        fromBox,
        toBox,
        amountFils,
        ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
      };
      if (correctId !== null) {
        const outcome = await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: { fromBox, toBox, amountFils, ...(dateText.length > 0 ? { effectiveOn: dateText } : {}) },
        });
        /* #50 (المرحلة 2-أ): بعد التعديل تظهر العملية الجديدة غير ملغاة —
         * لا صفحة الأصل «الملغاة»، والرجوع لا يعيد نموذج التعديل (replace). */
        /* أمر «تم الحفظ» مع «تراجع» (ت2): التعديل «تم الحفظ» وحدها بلا تراجع. */
        announceSave({
          text: "saved",
          target: `/manage/activity/${outcome.result.operationId}`,
        });
        navigate(`/manage/activity/${outcome.result.operationId}`, { replace: true });
        return;
      }
      const outcome = await transferBetweenBoxes(input);
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم الحفظ» مع «تراجع» (ت1). */
      announceSave({
        text: "saved",
        undo: { type: "operations", operationIds: [outcome.result.operationId] },
        target: backTo,
      });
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
        title={t("op.transfer")}
        operations={refused}
        testId="manage-transfer"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("op.transfer")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. سطر الاتجاه + الأرصدة (نصوص الخادم §8) + التبديل. */}
        <div className="micro-manage-field">
          <span className="micro-manage-field__label" data-testid="manage-transfer-direction">
            {fill("t.from_to", { from: boxText(fromBox), to: boxText(toBox) })}
          </span>
          <Button action="secondary" onClick={() => setFromBox(toBox)} data-testid="manage-transfer-swap">
            <ArrowLeftRight size={16} aria-hidden="true" />
            {t("op.transfer")}
          </Button>
        </div>

        {/* 3. المبلغ (C-01). */}
        <AmountField
          label={t("f.amount")}
          value={amountText}
          autoFocus
          testId="manage-transfer-amount"
          onTextChange={setAmountText}
        />

        {/* 4. C-04 التاريخ. */}
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-transfer-date" />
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
