/**
 * M5.5 (UX P-40 «فصل الصندوقين» + §5 OP-SPLIT-BOXES): إعادة تفعيل الحساب
 * المدموج — «نقد» برصيده الحالي (§8 نص الخادم) + «مبلغ الحساب» C-01
 * (صفر مقبول: تفعيل بلا قيد T59)؛ التأكيد → OP-SPLIT-BOXES ← P-37
 * بصندوقين. نقد مجهول ← E-MERGE-UNKNOWN + «ابدأ المطابقة» ← P-50.
 *
 * ورقة عمق كاملة. التحليل للإرسال وحده؛ E-SPLIT-AMOUNT يرد من الخادم
 * (المبلغ أكبر من رصيد النقد) ويُعرض برسالة §11 — لا مقارنة في العميل.
 *
 * أمر أساس القالب 2/1/2027 (البند 6 و8): على القالب المشترك — سطر «ماذا
 * سيتغير» فوق الزر بجسم الفصل نفسه، و«هذا الإجراء نهائي» قبله (الخادم
 * لا يعكس الفصل)، وحقيقة الشبكة من useManageSave.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { t } from "@/application/manage/strings";
import { manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import {
  fetchManageFiguresWithoutLists,
  classifyManageLoadFailure,
  splitManageBoxes,
  type ManageFiguresResponse,
} from "@/application/manage/api";

type SplitState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; figures: ManageFiguresResponse };

export default function BoxSplitPage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const [state, setState] = useState<SplitState>({ phase: "loading" });
  const [amountText, setAmountText] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  /* R-25/T55: مفتاح الطلب لكل محاولة — إعادة المحاولة لا تكرر الفصل. */
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `split-${Math.random()}`);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty([amountText]);
  useBeforeUnloadGuard(dirty);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", figures: await fetchManageFiguresWithoutLists() });
    } catch (error) {
      const failure = classifyManageLoadFailure(error);
      if (failure === "auth") {
        /* #26/#27: 401 ← تحديث الجلسة فتظهر بوابة الدخول الموجودة. */
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        /* 404 الموحّد: لا مشروع مالي بعد ← P-01 (R-24). */
        navigate("/manage/start");
        return;
      }
      /* #26/#27: انقطاع ← E-OFFLINE، و500/503 وكل ما عداهما ← رسالة
       * الخطأ مع إعادة المحاولة — بلا انتقال. */
      setState({ phase: "error", message: manageErrorText(error) });
    }
  }, [navigate, refreshSession]);
  useEffect(() => {
    void load();
  }, [load]);

  /* الصفر مقبول (تفعيل بلا قيد T59)؛ الفارغ يعطّل؛ غير الصالح E-AMOUNT. */
  function amountFils(): { fils: number | null; error: string | null } {
    if (amountText.length === 0) return { fils: null, error: null };
    const fils = parseJodInputToFils(amountText);
    if (fils === null) return { fils: null, error: t("E-AMOUNT") };
    return { fils, error: null };
  }

  const amountState = amountFils();

  /* أمر أساس القالب (البند 6): جسم الفصل كما يُرسل حرفياً؛ null ما دام
   * المبلغ فارغاً أو غير صالح (لا أثر قبله). */
  const form = useManageForm({
    kind: "split-boxes",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "boxes/split",
      values: [amountText],
      restore: values => {
        setAmountText(values[0] as typeof amountText);
      },
    },
    input: () =>
      amountState.fils === null ? null : { requestId: requestId.current, amountFils: amountState.fils },
    send: async body => splitManageBoxes(body as never),
    onSaved: () => navigate("/manage/boxes"),
  });

  function onConfirm(): void {
    if (amountState.error !== null) {
      setFieldError(amountState.error);
      return;
    }
    setFieldError(null);
    void form.submit();
  }

  if (state.phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <Notice tone="error" role="alert">
          {state.message}
        </Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("a.ok")}
        </Button>
      </div>
    );
  }

  const { figures } = state;
  const cashBox = figures.boxes.find(box => box.kind === "cash" && box.status === "active");
  /* نقد مجهول الافتتاح يمنع الفصل (E-MERGE-UNKNOWN — سابقة الدمج). */
  const blocked = figures.flags.unknownBalance;

  /* نقد مجهول الافتتاح يمنع الفصل: لا زر التأكيد أصلاً — الرسالة في
   * مكانها و«ابدأ المطابقة» و«رجوع»، كما كان (E-MERGE-UNKNOWN). */
  if (blocked) {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <h1 className="micro-manage-sheet__title">{t("a.split")}</h1>
        <div className="micro-manage-sheet__body">
          <p className="micro-manage-card__line">
            {t("f.cash")}:{" "}
            {cashBox === undefined || cashBox.balanceFils === null
              ? t("l.unknown_balance")
              : visibleMoneyText(cashBox.textDashboard ?? "")}
          </p>
          <p className="micro-manage-card__line">{t("E-MERGE-UNKNOWN")}</p>
          <div className="micro-manage-card__actions">
            <Button action="create" onClick={() => navigate("/manage/reconcile?from=%2Fmanage%2Fboxes")}>
              {t("a.start_recon")}
            </Button>
          </div>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="quiet" block onClick={() => navigate("/manage/boxes")}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }
  /* أمر أساس القالب (البند 6 و8): على القالب المشترك — السؤال، وسطر الأثر
   * (رصيد كل صندوق بعد الفصل من الخادم)، و«هذا الإجراء نهائي» قبل الزر.
   * الفارغ وحده يعطّل الزر؛ وغير الصالح يفعّل ويعرض E-AMOUNT (C-08).
   * رفض الخادم الذي لا يخص خانة يظهر فوق الزر بنص الكتالوج. */
  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.split")}
      question={t("q.split")}
      mainLabel={t("a.split")}
      onMain={onConfirm}
      mainDisabled={amountText.length === 0}
      formError={form.frame.formError ?? form.fieldError("box")}
      final
      dirty={dirty}
      onBack={() => navigate("/manage/boxes")}
      testId="manage-box-split"
    >
      {/* 1. «نقد» برصيده الحالي — نص الخادم (§8). */}
      <p className="micro-manage-card__line">
        {t("f.cash")}:{" "}
        {cashBox === undefined || cashBox.balanceFils === null
          ? t("l.unknown_balance")
          : visibleMoneyText(cashBox.textDashboard ?? "")}
      </p>
      {/* 2. «مبلغ الحساب» C-01 — صفر مقبول. */}
      <AmountField
        label={t("t.split_amount")}
        value={amountText}
        error={fieldError ?? form.fieldError("amount")}
        testId="manage-box-split-amount"
        onTextChange={text => {
          setAmountText(text);
          setFieldError(null);
        }}
      />
    </ManageFormFrame>
  );
}
