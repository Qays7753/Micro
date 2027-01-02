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
 *
 * أمر أساس القالب 2/1/2027 (البند 6): النموذج على القالب المشترك — سطر
 * «ماذا سيتغير» فوق الزر بجسم الحفظ نفسه، وحقيقة الشبكة من useManageSave،
 * وسؤال واحد أعلى الصفحة.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useBeforeUnloadGuard } from "@/components/forms/useBeforeUnloadGuard";
import { useFormDirty } from "@/components/forms/useFormDirty";
import { AmountField } from "@/components/manage/AmountField";
import { NameField } from "@/components/manage/NameField";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { DateLine } from "@/components/manage/opFormParts";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { jodInputText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  addPriorBalance,
  correctOperation,
  fetchNameSuggestions,
  fetchOperationDetails,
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
  /* R-25/T55: مفتاح الطلب لكل محاولة حفظ — إعادة المحاولة لا تكرر. */
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `prior-${Math.random()}`);
  const [formResetToken, setFormResetToken] = useState(0);
  /* ت4 (أمر المالك 28/12/2026 — live-trial-round1): حماية النموذج من
   * الفقد الصامت عند التحديث/الإغلاق — dirty بلقطة بعد اكتمال التعبئة
   * (formResetToken يرتفع عندها فالقيم المعبأة تلقائياً ليست إدخالاً). */
  const dirty = useFormDirty([direction, name, amountText, dateText], formResetToken);
  useBeforeUnloadGuard(dirty);
  /* أمر أساس القالب (البند 6): جسم الحفظ كما يُرسل حرفياً — الإرسال
   * والأثر بالبنّاء نفسه؛ null ما دام الاسم أو المبلغ ناقصاً. */
  const input = useCallback((): Record<string, unknown> | null => {
    if (name.trim().length === 0 || amountText.length === 0) return null;
    const fils = parseJodInputToFils(amountText);
    if (fils === null) return null;
    const originOn = dateText.length === 0 ? undefined : dateText;
    if (correctId !== null && correctOriginal !== null) {
      return {
        requestId: requestId.current,
        operationId: correctId,
        inputs: {
          direction,
          counterpartyName: name.trim(),
          amountFils: fils,
          ...(originOn === undefined ? {} : { originOn }),
        },
      };
    }
    return {
      requestId: requestId.current,
      direction,
      counterpartyName: name.trim(),
      amountFils: fils,
      originOn,
    };
  }, [name, amountText, dateText, correctId, correctOriginal, direction, requestId]);
  const send = useCallback(
    async (body: Record<string, unknown>): Promise<{ operationId: string | null }> => {
      if (correctId !== null && correctOriginal !== null) {
        const outcome = await correctOperation(body as never);
        return { operationId: outcome.result.operationId };
      }
      await addPriorBalance(body as never);
      return { operationId: null };
    },
    [correctId, correctOriginal],
  );
  const form = useManageForm<{ operationId: string | null }>({
    kind: correctId !== null ? "correct" : "add-prior-balance",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/prior",
      values: [direction, name, amountText, dateText],
      restore: values => {
        setDirection(values[0] as typeof direction);
        setName(values[1] as typeof name);
        setAmountText(values[2] as typeof amountText);
        setDateText(values[3] as typeof dateText);
      },
    },
    input,
    send,
    onSaved: result => {
      if (result.operationId !== null) {
        /* #50: بعد التعديل تظهر العملية الجديدة غير ملغاة (replace)؛ وت2:
         * «تم الحفظ» وحدها بلا تراجع. */
        announceSave({ text: "saved", target: `/manage/activity/${result.operationId}` });
        navigate(`/manage/activity/${result.operationId}`, { replace: true });
        return;
      }
      /* أمر «تم الحفظ» مع «تراجع» (ت2): «تم الحفظ» وحدها بلا تراجع. */
      announceSave({ text: "saved", target: backTo });
      navigate(backTo);
    },
  });
  /* #30 (المرحلة 2-ج): رفض تعديل مكسور للتوازن — P-80 بقائمة الحركات. */
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    const blocked = blockingOperationsOf(form.saveState.error);
    if (blocked !== null) setRefused(blocked);
  }, [form.saveState.status, form.saveState.error]);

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

  function onSave(): void {
    /* التحقق المحلي: الاسم إلزامي والمبلغ صالح (الخادم يعيد التحقق من كل
     * شيء — هذا عرض الأخطاء تحت الحقول C-08). */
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
    void form.submit();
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
  return (
    <ManageFormFrame
      {...form.frame}
      title={title}
      question={t(correctId !== null ? "q.correct" : "q.prior")}
      mainLabel={t("a.save")}
      onMain={onSave}
      dirty={dirty}
      onBack={() => navigate(backTo)}
      testId="manage-prior-form"
    >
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
    </ManageFormFrame>
  );
}
