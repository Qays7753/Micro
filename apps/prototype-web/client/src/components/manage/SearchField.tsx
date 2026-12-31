/**
 * أمر «البحث داخل الصفحات» (30/12/2026 — DOC-071) ش4: مكوّن حقل البحث
 * المشترك للصفحات الأربع («الحركات» و«طلباتي» و«منتجاتي» و«لمين عليك») —
 * سلوك واحد للحقل:
 *  - `type="search"` و`enterKeyHint="search"` واسم مقروء للقارئ الصوتي.
 *  - زر مسح باسم «امسح البحث» (a.clear_search) بمساحة لمس 44، ويظهر مع
 *    النص وحده، ويعيد التركيز إلى الحقل بعد المسح.
 *  - مفتاح البحث (Enter) يخفي لوحة المفاتيح (blur) ولا يرسل نموذجاً
 *    (الحدث ممنوع الافتراضي فلا إرسال ضمني).
 *  - يُعلن عدد النتائج بـ`role="status"` أثناء البحث وحده (l.search_count)؛
 *    وبلا نتائج تعرض الصفحة «لا توجد نتائج» (e.empty_search).
 * الحقل من الموجود (`micro-manage-field__input`) — لا `@micro/ds`؛ ومربّع
 * البحث الذي يكبر من اسم الصفحة يأتي مع نقل المكتبة (خارج هذا الأمر).
 * المكوّن عرض خالص: النص حالة الأب (ذاكرة الصفحة أو الوصل بحسب الصفحة)
 * ولا يُخزَّن هنا ولا يُرسل إلى أي مكان.
 */
import { useRef } from "react";
import { t } from "@/application/manage/strings";
import { fill } from "@/application/manage/presentation";

export interface SearchFieldProps {
  /** نص البحث — حالة الأب (متحكَّم به). */
  value: string;
  /** يُستدعى بكل تغيير، وبالفراغ عند المسح. */
  onChange: (value: string) => void;
  /** اسم مقروء للقارئ الصوتي (نص الكتالوج من الأب). */
  label: string;
  testId: string;
  /** عدد النتائج أثناء البحث — يُعلن بـrole="status"؛ يُترك بلا قيمة قبل البحث. */
  resultCount?: number;
}

export function SearchField({ value, onChange, label, testId, resultCount }: SearchFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searching = value.trim().length > 0;

  function clear(): void {
    onChange("");
    inputRef.current?.focus();
  }

  return (
    <div className="micro-manage-field">
      <div className="micro-manage-search">
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          value={value}
          placeholder={t("t.search")}
          aria-label={label}
          className="micro-manage-field__input micro-manage-search__input"
          data-testid={testId}
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => {
            /* مفتاح البحث على لوحة المفاتيح: لا إرسال نموذج، وإخفاء
             * اللوحة بفقد التركيز. */
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        {value.length > 0 ? (
          <button
            type="button"
            className="micro-manage-icon-button micro-manage-search__clear"
            aria-label={t("a.clear_search")}
            onClick={clear}
          >
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </div>
      {searching && resultCount !== undefined ? (
        <p className="micro-manage-search__status" role="status">
          {fill("l.search_count", { n: String(resultCount) })}
        </p>
      ) : null}
    </div>
  );
}
