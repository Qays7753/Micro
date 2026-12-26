/**
 * M5.8 (UX P-68 «دفعة مقدمة» + §5 OP-PREPAYMENT Q4): أي مبلغ يُستلم قبل
 * التسليم — ورقة عمق من P-21/P-42. «المبلغ كاملاً» = السعر النهائي −
 * الدفعات السابقة (رقم الخادم الجاهز من تفاصيل الطلب — لا طرح في
 * الواجهة) بس إذا في سعر نهائي والقيمة > 0؛ بدون سعر نهائي: «جزء» فقط.
 *
 * وضع التصحيح (?correct=): الحقول معبّأة والتاريخ الأصلي (OP-CORRECT)؛
 * دفعة على طلب مسلَّم يرفضها الخادم (E-SALE-STATE/P-80 — M5.9).
 * T56: انقطاع الشبكة = E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, ChoiceGroup, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { activityKindLabelOf } from "@/components/manage/ActivityRowView";
import { t } from "@/application/manage/strings";
import { formatDateR21, jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import { ApiError } from "@/application/network";
import {
  correctOperation,
  fetchManageFigures,
  fetchOperationDetails,
  fetchSaleDetails,
  isNetworkFailure,
  recordPrepayment,
  type ManageFiguresResponse,
  type OperationVersion,
  type SaleDetailsResponse,
} from "@/application/manage/api";

type MoneyChoice = "full" | "part";

/** صف حركة معتمِدة (من تفاصيل الرفض الخادمية — معرفات ورموز فقط). */
interface BlockingOperation {
  operationId: string;
  kind: string;
  effectiveOn: string;
}

export default function OpPrepaymentPage() {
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
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [choice, setChoice] = useState<MoneyChoice>("part");
  const [partText, setPartText] = useState("");
  const [box, setBox] = useState<BoxKind>("cash");
  const [dateText, setDateText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* #12 (المرحلة 2-ج): رفض تصحيح دفعة على طلب مسلَّم (T35) — نافذة P-80
   * بقائمة الحركات المعتمِدة من تفاصيل الرفض الخادمية. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `prepay-${Math.random()}`);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFigures("month");
      setFigures(data);
      const activeBoxes = data.boxes.filter(box => box.status === "active");
      if (correctId === null) {
        setBox(
          (data.lastBoxKind as BoxKind | null) ?? (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      }
      const sale = await fetchSaleDetails(saleId);
      setDetails(sale);
      /* «المبلغ كاملاً» متاح فقط بسعر نهائي وقيمة موجبة (رقم الخادم). */
      setChoice(sale.sale.prepaymentFullFils !== null ? "full" : "part");
      if (correctId !== null) {
        const operation = await fetchOperationDetails(correctId);
        setCorrectOriginal(operation);
        /* #37/#10 (المرحلة 2-أ): المبلغ والصندوق والتاريخ من inputs
         * المحفوظة وحدها — لا آخر صندوق ولا نص عرض. */
        const inputs = operation.inputs;
        if (inputs !== null) {
          setChoice("part");
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setPartText(jodInputText(inputs.amountFils));
          } else if (operation.amountText !== null) {
            setPartText(operation.amountText.replace(` ${t("l.currency")}`, ""));
          }
          if (inputs.box === "cash" || inputs.box === "account") {
            setBox(inputs.box);
          }
          if (typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0) {
            setDateText(inputs.effectiveOn);
          } else {
            setDateText(operation.effectiveOn);
          }
        } else {
          setChoice("part");
          if (operation.amountText !== null) {
            setPartText(operation.amountText.replace(` ${t("l.currency")}`, ""));
          }
          setDateText(operation.effectiveOn);
        }
      }
      setPhase("ready");
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFatalError(t("E-OFFLINE"));
        setPhase("error");
        return;
      }
      setPhase("missing");
    }
  }, [correctId, saleId]);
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
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : saleId.length > 0
        ? `/manage/sale/${saleId}`
        : "/manage/activity";
  const fullFils = details?.sale.prepaymentFullFils ?? null;
  const partFils = partText.length === 0 ? null : parseJodInputToFils(partText);

  async function onSave(): Promise<void> {
    const amount = choice === "full" ? fullFils : partFils;
    if (amount === null || amount <= 0) {
      setFormError(t("E-AMOUNT"));
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      if (correctId !== null && correctOriginal !== null) {
        await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            saleId: correctOriginal.saleId ?? saleId,
            amountFils: amount,
            box,
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
          },
        });
      } else {
        await recordPrepayment({
          requestId: requestId.current,
          saleId,
          amountFils: amount,
          box,
          ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
        });
      }
      navigate(backTo);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      /* #12 (المرحلة 2-ج): P-80 عند رفض التصحيح بالحركات المعتمِدة — دفعة
       * على طلب مسلَّم (E-CORRECTION-BREAKS-BALANCES من T35) تعرض قائمة
       * الحركات لا رسالة خطأ وحيدة. */
      if (!isNetworkFailure(error) && error instanceof ApiError) {
        const operations = (error.details as { operations?: BlockingOperation[] } | null)?.operations;
        if (Array.isArray(operations)) setRefused(operations);
      }
      setBusy(false);
    }
  }

  /* #12 (المرحلة 2-ج) — P-80 رفض التعديل (دفعة على طلب مسلَّم). */
  if (refused !== null) {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("a.prepayment")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line" data-testid="manage-prepay-refused">
            {t("E-CORRECTION-BREAKS-BALANCES")}
          </p>
          <div className="micro-manage-rows" data-testid="manage-prepay-blockers">
            {refused.map(operation => (
              <button
                key={operation.operationId}
                type="button"
                className="micro-manage-picker__row"
                onClick={() => navigate(`/manage/activity/${operation.operationId}`)}
              >
                <span className="micro-manage-line__desc">{activityKindLabelOf(operation.kind)}</span>
                <span className="micro-manage-line__meta">{formatDateR21(operation.effectiveOn)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="commit" block onClick={() => setRefused(null)}>
            {t("a.ok")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.prepayment")}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. «المبلغ كاملاً» (نص الخادم) أو «جزء» (+ C-01). */}
        <ChoiceGroup<MoneyChoice>
          label={t("f.prepayment_q")}
          value={choice}
          onChange={setChoice}
          testId="manage-prepay-choice"
          options={[
            ...(fullFils !== null
              ? [
                  {
                    value: "full" as const,
                    label: `${t("f.prepayment_full")} (${details?.sale.prepaymentFullText ?? ""})`,
                    testId: "manage-prepay-full",
                  },
                ]
              : []),
            { value: "part" as const, label: t("f.prepayment_part"), testId: "manage-prepay-part" },
          ]}
        />
        {choice === "part" ? (
          <AmountField
            label={t("f.amount")}
            value={partText}
            autoFocus
            testId="manage-prepay-amount"
            onTextChange={setPartText}
          />
        ) : null}

        {/* 3. C-02 الصندوق. */}
        {twoBoxes ? <BoxPicker value={box} onChange={setBox} testId="manage-prepay-box" /> : null}

        {/* 4. C-04 التاريخ. */}
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-prepay-date" />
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
