/**
 * M5.8 (UX P-68 «دفعة مقدمة» + §5 OP-PREPAYMENT Q4): أي مبلغ يُستلم قبل
 * التسليم — ورقة عمق من P-21/P-42. «المبلغ كاملاً» = السعر النهائي −
 * الدفعات السابقة (رقم الخادم الجاهز من تفاصيل الطلب — لا طرح في
 * الواجهة) بس إذا في سعر نهائي والقيمة > 0؛ بدون سعر نهائي: «جزء» فقط.
 *
 * وضع التصحيح (?correct=): الحقول معبّأة والتاريخ الأصلي (OP-CORRECT)؛
 * دفعة على طلب مسلَّم يرفضها الخادم (E-SALE-STATE/P-80 — M5.9).
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الدفعة نفسه (وفيه «الباقي على الطلب»
 * قبل الحفظ — ف8)، وحقيقة الشبكة من useManageSave، وبعد الحفظ الخطوة
 * التالية «فتح الطلب» حيث لم يكن الرجوع إليها.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { BoxPicker, ChoiceGroup, DateLine, type BoxKind } from "@/components/manage/opFormParts";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import { announceSave } from "@/application/manage";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
import {
  correctOperation,
  fetchManageFiguresWithoutLists,
  fetchOperationDetails,
  fetchSaleDetails,
  isNetworkFailure,
  recordPrepayment,
  type ManageFiguresResponse,
  type OperationVersion,
  type SaleDetailsResponse,
} from "@/application/manage/api";

type MoneyChoice = "full" | "part";

/** نتيجة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type PrepaymentSaveResult = { kind: "correct" } | { kind: "saved"; operationId: string };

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
  const [amountError, setAmountError] = useState<string | null>(null);
  /* #12 (المرحلة 2-ج): رفض تصحيح دفعة على طلب مسلَّم (T35) — نافذة P-80
   * بقائمة الحركات المعتمِدة من تفاصيل الرفض الخادمية. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `prepay-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty([choice, partText, box, dateText, formResetToken], formResetToken);
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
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
      setFormResetToken(token => token + 1);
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

  const earlyFullFils = details?.sale.prepaymentFullFils ?? null;
  const earlyPartFils = partText.length === 0 ? null : parseJodInputToFils(partText);
  const earlyBackTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : saleId.length > 0
        ? `/manage/sale/${saleId}`
        : "/manage/activity";
  /* أمر أساس القالب (البند 6): جسم الدفعة كما يُرسل حرفياً — الإرسال
   * والأثر بالبنّاء نفسه؛ null ما دام المبلغ ناقصاً. */
  const input = useCallback((): Record<string, unknown> | null => {
    const amount = choice === "full" ? earlyFullFils : earlyPartFils;
    if (amount === null || amount <= 0) return null;
    if (correctId !== null && correctOriginal !== null) {
      return {
        requestId: requestId.current,
        operationId: correctId,
        inputs: {
          saleId: correctOriginal.saleId ?? saleId,
          amountFils: amount,
          box,
          ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
        },
      };
    }
    return {
      requestId: requestId.current,
      saleId,
      amountFils: amount,
      box,
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
    };
  }, [choice, earlyFullFils, earlyPartFils, correctId, correctOriginal, saleId, box, dateText, requestId]);
  const send = useCallback(
    async (body: Record<string, unknown>): Promise<PrepaymentSaveResult> => {
      if (correctId !== null && correctOriginal !== null) {
        await correctOperation(body as never);
        return { kind: "correct" };
      }
      const outcome = await recordPrepayment(body as never);
      return { kind: "saved", operationId: outcome.result.operationId };
    },
    [correctId, correctOriginal],
  );
  const form = useManageForm<PrepaymentSaveResult>({
    kind: correctId !== null ? "correct" : "prepayment",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/prepayment",
      values: [choice, partText, box, dateText],
      restore: values => {
        setChoice(values[0] as typeof choice);
        setPartText(values[1] as typeof partText);
        setBox(values[2] as typeof box);
        setDateText(values[3] as typeof dateText);
      },
    },
    input,
    send,
    onSaved: result => {
      /* أمر «تم الحفظ» مع «تراجع» (ت2): الدفعة «تم الحفظ» مع «تراجع»؛
       * والتعديل «تم الحفظ» وحدها. ف8: الخطوة التالية صفحة الطلب. */
      const saleTo = `/manage/sale/${saleId}`;
      const next = earlyBackTo === saleTo ? undefined : { label: t("a.open_sale"), to: saleTo };
      announceSave(
        result.kind === "correct"
          ? { text: "saved", target: earlyBackTo, next }
          : {
              text: "saved",
              undo: { type: "operations", operationIds: [result.operationId] },
              target: earlyBackTo,
              next,
            },
      );
      navigate(earlyBackTo);
    },
  });
  /* #12/#30 (المرحلة 2-ج): P-80 عند رفض التصحيح بالحركات المعتمِدة —
   * دفعة على طلب مسلَّم (E-CORRECTION-BREAKS-BALANCES من T35). */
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

  const twoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const backTo = earlyBackTo;
  const fullFils = earlyFullFils;
  const partFils = earlyPartFils;

  function onSave(): void {
    const amount = choice === "full" ? fullFils : partFils;
    if (amount === null || amount <= 0) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    setAmountError(null);
    void form.submit();
  }

  /* #12/#30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("a.prepayment")}
        operations={refused}
        testId="manage-prepay"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* أمر أساس القالب (البند 6): النموذج على القالب المشترك — السؤال هو
   * سؤال الدفعة نفسه (ف8)، وسطر الأثر يُظهر «الباقي على الطلب» قبل الحفظ. */
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.prepayment")}
      question={t(correctId !== null ? "q.correct" : "f.prepayment_q")}
      mainLabel={t("a.save")}
      onMain={onSave}
      dirty={dirty}
      onBack={() => navigate(backTo)}
      testId="manage-prepay-form"
    >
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
                  label: `${t("f.prepayment_full")} (${visibleMoneyText(details?.sale.prepaymentFullText ?? "")})`,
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
          error={amountError ?? form.fieldError("amount")}
          testId="manage-prepay-amount"
          onTextChange={text => {
            setPartText(text);
            setAmountError(null);
          }}
        />
      ) : null}

      {/* 3. C-02 الصندوق. */}
      {twoBoxes ? <BoxPicker value={box} onChange={setBox} testId="manage-prepay-box" /> : null}

      {/* 4. C-04 التاريخ. */}
      <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-prepay-date" />
    </ManageFormFrame>
  );
}
