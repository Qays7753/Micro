/**
 * M5.8 (Manage v2 phase 5 — UX §2.0 C-02/C-03/C-04 + نماذج P-60…P-68):
 * أجزاء النماذج المشتركة — عقد واحد لكل نموذج عملية:
 *
 *  - BoxPicker (C-02): اختيار الصندوق — مخفي تمامًا مع صندوق واحد؛
 *    صندوقان: خيارا «نقد»/«حساب» والافتراضي آخر صندوق استُخدم (من
 *    موديول القراءة — لا ذاكرة محلية).
 *  - SourcePicker (C-03): مصدر الدفع — صندوق واحد: مفتاح «من مالي
 *    الشخصي» وحده؛ صندوقان: ثلاثة خيارات (نقد/حساب/مال شخصي).
 *  - DateLine (C-04): سطر التاريخ المطوي — «التاريخ: اليوم» وبعده
 *    «التاريخ: {date}»؛ بلا تواريخ مستقبلية (R-26).
 *  - ChoiceGroup: مجموعة خيارات حصرية بعنوان (أسئلة الفلوس والدفع).
 *
 * كل مكوّن عرض خالص: لا رياضيات ولا نص حرفي — التسميات من الكتالوج
 * والقيم تملكها الصفحة الأم.
 */
import { useId } from "react";
import { t } from "@/application/manage/strings";
import { formatDateR21 } from "@/application/manage/presentation";
import { todayInAmman } from "@/application/time";

/** نوع الصندوق (R-9: نوع واحد لكل مشروع). */
export type BoxKind = "cash" | "account";

/** تسمية الصندوق من الكتالوج. */
export function boxLabel(kind: BoxKind): string {
  return kind === "cash" ? t("f.cash") : t("f.account");
}

/** C-02 — اختيار الصندوق: يظهر بصندوقين فقط (الافتراضي آخر مستخدم). */
export function BoxPicker(props: { value: BoxKind; onChange: (kind: BoxKind) => void; testId?: string }) {
  const groupId = useId();
  return (
    <div className="micro-manage-field" data-testid={props.testId}>
      <span className="micro-manage-field__label" id={groupId}>
        {t("f.box")}
      </span>
      <div className="micro-manage-choice" role="radiogroup" aria-labelledby={groupId}>
        {(["cash", "account"] as const).map(kind => (
          <label key={kind} className="micro-manage-choice__option">
            <input
              type="radio"
              name={groupId}
              checked={props.value === kind}
              onChange={() => props.onChange(kind)}
              data-testid={`${props.testId ?? "manage-box"}-${kind}`}
            />
            <span>{boxLabel(kind)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** C-03 — مصدر الدفع: «cash» | «account» | «personal». */
export type PaymentSource = BoxKind | "personal";

/**
 * C-03 — مصدر الدفع. صندوق واحد: مفتاح «من مالي الشخصي» (مطفأ = من
 * الصندوق — المال الشخصي دائمًا على النقد R-18 والتفصيل مخفي عن
 * المستخدم). صندوقان: ثلاثة خيارات والافتراضي آخر صندوق استُخدم.
 */
export function SourcePicker(props: {
  twoBoxes: boolean;
  /** مع صندوق واحد: صحيح = من مالي الشخصي. */
  personal: boolean;
  onPersonalChange: (personal: boolean) => void;
  /** مع صندوقين: الخيار الحالي (نقد/حساب/مال شخصي). */
  source: PaymentSource;
  onSourceChange: (source: PaymentSource) => void;
  testId?: string;
}) {
  const groupId = useId();
  if (!props.twoBoxes) {
    return (
      <label className="micro-manage-check" data-testid={props.testId}>
        <input
          type="checkbox"
          checked={props.personal}
          onChange={event => props.onPersonalChange(event.target.checked)}
        />
        <span>{t("f.personal_money")}</span>
      </label>
    );
  }
  return (
    <div className="micro-manage-field" data-testid={props.testId}>
      <span className="micro-manage-field__label" id={groupId}>
        {/* #54 (المرحلة 2-ج): عنوان المجموعة بالنص المعتمد — «من أين
         * دفعت؟» (الخيارات كما هي؛ ومفتاح الصندوق الواحد خيار لا عنوان
         * فيبقى «من مالي الشخصي»). */}
        {t("f.where_from")}
      </span>
      <div className="micro-manage-choice" role="radiogroup" aria-labelledby={groupId}>
        {(["cash", "account", "personal"] as const).map(source => (
          <label key={source} className="micro-manage-choice__option">
            <input
              type="radio"
              name={groupId}
              checked={props.source === source}
              onChange={() => props.onSourceChange(source)}
              data-testid={`${props.testId ?? "manage-source"}-${source}`}
            />
            <span>{source === "personal" ? t("f.personal_money") : boxLabel(source as BoxKind)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** حلّ قيمة C-03 النهائية للمصدر (صندوق واحد: صندوق أو مال شخصي). */
export function resolveSource(input: {
  twoBoxes: boolean;
  personal: boolean;
  source: PaymentSource;
}): PaymentSource {
  if (input.twoBoxes) return input.source;
  return input.personal ? "personal" : "cash";
}

/** C-04 — سطر التاريخ: مطوي «التاريخ: اليوم»، وبعد التغيير منتقي التاريخ. */
export function DateLine(props: {
  value: string;
  onChange: (date: string) => void;
  /** أقصى تاريخ مسموح (بلا مستقبل — R-26)؛ الافتراضي اليوم. */
  max?: string;
  testId?: string;
}) {
  const inputId = useId();
  const today = props.max ?? todayInAmman();
  return (
    <div className="micro-manage-field" data-testid={props.testId}>
      <label className="micro-manage-field__label" htmlFor={inputId}>
        {props.value.length === 0 ? t("t.date_today") : fillDate(props.value)}
      </label>
      <input
        id={inputId}
        data-testid={`${props.testId ?? "manage-date"}-input`}
        type="date"
        value={props.value}
        max={today}
        onChange={event => props.onChange(event.target.value)}
        className="micro-manage-field__input"
      />
    </div>
  );
}

/** «التاريخ: {date}» — تركيب نص الكتالوج بقيمة التاريخ بصيغة R-21
 *  (#54: كان يعرض 2026-12-25 الخام فيظهر 25/12/2026). */
export function fillDate(date: string): string {
  return t("t.date_value").replace("{date}", formatDateR21(date));
}

/** مجموعة خيارات حصرية بعنوان (أسئلة الفلوس والدفع — P-60/P-64/P-68). */
export function ChoiceGroup<T extends string>(props: {
  label: string;
  /** سؤال الصفحة نفسه: يبقى للقارئ الشاشي وحده كي لا يُقال السؤال مرتين. */
  labelHidden?: boolean;
  value: T;
  options: Array<{ value: T; label: string; testId?: string }>;
  onChange: (value: T) => void;
  testId?: string;
}) {
  const groupId = useId();
  return (
    <div className="micro-manage-field" data-testid={props.testId}>
      <span
        className={`micro-manage-field__label${props.labelHidden === true ? " micro-visually-hidden" : ""}`}
        id={groupId}
      >
        {props.label}
      </span>
      <div className="micro-manage-choice" role="radiogroup" aria-labelledby={groupId}>
        {props.options.map(option => (
          <label key={option.value} className="micro-manage-choice__option">
            <input
              type="radio"
              name={groupId}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
              data-testid={option.testId ?? `${props.testId ?? "manage-choice"}-${option.value}`}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
