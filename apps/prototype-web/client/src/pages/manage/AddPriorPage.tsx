/**
 * M5.6 (UX P-46 «إضافة مستحق سابق أو التزام سابق» + §5 OP-ADD-PRIOR-
 * BALANCE): تسجيل مبلغ من قبل استخدام النظام للمتابعة فقط — Q2/Q3 بلا
 * حركة فلوس. C-05 الاسم (إلزامي) + C-01 المبلغ + C-04 تاريخ النشوء
 * (الافتراضي اليوم، لا مستقبل) + جملة «لا يؤثر على ربح الفترة».
 *
 * ورقة عمق كاملة. العنوان = نص الزر الذي فتحها (?direction=).
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { AmountField } from "@/components/manage/AmountField";
import { NameField } from "@/components/manage/NameField";
import { DateLine } from "@/components/manage/opFormParts";
import { t } from "@/application/manage/strings";
import { manageErrorText, parseJodInputToFils } from "@/application/manage/presentation";
import {
  addPriorBalance,
  fetchNameSuggestions,
  isNetworkFailure,
  type ManageWriteOutcome,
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
  const direction = new URLSearchParams(search).get("direction") === "by_me" ? "by_me" : "to_me";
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

  const title = direction === "to_me" ? t("a.add_prior") : t("a.add_prior_payable");

  /* C-05 (تدقيق H2): الأسماء السابقة بلا أثر أعمال — الفشل الصامت. */
  useEffect(() => {
    fetchNameSuggestions()
      .then(response => setNameSuggestions(response.names))
      .catch(() => undefined);
  }, []);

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
      const outcome: ManageWriteOutcome = await addPriorBalance({
        requestId: requestId.current,
        direction,
        counterpartyName: name.trim(),
        amountFils: fils,
        originOn,
      });
      if (outcome.outcome === "applied" || outcome.outcome === "replay") {
        navigate(`/manage/balances?tab=${direction}`);
        return;
      }
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFormError(t("E-OFFLINE"));
      } else {
        setFormError(manageErrorText(error));
      }
    }
    setSaving(false);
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
        <Button action="quiet" block onClick={() => navigate(`/manage/balances?tab=${direction}`)}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
