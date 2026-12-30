/**
 * M5.6 (UX P-46 «إضافة مستحق سابق أو التزام سابق» + §5 OP-ADD-PRIOR-
 * BALANCE): تسجيل مبلغ من قبل استخدام النظام للمتابعة فقط — Q2/Q3 بلا
 * حركة فلوس. C-05 الاسم (إلزامي) + C-01 المبلغ + C-04 تاريخ النشوء
 * (الافتراضي اليوم، لا مستقبل) + جملة «لا يؤثر على ربح الفترة».
 *
 * ورقة عمق كاملة. العنوان = نص الزر الذي فتحها (?direction=).
 *
 * #5 (المرحلة 2-ج): وضع التصحيح (?correct=) — الاتجاه والاسم والمبلغ
 * وتاريخ النشوء من الحركة الأصلية، وسطر التاريخ ظاهر، والحفظ OP-CORRECT
 * (originOn يبقى الأصلي ما لم يغيّره المستخدم — يحقنه الخادم).
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { NameField } from "@/components/manage/NameField";
import { DateLine } from "@/components/manage/opFormParts";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { jodInputText, manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  addPriorBalance,
  correctOperation,
  fetchNameSuggestions,
  fetchOperationDetails,
  isNetworkFailure,
  type ManageWriteOutcome,
  type OperationVersion,
} from "@/application/manage/api";

/** ن2 (المرحلة 2-أ): تركيز الحقل الناقص وتمرير الشاشة إليه — الرسالة عند
 * الحقل واليد تصل إليه مباشرة (نمط scrollIntoView القائم في المتتبع). */
function focusMissingField(testId: string): void {
  const node = document.querySelector(`[data-testid="${testId}"]`);
  node?.scrollIntoView?.({ block: "center" });
  (node as HTMLElement | null)?.focus?.();
}

