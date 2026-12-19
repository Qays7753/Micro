/**
 * SearchPanel — محتوى M-16 لوحة البحث (الموجة 1؛ مواصفة الشاشات M-16
 * والكونسبت §10.1): الحقل موسّعاً والكتابة فيه، وعمليات البحث الأخيرة
 * (حتى 8 على الجهاز — تمررها الصفحة من مخزنها)، ثم الأقسام المقترحة
 * قبل الكتابة، وأثناء الكتابة الأقسام المطابقة (رئيسية وفرعية، حتى 5)
 * ثم صف البحث «ابحث عن "{النص}"». المطابقة بتطبيع marketText نفسه
 * (أ إ آ ا، ة ه، ى ي، بلا تشكيل، أرقام متكافئة) — الأسماء اللاتينية
 * للمناطق تعمل في الخادم بعد مراجعة البيانات (الموجة 8 — MK-06 منفّذ:
 * البحث الحر يطابق name_latin بتطبيعه §7.2، والعرض بالعربية وحدها).
 * مفتاح البحث = أول صف بحث.
 */

import { useMemo, type ChangeEvent, type KeyboardEvent } from "react";
import { normalizeArabicText, t, tf } from "@/application/market";
import { MARKET_ICONS, categoryIconByName } from "./marketIcons";

export interface SearchPanelCategory {
  id: string;
  name: string;
  icon: string | null;
  /** للفرعية فقط: معرّف القسم الرئيسي واسمه (caption «· {الرئيسي}»). */
  parentId?: string | null;
  parentName?: string | null;
}

export interface SearchPanelProps {
  value: string;
  onChange: (value: string) => void;
  /** عمليات البحث الأخيرة (حتى 8) — تملكها الصفحة على الجهاز. */
  recent: string[];
  onRemoveRecent: (text: string) => void;
  /** أقسام مقترحة قبل الكتابة: أول 6 بترتيب الإدارة. */
  suggested: SearchPanelCategory[];
  /** الأقسام كلها (رئيسية وفرعية) لمطابقة الكتابة. */
  categories: SearchPanelCategory[];
  /** صف البحث: يفتح M-04 ويحفظ النص في الأخيرة. */
  onSearch: (query: string, scope: "market" | "category") => void;
  /** فتح قسم (M-03، والفرعية بفرعها محدداً). */
  onOpenCategory: (category: SearchPanelCategory) => void;
  /** سياق قسم من مربع M-03 — يضيف صف «في {القسم}» قبل «في كل السوق». */
  categoryContext?: { id: string; name: string } | null;
}

const MATCH_LIMIT = 5;
const SUGGESTED_LIMIT = 6;

export function SearchPanel({
  value,
  onChange,
  recent,
  onRemoveRecent,
  suggested,
  categories,
  onSearch,
  onOpenCategory,
  categoryContext = null,
}: SearchPanelProps) {
  const trimmed = value.trim();
  const query = normalizeArabicText(trimmed);

  const matches = useMemo(() => {
    if (query === "") return [];
    const found: SearchPanelCategory[] = [];
    for (const category of categories) {
      if (found.length >= MATCH_LIMIT) break;
      if (normalizeArabicText(category.name).includes(query)) found.push(category);
    }
    return found;
  }, [categories, query]);

  const firstSearchAction = () => {
    if (trimmed === "") return;
    onSearch(trimmed, categoryContext !== null ? "category" : "market");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      firstSearchAction();
    }
  };

  const onInput = (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value);

  const ClearIcon = MARKET_ICONS.clear;
  const RecentIcon = MARKET_ICONS.recent;
  const SearchIcon = MARKET_ICONS.search;

  return (
    <div className="market-search-panel" data-testid="market-search-panel">
      <div className="market-search-panel__field">
        <SearchIcon size={20} strokeWidth={1.5} aria-hidden="true" />
        <input
          type="text"
          value={value}
          onChange={onInput}
          onKeyDown={onKeyDown}
          enterKeyHint="search"
          autoFocus
          className="market-search-panel__input"
          placeholder={t("mk.search.placeholder")}
          aria-label={t("mk.search.placeholder")}
        />
        {value !== "" ? (
          <button
            type="button"
            className="market-search-panel__clear"
            onClick={() => onChange("")}
            aria-label={t("mk.search.clear")}
          >
            <ClearIcon size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {query === "" ? (
        <>
          {recent.length > 0 ? (
            <section className="market-search-panel__section">
              <h2 className="market-search-panel__title">{t("mk.search.recent")}</h2>
              <ul className="market-search-panel__list">
                {recent.map(text => (
                  <li key={text} className="market-search-panel__row">
                    <button
                      type="button"
                      className="market-search-panel__row-press"
                      onClick={() => onSearch(text, "market")}
                    >
                      <RecentIcon size={20} strokeWidth={1.5} aria-hidden="true" />
                      <span>{text}</span>
                    </button>
                    <button
                      type="button"
                      className="market-search-panel__row-remove"
                      onClick={() => onRemoveRecent(text)}
                      aria-label={tf("mk.search.remove_recent", { النص: text })}
                    >
                      <ClearIcon size={16} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="market-search-panel__section">
            <h2 className="market-search-panel__title">{t("mk.search.suggested")}</h2>
            <ul className="market-search-panel__list">
              {suggested.slice(0, SUGGESTED_LIMIT).map(category => {
                const Icon = categoryIconByName(category.icon);
                return (
                  <li key={category.id}>
                    <button
                      type="button"
                      className="market-search-panel__row-press"
                      onClick={() => onOpenCategory(category)}
                    >
                      <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
                      <span>{category.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : (
        <>
          <ul className="market-search-panel__list">
            {matches.map(category => {
              const Icon = categoryIconByName(category.icon);
              return (
                <li key={`${category.parentId ?? "main"}-${category.id}`}>
                  <button
                    type="button"
                    className="market-search-panel__row-press"
                    onClick={() => onOpenCategory(category)}
                  >
                    <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
                    <span>{category.name}</span>
                    {category.parentName ? (
                      <span className="market-search-panel__row-caption">· {category.parentName}</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {trimmed !== "" ? (
            <ul className="market-search-panel__list">
              {categoryContext !== null ? (
                <li>
                  <button
                    type="button"
                    className="market-search-panel__row-press market-search-panel__search-row"
                    onClick={() => onSearch(trimmed, "category")}
                    data-testid="market-search-row-category"
                  >
                    <SearchIcon size={20} strokeWidth={1.5} aria-hidden="true" />
                    <span>
                      {tf("mk.search.search_in_category", { النص: trimmed, القسم: categoryContext.name })}
                    </span>
                  </button>
                </li>
              ) : null}
              <li>
                <button
                  type="button"
                  className="market-search-panel__row-press market-search-panel__search-row"
                  onClick={() => onSearch(trimmed, "market")}
                  data-testid="market-search-row"
                >
                  <SearchIcon size={20} strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {categoryContext !== null
                      ? tf("mk.search.in_all_market", { النص: trimmed })
                      : tf("mk.search.search_for", { النص: trimmed })}
                  </span>
                </button>
              </li>
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
