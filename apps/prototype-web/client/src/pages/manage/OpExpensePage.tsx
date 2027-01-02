/**
 * M5.8 (UX P-64 «مصروف أو شراء» + §5 OP-EXPENSE): تسجيل أي تكلفة — ورقة
 * عمق كاملة. التركيز التلقائي على المبلغ، والتصنيف إجباري (G-08: الحفظ
 * معطَّل حتى يُختار)، وتكلفة التوصيل ظاهرة دائمًا (قرار صاحب المنتج)،
 * والدفع بقيوده الثلاثة (كامل/آجل/جزئي) والمورد إجباري مع الآجل.
 *
 * وضع المطابقة (P-52 r.less.expense ?recon=1): مدفوع بالكامل من صندوق
 * الفرق والحقول 4 و5 و7 مخفية (G-21). وضع التصحيح (?correct=): الحقول
 * معبّأة والتاريخ الأصلي (OP-CORRECT).
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): النموذج على القالب المشترك —
 * سطر «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه، وحقيقة الشبكة من
 * useManageSave، وسؤال واحد أعلى الصفحة، وبعد الحفظ «الرصيد الجديد» (ف18).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ChoiceGroup, DateLine, SourcePicker, resolveSource } from "@/components/manage/opFormParts";
import { NameField } from "@/components/manage/NameField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t, type ManageStringKey } from "@/application/manage/strings";
import {
  fill,
  formatDateR21,
  jodInputText,
  boxesAfterDetail,
  manageErrorText,
  parseJodInputToFils,
} from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";
import { withSavedOperations } from "@/application/manage/returnFlow";
import { announceSave } from "@/application/manage";
import {
  correctOperation,
  fetchExpenseOccurrenceSuggestion,
  fetchManageFiguresWithoutLists,
  fetchNameSuggestions,
  fetchOperationDetails,
  isNetworkFailure,
  recordExpense,
  type ManageEffect,
  type ManageFiguresResponse,
  type OperationVersion,
} from "@/application/manage/api";

/** R-10: التصنيفات التسعة بترتيب R-10 (بلا «توصيل طلب»). */
const CATEGORIES: ReadonlyArray<ManageStringKey> = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  /* نق11 (أمر المالك 28/12/2026 — manage-batch-a): النوعان الجديدان
   * بترتيب العرض المعتمد. */
  "wages",
  "subscriptions",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
];

type PaymentChoice = "full" | "credit" | "partial";

/** نتيجة الحفظ كما يسلّمها الإرسال للنموذج (قبل أي انتقال). */
type ExpenseSaveResult = { kind: "correct"; operationId: string } | { kind: "saved"; operationId: string };

