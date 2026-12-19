/**
 * لوحة الإدارة — الخطوة 5 (أ.6): حقل البحث في الشريط العلوي — في كل شاشة
 * إدارة (يُركّب داخل AdminShell)، والاختصار «/» يركّز عليه.
 *
 *  - أثناء الكتابة قائمة منسدلة بثلاثة أقسام: «أشخاص» و«حجوزات»
 *    و«إعلانات»، بحد 5 لكل قسم كما تعيده نقطة الخادم الواحدة، والمطابقة
 *    التامة أولاً (ترتيب الخادم)، وEnter يفتح النتيجة الأولى (المفعّلة).
 *  - الحالات الصادقة: «لا نتائج لـ"{المدخل}".» وللنص الأقصر من 3 أحرف:
 *    «اكتب 3 أحرف على الأقل.» — ولا بحث قبلها.
 *  - ما يفتحه: الشخص صفحته، والحجز شاشة الحجز الإدارية A-09 (ومن ليس
 *    لدى الإدارة عرض الحجز بلا شريط قرار)، والإعلان عرضه من مراجعة
 *    السوق للقراءة.
 *  - يظهر لحساب الإدارة وحده — غير المدير يرى رفض الإطار قبل أي بحث.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { fetchAdminSearch, type AdminSearchResponse } from "@/application/admin";

/** مدة التهدئة قبل إرسال البحث (أثناء الكتابة — أ.6). */
const SEARCH_DEBOUNCE_MS = 250;

interface SearchRow {
  key: string;
  section: "people" | "bookings" | "listings";
  label: string;
  hint: string | null;
  href: string;
}

/** الأقسام الثلاثة بترتيبها (أ.6). */
const SECTION_TITLES: Record<SearchRow["section"], string> = {
  people: "أشخاص",
  bookings: "حجوزات",
  listings: "إعلانات",
};

function rowsOf(response: AdminSearchResponse): SearchRow[] {
  const people: SearchRow[] = response.people.map(person => ({
    key: `people:${person.identityId}`,
    section: "people",
    label: person.displayName,
    hint: person.line ?? person.email,
    href: `/admin/people/${person.identityId}`,
  }));
  const bookings: SearchRow[] = response.bookings.map(booking => ({
    key: `bookings:${booking.bookingNo}`,
    section: "bookings",
    label: `الحجز ${booking.bookingNo}`,
    hint: booking.projectName,
    href:
      booking.openCaseId !== null
        ? `/admin/delivery/cases/${booking.openCaseId}`
        : `/admin/delivery/bookings/${booking.bookingNo}`,
  }));
  const listings: SearchRow[] = response.listings.map(listing => ({
    key: `listings:${listing.listingId}`,
    section: "listings",
    label: listing.title,
    hint: listing.listingId,
    /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 1): عرض الإعلان المركز
     * القديم زال مع شاشة المراجعة القديمة — الصف يفتح تبويب الإعلانات من
     * شاشة الإدارة الجديدة (القرار هناك). */
    href: "/admin/market?tab=listings",
  }));
  return [...people, ...bookings, ...listings];
}

