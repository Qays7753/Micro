/**
 * C-05 (تدقيق ما بعد التنفيذ H2/M13 — UX §2.0، المواصفة R-14): حقل الاسم
 * المشترك — «نص حر مع اقتراحات من الأسماء السابقة (R-14). المطابقة بعد
 * حذف المسافات». عرض خالص: الاقتراحات تُمرَّر جاهزة (الأسماء ذات الخطوط
 * المفتوحة أولًا في P-63 عبر collect-context، ثم الأسماء السابقة عبر
 * name-suggestions) والفلترة أثناء الكتابة تطبيع بسيط بالنصوص (حذف
 * المسافات من الطرفين ثم بداية مطابقة) — لا رياضيات ولا أعمال.
 *
 * «مح» → «محمد» (رحلة 3.2 خطوة 6): البداية بعد التطبيع تكفي للرحلة.
 * الخطأ تحت الحقل (§1.2/C-08) يبقى مسؤولية الصفحة عبر error.
 */
import { useId } from "react";
import { t } from "@/application/manage/strings";

export interface NameFieldProps {
  label: string;
  value: string;
  onTextChange: (text: string) => void;
  /** خطأ الحقل (C-08) — تحت الحقل. */
  error?: string | null;
  /** اسم برمجي للاختبار (data-testid). */
  testId?: string;
  /** تركيز تلقائي عند الفتح. */
  autoFocus?: boolean;
  /** الأسماء السابقة للاقتراح (C-05/R-14) — بترتيب الأولوية. */
  suggestions?: ReadonlyArray<string>;
  /** سطر ثانٍ للاقتراح (مثل «بقي {amount}» الخادمي في P-63). */
  suggestionMeta?: (name: string) => string | null;
  /** عند اختيار اقتراح (بعد تعبئة النص) — P-63 تعبّئ المبلغ كذلك. */
  onPickSuggestion?: (name: string) => void;
}

/** التطبيع (المطابقة بعد حذف المسافات): بلا مسافات إطلاقًا. */
function normalizeName(text: string): string {
  return text.replace(/\s+/g, "");
}

/** C-05: حقل الاسم مع اقتراحات الأسماء السابقة. */
export function NameField({
  label,
  value,
  onTextChange,
  error = null,
  testId,
  autoFocus = false,
  suggestions = [],
  suggestionMeta,
  onPickSuggestion,
}: NameFieldProps) {
  const inputId = useId();
  const trimmed = value.trim();
  const normalized = normalizeName(trimmed);
  /* الحقل الفارغ: أول 5 (الأولوية بالترتيب). المكتوب: المطابقة أولًا بعد
   * حذف المسافات، واستبعاد المطابقة التامة (لا اقتراح لما كُتب كاملًا). */
  const matches =
    trimmed.length === 0
      ? suggestions.slice(0, 5)
      : suggestions
          .filter(name => {
            const candidate = normalizeName(name);
            return candidate.length > 0 && candidate !== normalized && candidate.startsWith(normalized);
          })
          .slice(0, 5);
  return (
    <div className="micro-manage-field">
      <label className="micro-manage-field__label" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        data-testid={testId}
        type="text"
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        aria-autocomplete="list"
        onChange={event => onTextChange(event.target.value)}
        className="micro-manage-field__input"
      />
      {matches.length > 0 ? (
        <div
          className="micro-manage-picker"
          data-testid={testId === undefined ? undefined : `${testId}-suggestions`}
        >
          {matches.map(name => (
            <button
              key={name}
              type="button"
              className="micro-manage-picker__row"
              onClick={() => {
                onTextChange(name);
                onPickSuggestion?.(name);
              }}
            >
              <span className="micro-manage-line__desc">{name}</span>
              {suggestionMeta === undefined ? null : (
                <span className="micro-manage-line__meta">{suggestionMeta(name)}</span>
              )}
            </button>
          ))}
        </div>
      ) : null}
      {error === null ? null : (
        <p
          className="micro-manage-field__error"
          role="alert"
          data-testid={testId === undefined ? undefined : `${testId}-error`}
        >
          {error}
        </p>
      )}
    </div>
  );
}

/** سطر الميتا الجاهز لصفحات «بقي {amount}» (نص الخادم الحرفي). */
export function remainingMeta(text: string): string {
  return t("d.short_remaining").replace("{amount}", text);
}