export default function OpExpensePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const today = todayInAmman();
  const reconMode = params.get("recon") === "1";
  /* أمر «راجع فلوسك» 29/12/2026 (ر4): وضع المراجعة — «دفعت» من دفعة موعد
   * فاتت: النموذج معبّأً (المبلغ والتصنيف من القراءة) ومربوطاً بالدفعة
   * (paymentOccurrence) فلا يُسجَّل شيء قبل «حفظ» (L2). */
  const reviewMode = params.get("review") === "1";
  const reviewScheduleId = params.get("schedule");
  const reviewDueOn = params.get("dueOn");
  const reviewAmountFils = Number.parseInt(params.get("amountFils") ?? "", 10);
  const reviewCategory = params.get("category");
  const correctId = params.get("correct");
  const reconBox = params.get("box") === "account" ? "account" : "cash";
  const reconAmountText = (params.get("amount") ?? "").replace(/[^\d.,]/g, "");
  const fromPath = params.get("from");

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [figures, setFigures] = useState<ManageFiguresResponse | null>(null);
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [amountText, setAmountText] = useState(
    reconMode
      ? reconAmountText
      : reviewMode && Number.isSafeInteger(reviewAmountFils) && reviewAmountFils > 0
        ? jodInputText(reviewAmountFils)
        : "",
  );
  const [category, setCategory] = useState<ManageStringKey | null>(
    reviewMode && reviewCategory !== null && CATEGORIES.includes(reviewCategory as ManageStringKey)
      ? (reviewCategory as ManageStringKey)
      : null,
  );
  const [deliveryText, setDeliveryText] = useState("");
  const [payment, setPayment] = useState<PaymentChoice>("full");
  const [paidText, setPaidText] = useState("");
  const [personal, setPersonal] = useState(false);
  const [source, setSource] = useState<"cash" | "account" | "personal">("cash");
  const [supplier, setSupplier] = useState("");
  /* C-05/R-14 (تدقيق H2): أسماء الموردين السابقة — قراءة واحدة. */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [dateText, setDateText] = useState("");
  const [note, setNote] = useState("");
  /* أخطاء الفحص قبل الإرسال بجانب خانتها؛ ورفض الخادم وحقيقة الشبكة من القالب. */
  const [amountError, setAmountError] = useState<string | null>(null);
  const [paidError, setPaidError] = useState<string | null>(null);
  /* ن2 (المرحلة 2-أ): خطأ التصنيف الناقص يظهر عند الحقل نفسه وينتقل
   * التركيز إليه — كان الزر معطلاً بلا أي رسالة. */
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const categoryRef = useRef<HTMLDivElement | null>(null);
  /* PS-11 (د4 — أمر «مواعيد الدفع» 30/12/2026): بعد اختيار التصنيف في
   * مصروف جديد عادي تُستدعى قراءة الاقتراح؛ إن رجع موعد ظهر خيار غير
   * محدد «هذا هو موعد: …»، وتحديده يرسل paymentOccurrence مع الحفظ نفسه
   * (لا إغلاق تلقائي). تغيير التصنيف يلغي التحديد ويطلب اقتراح التصنيف
   * الجديد؛ وجواب متأخر لتصنيف قديم يُهمل (العدّاد)؛ وفشل القراءة لا
   * يمنع الحفظ (فشل صامت كقراءة الأسماء). */
  const [suggestion, setSuggestion] = useState<{
    scheduleId: string;
    name: string;
    dueOn: string;
    amountText: string;
  } | null>(null);
  const [useSuggestion, setUseSuggestion] = useState(false);
  const suggestionSeq = useRef(0);
  /* لا اقتراح في التعديل ولا المطابقة ولا حين يأتي النموذج من دفعة
   * محددة (وضع المراجعة مربوط بدفعته أصلاً). */
  const suggestionEligible = !reconMode && correctId === null && !reviewMode;
  /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 بقائمة الحركات. */
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `expense-${Math.random()}`);
  const rawEffectRef = useRef<ManageEffect | null>(null);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty(
    [
      amountText,
      category,
      deliveryText,
      payment,
      paidText,
      personal,
      source,
      supplier,
      dateText,
      note,
      formResetToken,
    ],
    formResetToken,
  );
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    try {
      const data = await fetchManageFiguresWithoutLists();
      /* C-05 (تدقيق H2): الأسماء السابقة بلا أثر أعمال — الفشل الصامت. */
      fetchNameSuggestions()
        .then(response => setNameSuggestions(response.names))
        .catch(() => undefined);
      setFigures(data);
      if (!reconMode && correctId === null) {
        /* #10 (المرحلة 2-أ): بلا أي قيمة من lastBoxKind في وضع التعديل —
         * المصدر يأتي من inputs الحركة نفسها أدناه. */
        const activeBoxes = data.boxes.filter(box => box.status === "active");
        setSource(
          (data.lastBoxKind as "cash" | "account" | null) ??
            (activeBoxes[0]?.kind === "account" ? "account" : "cash"),
        );
      } else if (reconMode) {
        setSource(reconBox);
      }
      if (correctId !== null) {
        const details = await fetchOperationDetails(correctId);
        setCorrectOriginal(details);
        /* #37/#9/#36 (المرحلة 2-أ): كل حقل من inputs المحفوظة وحدها —
         * المبلغ وحده بلا توصيل (العمود amount_minor فيه الإجمالي فكان
         * يُحسب مرتين)، والتوصيل وحده، ونوع الدفع والمدفوع، والمصدر
         * (لا آخر صندوق)، والمورد من اسمه المحفوظ لا من عمود عرض له
         * احتياطات، والتصنيف مفتاحاً لا نصاً معروضاً، والتاريخ والملاحظة. */
        const inputs = details.inputs;
        if (inputs !== null) {
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          }
          const key = CATEGORIES.find(item => item === inputs.category);
          if (key !== undefined) setCategory(key);
          if (typeof inputs.deliveryCostFils === "number" && inputs.deliveryCostFils > 0) {
            setDeliveryText(jodInputText(inputs.deliveryCostFils));
          }
          const savedPayment = inputs.payment as { type?: unknown; paidFils?: unknown } | undefined;
          if (savedPayment !== null && typeof savedPayment === "object") {
            if (savedPayment.type === "credit") {
              setPayment("credit");
            } else if (savedPayment.type === "partial") {
              setPayment("partial");
              if (typeof savedPayment.paidFils === "number" && savedPayment.paidFils > 0) {
                setPaidText(jodInputText(savedPayment.paidFils));
              }
            } else {
              setPayment("full");
            }
          }
          if (inputs.source === "personal") {
            setPersonal(true);
            setSource("personal");
          } else if (inputs.source === "cash" || inputs.source === "account") {
            setSource(inputs.source);
          }
          if (typeof inputs.supplierName === "string" && inputs.supplierName.length > 0) {
            setSupplier(inputs.supplierName);
          }
          if (typeof inputs.effectiveOn === "string" && inputs.effectiveOn.length > 0) {
            setDateText(inputs.effectiveOn);
          }
          if (typeof inputs.note === "string" && inputs.note.length > 0) {
            setNote(inputs.note);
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
  }, [correctId, reconBox, reconMode]);
  useEffect(() => {
    void load();
  }, [load]);

  /* اشتقاقات ما بعد الإرجاعات الشرطية نفسها، هنا قبلها لأن جسم الحفظ (خطاف)
   * يُبنى قبل أي إرجاع. */
  const earlyTwoBoxes = (figures?.boxes.filter(box => box.status === "active").length ?? 0) > 1;
  const earlyAmountFils = amountText.length === 0 ? null : parseJodInputToFils(amountText);
  const earlyBackTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : "/manage/activity";
  const reconBackTo =
    fromPath !== null && fromPath.startsWith("/manage/reconcile") ? fromPath : "/manage/reconcile";
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — بنّاء واحد
   * يستعمله الإرسال وطلب الأثر (مصروف أو تصحيحه). null ما دامت الحقول
   * الإلزامية ناقصة (مبلغ، تصنيف، مدفوع «جزئي»، مبلغ توصيل صالح). */
  const buildBody = useCallback((): Record<string, unknown> | null => {
    if (earlyAmountFils === null || earlyAmountFils <= 0 || category === null) return null;
    if (deliveryText.length > 0 && parseJodInputToFils(deliveryText) === null) return null;
    if (payment === "partial" && (paidText.length === 0 || parseJodInputToFils(paidText) === null)) {
      return null;
    }
    const deliveryFils = deliveryText.length === 0 ? 0 : parseJodInputToFils(deliveryText);
    return {
      requestId: requestId.current,
      amountFils: earlyAmountFils,
      category,
      ...(deliveryFils !== null && deliveryFils > 0 ? { deliveryCostFils: deliveryFils } : {}),
      payment: reconMode
        ? ({ type: "full" } as const)
        : payment === "partial"
          ? { type: "partial" as const, paidFils: parseJodInputToFils(paidText)! }
          : ({ type: payment } as { type: "full" } | { type: "credit" }),
      ...(payment !== "credit" || reconMode
        ? { source: resolveSource({ twoBoxes: earlyTwoBoxes, personal, source }) }
        : {}),
      ...((payment === "credit" || payment === "partial") && supplier.trim().length > 0
        ? { supplierName: supplier.trim() }
        : {}),
      ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
      ...(note.trim().length > 0 ? { note: note.trim() } : {}),
      /* ر4: الربط بالدفعة في وضع المراجعة؛ وPS-11 (د4): تحديد «هذا هو موعد». */
      ...(reviewMode && reviewScheduleId !== null && reviewDueOn !== null
        ? { paymentOccurrence: { scheduleId: reviewScheduleId, dueOn: reviewDueOn } }
        : suggestionEligible && useSuggestion && suggestion !== null
          ? { paymentOccurrence: { scheduleId: suggestion.scheduleId, dueOn: suggestion.dueOn } }
          : {}),
    };
  }, [
    earlyAmountFils,
    category,
    deliveryText,
    payment,
    paidText,
    reconMode,
    earlyTwoBoxes,
    personal,
    source,
    supplier,
    dateText,
    note,
    reviewMode,
    reviewScheduleId,
    reviewDueOn,
    suggestionEligible,
    useSuggestion,
    suggestion,
    requestId,
  ]);
  const input = useCallback((): Record<string, unknown> | null => buildBody(), [buildBody]);
  const send = useCallback(
    async (_body: Record<string, unknown>): Promise<ExpenseSaveResult> => {
      const body = buildBody();
      if (body === null) throw new Error("E-AMOUNT");
      if (correctId !== null) {
        const outcome = await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            amountFils: body.amountFils,
            category: body.category,
            ...(body.deliveryCostFils === undefined ? {} : { deliveryCostFils: body.deliveryCostFils }),
            payment: body.payment,
            ...(body.supplierName === undefined ? {} : { supplierName: body.supplierName }),
            ...(body.source === undefined ? {} : { source: body.source }),
            ...(dateText.length > 0 ? { effectiveOn: dateText } : {}),
            ...(note.trim().length > 0 ? { note: note.trim() } : {}),
          },
        });
        return { kind: "correct", operationId: outcome.result.operationId };
      }
      const outcome = await recordExpense(body as never);
      return { kind: "saved", operationId: outcome.result.operationId };
    },
    [buildBody, correctId, dateText, note, requestId],
  );
  const form = useManageForm<ExpenseSaveResult>({
    kind: correctId !== null ? "correct" : "expense",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/expense",
      values: [
        amountText,
        category,
        deliveryText,
        payment,
        paidText,
        personal,
        source,
        supplier,
        dateText,
        note,
      ],
      restore: values => {
        setAmountText(values[0] as typeof amountText);
        setCategory(values[1] as typeof category);
        setDeliveryText(values[2] as typeof deliveryText);
        setPayment(values[3] as typeof payment);
        setPaidText(values[4] as typeof paidText);
        setPersonal(values[5] as typeof personal);
        setSource(values[6] as typeof source);
        setSupplier(values[7] as typeof supplier);
        setDateText(values[8] as typeof dateText);
        setNote(values[9] as typeof note);
      },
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
      const target = reconMode ? reconBackTo : earlyBackTo;
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «سُجّل الدفع» للمصروف المربوط بموعد
       * دفع، و«تراجع» للعملية المفردة؛ وف18: معها «الرصيد الجديد». */
      announceSave({
        text: reviewMode && reviewScheduleId !== null && reviewDueOn !== null ? "payment" : "saved",
        undo: { type: "operations", operationIds: [result.operationId] },
        target,
        silent: reconMode,
        detail: boxesAfterDetail(rawEffectRef.current) ?? undefined,
      });
      navigate(withSavedOperations(target, [result.operationId], "payment"));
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
          <Button action="secondary" block onClick={() => navigate(fromPath ?? "/")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const twoBoxes = earlyTwoBoxes;
  const amountFils = earlyAmountFils;
  const backTo = earlyBackTo;

  /** الحفظ: فحص الحقول الإلزامية بجانب خانتها، ثم إرسال واحد بالقالب. */
  function onSave(): void {
    if (amountFils === null || amountFils <= 0) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    /* #28 (المرحلة 2-أ): مبلغ توصيل غير صالح = E-AMOUNT ووقف الحفظ —
     * لا يُرسل طلب ولا تُرمى القيمة بصمت. */
    if (deliveryText.length > 0 && parseJodInputToFils(deliveryText) === null) {
      setAmountError(t("E-AMOUNT"));
      return;
    }
    if (category === null) {
      /* ن2: الرسالة عند الحقل الناقص + التركيز عليه — لا كلمة «التصنيف»
       * وحدها آخر الصفحة، ولا افتراض تصنيف (G-08). */
      setCategoryError(t("E-CATEGORY"));
      categoryRef.current?.scrollIntoView?.({ block: "center" });
      categoryRef.current?.querySelector("input")?.focus();
      return;
    }
    if (payment === "partial" && (paidText.length === 0 || parseJodInputToFils(paidText) === null)) {
      setPaidError(t("E-AMOUNT"));
      return;
    }
    if ((payment === "credit" || payment === "partial") && supplier.trim().length === 0) {
      setSupplierError(t("E-NAME-REQUIRED"));
      return;
    }
    setAmountError(null);
    setPaidError(null);
    setCategoryError(null);
    setSupplierError(null);
    void form.submit();
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("op.expense")}
        operations={refused}
        testId="manage-expense"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* أمر أساس القالب (البند 6): النموذج على القالب المشترك — سؤال واحد
   * (ف18)، و«الملاحظة» حقل نادر تحت «إظهار المزيد». ن2: الزر لا يُعطّل
   * لنقص تصنيف أو مبلغ — الفحص عند الضغط برسالة عند الحقل الناقص. */
  const serverAmountError = form.fieldError("amount");
  const serverCategoryError = form.fieldError("category");
  const noteField = (
    <div className="micro-manage-field">
      <label className="micro-manage-field__label" htmlFor="manage-expense-note">
        {t("f.note")}
      </label>
      <input
        id="manage-expense-note"
        data-testid="manage-expense-note"
        type="text"
        value={note}
        onChange={event => setNote(event.target.value)}
        className="micro-manage-field__input"
      />
    </div>
  );
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("op.expense")}
      question={t(correctId !== null ? "q.correct" : "q.expense")}
      mainLabel={t("a.save")}
      onMain={onSave}
      more={noteField}
      moreTestId="manage-expense-more"
      dirty={dirty}
      onBack={() => navigate(reconMode ? reconBackTo : backTo)}
      testId="manage-expense-form"
    >
      {/* 1. المبلغ — التركيز التلقائي. */}
      <AmountField
        label={t("f.amount")}
        value={amountText}
        autoFocus
        error={amountError ?? serverAmountError}
        testId="manage-expense-amount"
        onTextChange={text => {
          setAmountText(text);
          setAmountError(null);
        }}
      />

      {/* 2. التصنيف (R-10 بلا «توصيل طلب») — بلا افتراضي (G-08). */}
      <div className="micro-manage-field">
        <span className="micro-manage-field__label">{t("f.category")}</span>
        <div
          className="micro-manage-choice"
          role="radiogroup"
          data-testid="manage-expense-category"
          ref={categoryRef}
        >
          {CATEGORIES.map(key => (
            <label key={key} className="micro-manage-choice__option">
              <input
                type="radio"
                name="expense-category"
                checked={category === key}
                onChange={() => {
                  setCategory(key);
                  setCategoryError(null);
                  /* PS-11: تصنيف جديد — التحديد القديم يسقط، واقتراح
                   * التصنيف الجديد يُطلب (إن كان النموذج مؤهلاً). */
                  setUseSuggestion(false);
                  setSuggestion(null);
                  if (suggestionEligible) {
                    const seq = ++suggestionSeq.current;
                    fetchExpenseOccurrenceSuggestion(key)
                      .then(response => {
                        if (suggestionSeq.current !== seq) return;
                        setSuggestion(response.occurrence);
                      })
                      .catch(() => undefined);
                  }
                }}
                data-testid={`manage-expense-category-${key}`}
              />
              <span>{t(key)}</span>
            </label>
          ))}
        </div>
        {categoryError !== null || serverCategoryError !== undefined ? (
          <p className="micro-manage-field__error" role="alert" data-testid="manage-expense-category-error">
            {categoryError ?? serverCategoryError}
          </p>
        ) : null}
      </div>
      {/* PS-11 (د4): خيار الموعد المقترح — غير محدد دائماً عند ظهوره،
       * وتحديده وحده يربط الحفظ بالدفعة (لا إغلاق تلقائي). */}
      {suggestionEligible && suggestion !== null ? (
        <label className="micro-manage-check" data-testid="manage-expense-occurrence">
          <input
            type="checkbox"
            checked={useSuggestion}
            onChange={event => setUseSuggestion(event.target.checked)}
          />
          <span>
            {fill("d.occurrence_option", {
              name: suggestion.name,
              date: formatDateR21(suggestion.dueOn),
            })}
          </span>
        </label>
      ) : null}

      {/* 3. تكلفة التوصيل — ظاهرة دائمًا (قرار صاحب المنتج؛ تدقيق L1:
       * G-21 يخفي الحقول 4 و5 و7 فقط — هذه دائمة حتى بالمطابقة). */}
      <AmountField
        label={t("f.delivery_cost")}
        value={deliveryText}
        testId="manage-expense-delivery"
        onTextChange={setDeliveryText}
      />

      {/* 4. الدفع + 5. المصدر + 6. المورد — مخفية بالمطابقة (G-21). */}
      {!reconMode ? (
        <>
          <ChoiceGroup<PaymentChoice>
            /* #54 (المرحلة 2-ج): عنوان المجموعة بالنص المعتمد —
             * «كيف دفعت؟» (الخيارات كما هي). */
            label={t("f.how_paid")}
            value={payment}
            onChange={setPayment}
            testId="manage-expense-payment"
            options={[
              { value: "full", label: t("f.pay_full") },
              { value: "credit", label: t("f.pay_credit") },
              { value: "partial", label: t("f.pay_partial") },
            ]}
          />
          {payment === "partial" ? (
            <AmountField
              label={t("f.paid_amount")}
              value={paidText}
              error={paidError ?? undefined}
              testId="manage-expense-paid"
              onTextChange={text => {
                setPaidText(text);
                setPaidError(null);
              }}
            />
          ) : null}
          {payment !== "credit" ? (
            <SourcePicker
              twoBoxes={twoBoxes}
              personal={personal}
              onPersonalChange={setPersonal}
              source={source}
              onSourceChange={setSource}
              testId="manage-expense-source"
            />
          ) : null}
          {payment === "credit" || payment === "partial" ? (
            <NameField
              label={t("f.supplier")}
              value={supplier}
              error={supplierError}
              testId="manage-expense-supplier"
              onTextChange={text => {
                setSupplier(text);
                setSupplierError(null);
              }}
              suggestions={nameSuggestions}
            />
          ) : null}
        </>
      ) : null}

      {/* 7. C-04 التاريخ — مخفي بالمطابقة. */}
      {!reconMode ? (
        <DateLine value={dateText} onChange={setDateText} max={today} testId="manage-expense-date" />
      ) : null}
    </ManageFormFrame>
  );
}