export function AdminSearch() {
  const [location, navigate] = useLocation();
  const { session, loading } = useNetworkSession();
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<AdminSearchResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  /* المدخل القصير (أقل من 3 أحرف لنص): نص الحالة وحده — لا طلب قبلها. */
  const shortInput =
    trimmed.length > 0 && trimmed.length < 3 && !trimmed.includes("@") && !/^\d+$/.test(trimmed);
  const searchable =
    trimmed.length >= 3 ||
    trimmed.includes("@") ||
    /^\d+$/.test(trimmed) ||
    /^B-\d+$/i.test(trimmed) ||
    /^lst_[A-Za-z0-9_-]+$/.test(trimmed);

  /* فتح القائمة وإغلاقها مع المدخل نفسه: القصير يفتحها لنصه وحده (بلا
   * أي طلب)، والفارغ يغلقها — والنتائج تفتحها من مسار الطلب أدناه. */
  useEffect(() => {
    if (trimmed.length === 0) {
      setOpen(false);
      setResponse(null);
      setFailed(false);
      return;
    }
    if (shortInput) {
      setResponse(null);
      setFailed(false);
      setOpen(true);
    }
  }, [trimmed, shortInput]);

  const closeList = useCallback(() => {
    setOpen(false);
    setActiveIndex(0);
  }, []);

  /* البحث أثناء الكتابة — بتهدئة وطلب قابل للإلغاء (الأحدث يكسب). */
  useEffect(() => {
    if (!searchable || session.isAdmin !== true) {
      setResponse(null);
      setBusy(false);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      fetchAdminSearch(trimmed, controller.signal)
        .then(body => {
          setResponse(body);
          setFailed(false);
          setOpen(true);
          setActiveIndex(0);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [trimmed, searchable, session.isAdmin]);

  /* الاختصار «/» يركّز الحقل — ما لم يكتب المستخدم في حقل آخر. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target !== null) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  /* إغلاق القائمة بالنقر خارجها وبزر Escape. */
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      closeList();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, closeList]);

  const rows = useMemo(() => (response === null ? [] : rowsOf(response)), [response]);
  const resultCount = rows.length;

  const openRow = (row: SearchRow) => {
    closeList();
    setQuery("");
    setResponse(null);
    if (location !== row.href) navigate(row.href);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      closeList();
      return;
    }
    if (!open || resultCount === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(index => (index + 1) % resultCount);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(index => (index - 1 + resultCount) % resultCount);
    } else if (event.key === "Enter") {
      /* Enter يفتح الأولى (المفعّلة) — أ.6. */
      event.preventDefault();
      const row = rows[activeIndex] ?? rows[0];
      if (row !== undefined) openRow(row);
    }
  };

  /* الحساب غير المدارة لا يرى الحقل أصلاً — رفض الإطار يسبقه. */
  if (loading || session.isAdmin !== true) return null;

  return (
    <div className="admin-search" ref={rootRef} data-testid="admin-search">
      <input
        ref={inputRef}
        type="search"
        className="admin-search__input"
        placeholder="ابحث في الإدارة…"
        aria-label="البحث في لوحة الإدارة"
        data-testid="admin-search-input"
        role="combobox"
        aria-expanded={open && (resultCount > 0 || shortInput || failed)}
        aria-controls="admin-search-listbox"
        aria-autocomplete="list"
        value={query}
        onChange={event => setQuery(event.target.value)}
        onFocus={() => {
          if (resultCount > 0 || shortInput) setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <div
          className="admin-search__dropdown"
          id="admin-search-listbox"
          role="listbox"
          data-testid="admin-search-dropdown"
        >
          {shortInput ? (
            <p className="admin-search__message" data-testid="admin-search-short">
              اكتب 3 أحرف على الأقل.
            </p>
          ) : null}
          {!shortInput && failed ? (
            <p className="admin-search__message" data-testid="admin-search-failed">
              تعذر البحث الآن — أعد المحاولة.
            </p>
          ) : null}
          {!shortInput && !failed && busy && resultCount === 0 ? (
            <p className="admin-search__message" role="status">
              جارٍ البحث…
            </p>
          ) : null}
          {!shortInput && !failed && !busy && resultCount === 0 && response !== null ? (
            <p className="admin-search__message" data-testid="admin-search-empty">
              لا نتائج لـ"{trimmed}".
            </p>
          ) : null}
          {(["people", "bookings", "listings"] as const).map(section => {
            const sectionRows = rows.filter(row => row.section === section);
            if (sectionRows.length === 0) return null;
            return (
              <div key={section} className="admin-search__section">
                <p className="admin-search__section-title">{SECTION_TITLES[section]}</p>
                {sectionRows.map(row => {
                  const index = rows.indexOf(row);
                  return (
                    <button
                      key={row.key}
                      type="button"
                      className="admin-search__option"
                      role="option"
                      aria-selected={index === activeIndex}
                      data-active={index === activeIndex}
                      data-testid="admin-search-option"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => openRow(row)}
                    >
                      <span className="admin-search__option-label">{row.label}</span>
                      {row.hint !== null ? (
                        <span className="admin-search__option-hint">{row.hint}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