export default function AddPriorPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const [direction, setDirection] = useState<"to_me" | "by_me">(
    params.get("direction") === "by_me" ? "by_me" : "to_me",
  );
  const correctId = params.get("correct");
  /* #42 (المرحلة 2-ج): وجهة العودة بعد الحفظ — الصفحة المصدر (قائمة
   * المستحقات بتبويبها غالباً) إن وصلت صالحة، وإلا القائمة بتبويب
   * الاتجاه كما اليوم. */
  const fromPath = params.get("from");
  const backTo =
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/balances?tab=${direction}`;
  /* #5 (المرحلة 2-ج): وضع التصحيح — الحركة الأصلية تعبّئ الحقول. */
  const [correctOriginal, setCorrectOriginal] = useState<OperationVersion | null>(null);
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const [name, setName] = useState("");
  /* C-05/R-14 (تدقيق H2): الأسماء السابقة — قراءة واحدة عند الفتح. */
  const [nameSuggestions, setNameSuggestions] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateText, setDateText] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /* R-25/T55: مفتاح الطلب لكل محاولة حفظ — إعادة المحاولة لا تكرر. */
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `prior-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  useBeforeUnloadGuard(useFormDirty([direction, name, amountText, dateText], formResetToken));

  const title = direction === "to_me" ? t("a.add_prior") : t("a.add_prior_payable");

  /* C-05 (تدقيق H2): الأسماء السابقة بلا أثر أعمال — الفشل الصامت. */
  useEffect(() => {
    fetchNameSuggestions()
      .then(response => setNameSuggestions(response.names))
      .catch(() => undefined);
  }, []);

  /* #5 (المرحلة 2-ج): وضع التصحيح — الاتجاه والاسم والمبلغ وتاريخ النشوء
   * من الحركة الأصلية (inputs المحفوظة، واحتياط أعمدة العرض للصفوف
   * القديمة)؛ سطر التاريخ ظاهر دائماً كما في النموذج الجديد. */
  useEffect(() => {
    if (correctId === null) return;
    let cancelled = false;
    fetchOperationDetails(correctId)
      .then(details => {
        if (cancelled) return;
        setCorrectOriginal(details);
        const originalDirection = details.variant === "by_me" ? "by_me" : "to_me";
        setDirection(originalDirection);
        const inputs = details.inputs;
        if (inputs !== null) {
          if (inputs.direction === "to_me" || inputs.direction === "by_me") {
            setDirection(inputs.direction);
          }
          if (typeof inputs.counterpartyName === "string" && inputs.counterpartyName.length > 0) {
            setName(inputs.counterpartyName);
          } else if (details.name !== null) {
            setName(details.name);
          }
          if (typeof inputs.amountFils === "number" && inputs.amountFils > 0) {
            setAmountText(jodInputText(inputs.amountFils));
          }
          if (typeof inputs.originOn === "string" && inputs.originOn.length > 0) {
            setDateText(inputs.originOn);
          } else {
            setDateText(details.effectiveOn);
          }
        } else {
          if (details.name !== null) setName(details.name);
          if (details.amountText !== null) {
            setAmountText(details.amountText.replace(` ${t("l.currency")}`, ""));
          }
          setDateText(details.effectiveOn);
        }
        setFormResetToken(token => token + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [correctId]);

  async function onSave(): Promise<void> {
    /* التحقق المحلي: الاسم إلزامي والمبلغ صالح والتاريخ قانوني (الخادم
     * يعيد التحقق من كل شيء — هذا عرض الأخطاء تحت الحقول C-08). */
    if (name.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      focusMissingField("manage-prior-name");
      return;
    }
    const fils = parseJodInputToFils(amountText);
    if (amountText.length === 0 || fils === null) {
      setAmountError(t("E-AMOUNT"));
      focusMissingField("manage-prior-amount");
      return;
    }
    /* تدقيق ما بعد التنفيذ H4: C-04 (DateLine بأقصى اليوم) يمنع المستقبل
     * من الواجهة والخادم يعيد التحقق (E-FUTURE-DATE من الخادم عندئذ) —
     * كان هنا فحص ميت لا يتحقق أبدًا (originOn لا يكون null). */
    const originOn = dateText.length === 0 ? undefined : dateText;
    setSaving(true);
    setFormError(null);
    try {
      /* #5 (المرحلة 2-ج): وضع التصحيح — الحفظ OP-CORRECT (originOn يبقى
       * الأصلي ما لم يغيّره المستخدم؛ الخادم يحقن تاريخ الأصل). */
      if (correctId !== null && correctOriginal !== null) {
        const outcome: ManageWriteOutcome = await correctOperation({
          requestId: requestId.current,
          operationId: correctId,
          inputs: {
            direction,
            counterpartyName: name.trim(),
            amountFils: fils,
            ...(originOn === undefined ? {} : { originOn }),
          },
        });
        /* #50: بعد التعديل تظهر العملية الجديدة غير ملغاة (replace). */
        /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم الحفظ» وحدها بلا تراجع. */
        announceSave({ text: "saved", target: `/manage/activity/${outcome.result.operationId}` });
        navigate(`/manage/activity/${outcome.result.operationId}`, { replace: true });
        return;
      }
      const outcome: ManageWriteOutcome = await addPriorBalance({
        requestId: requestId.current,
        direction,
        counterpartyName: name.trim(),
        amountFils: fils,
        originOn,
      });
      if (outcome.outcome === "applied" || outcome.outcome === "replay") {
        /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم الحفظ» وحدها بلا تراجع
         * (المستحق السابق من جدول «تم الحفظ» وحدها). */
        announceSave({ text: "saved", target: backTo });
        navigate(backTo);
        return;
      }
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFormError(t("E-OFFLINE"));
      } else {
        setFormError(manageErrorText(error));
        /* #30 (المرحلة 2-ج): رفض التعديل المكسور للتوازن — P-80 المشترك. */
        const blocked = blockingOperationsOf(error);
        if (blocked !== null) setRefused(blocked);
      }
    }
    setSaving(false);
  }

  /* #30 (المرحلة 2-ج) — P-80 رفض التعديل (المكوّن المشترك). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={title}
        operations={refused}
        testId="manage-prior"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  /* ن2 (المرحلة 2-أ): الزر لا يُعطَّل لنقص حقل — الفحص داخل الحفظ
   * برسالة عند الحقل الناقص (E-NAME-REQUIRED/E-AMOUNT الموجودَين) مع
   * انتقال التركيز إليه. */
  const saveDisabled = saving;

  return (
    <div className="micro-manage-sheet" dir="rtl">
      {/* 1. العنوان = نص الزر اللي فتحها. */}
      <h1 className="micro-manage-sheet__title">{title}</h1>
      <div className="micro-manage-sheet__body">
        {/* 2. C-05 «الاسم» — باقتراحات الأسماء السابقة (تدقيق H2). */}
        <NameField
          label={t("f.name")}
          value={name}
          error={nameError}
          testId="manage-prior-name"
          autoFocus
          onTextChange={text => {
            setName(text);
            setNameError(null);
          }}
          suggestions={nameSuggestions}
        />

        {/* 3. C-01 «المبلغ». */}
        <AmountField
          label={t("f.amount")}
          value={amountText}
          error={amountError ?? undefined}
          testId="manage-prior-amount"
          onTextChange={text => {
            setAmountText(text);
            setAmountError(null);
          }}
        />

        {/* 4. C-04 تاريخ النشوء (الافتراضي اليوم، لا مستقبل — تدقيق H4:
         * كان الحقل معنونًا «تاريخ التسليم الفعلي» بإدخال تاريخ مجرد). */}
        <DateLine
          value={dateText}
          onChange={date => {
            setDateText(date);
            setDateError(null);
          }}
          testId="manage-prior-date"
        />
        {dateError ? (
          <p className="micro-manage-field__error" role="alert">
            {dateError}
          </p>
        ) : null}

        {/* 5. «لا يؤثر على ربح الفترة». */}
        <p className="micro-manage-card__line micro-manage-card__line--secondary">{t("l.prior_no_profit")}</p>
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block disabled={saveDisabled} loading={saving} onClick={() => void onSave()}>
          {t("a.save")}
        </Button>
        {/* تدقيق (§1.2 — فئة L10): كل ورقة فيها «رجوع» — كان الحفظ المخرج
         * الوحيد لـP-46؛ الرجوع إلى تبويب الفتح (لك/عليك) بلا تسجيل. */}
        <Button action="quiet" block onClick={() => navigate(backTo)}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
