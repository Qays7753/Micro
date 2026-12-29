/**
 * S-01 «إعلاناتي» (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 4؛ مواصفة الجزء 7 S-01 وجدول 3.1 والكونسبت §15): على /market/vendor
 * (فرعية بشريط أفعال سفلي بلا TabBar) — رأس برجوع، والبحث بعد 6 إعلانات
 * («ابحث في إعلاناتك» — يبحث في كل الإعلانات وتصير أعداد التبويبات أعداد
 * المطابق)، وصفّا بيانات المورد (S-03 القائمة) والتوثيق (الحالات الأربع —
 * S-04 مؤجل // wave 6)، و«آخر 30 يوماً» بثلاثة مقاييس، والتبويبات الخمسة
 * بالاختيار الافتراضي «تحتاج إجراء» وإلا «منشورة»، والقائمة OrderRow بسردها
 * وزرها السريع و«⋯»، والحالات الفارغة الخمس والبحث بلا مطابق، وشريط
 * «أضف إعلاناً». الإجراءات: ✓ في الزر ثم الصف ينتقل (ح15) — التحويلات عبر
 * خدمة الخطوة 3 والتحديث السريع S-02 وتأكيدا S-09.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MarketRowsSkeleton } from "@/components/market";
import { EmptyState, Notice } from "@/components/primitives";
import { useLocation, useSearch } from "wouter";
import { t, tf } from "@/application/market/strings";
import { useNetworkSession } from "@/app/useNetworkSession";
import { ConnectionFailedState, SessionCheckLoading } from "@/components/network/ConnectionFailedState";
import { MARKET_ICONS } from "@/components/market/marketIcons";
import { OrderRow } from "@/components/market/OrderRow";
import { ShareSheet } from "@/components/market/MoreShareSheets";
import {
  confirmListing,
  defaultTab,
  fetchMyListings,
  fetchVendorProfile,
  pauseListing,
  deleteListing,
  quickActionOf,
  republishListing,
  restoreListing,
  statusKeyOf,
  TAB_EMPTY_KEYS,
  TAB_KEYS,
  unitFormsFor,
  withdrawListingEditor,
  MyListingsApiError,
  type MyListingRowDto,
  type MyListingsTabId,
  type MyListingsViewDto,
  type VendorProfileViewDto,
} from "@/application/market";
import { ACTION_KEYS, type MyListingsAction } from "@/application/market";
import {
  MyListingsError,
  MyListingsGuestGate,
  MyListingsStart,
  shareListingText,
} from "./marketMyListingsParts";
import { Metrics30, TAB_ORDER, TabsRow, VendorRows, orderPriceText } from "./marketMyListingsParts";
import { claimPageTitle, useWave6VendorSheets } from "./marketMyListingsWave6";
import { EditorProfileSheet } from "./marketEditorProfile";
import { DeleteConfirmSheet, PauseConfirmSheet, RowActionsSheet } from "./marketMyListingsSheets";
import { QuickUpdateSheet } from "./marketMyListingsQuick";
/* أنماط إعلاناتي (market-my-listings.css وmarket-my-listings-quick.css بعد
 * قسمة DOC-034) تسجّل في src/index.css مع بقية أنماط السوق — لا استيراد
 * صفحة (نمط المحرر نفسه). */

type Phase = "loading" | "ready" | "start" | "error";

/** ?tab= القانوني من جملة الرابط — أو null (المشتق النقي فوق TAB_ORDER). */
function tabFromSearch(search: string): MyListingsTabId | null {
  const param = new URLSearchParams(search).get("tab");
  return param !== null && TAB_ORDER.includes(param as MyListingsTabId) ? (param as MyListingsTabId) : null;
}

export default function MarketMyListings() {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const { session, loading: sessionLoading, failed, refresh, signIn } = useNetworkSession();
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<MyListingsViewDto | null>(null);
  const [tab, setTab] = useState<MyListingsTabId | null>(() => tabFromSearch(search));
  const [queryInput, setQueryInput] = useState("");
  const [committedQuery, setCommittedQuery] = useState<string | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [doneRow, setDoneRow] = useState<string | null>(null);
  const [moreRow, setMoreRow] = useState<MyListingRowDto | null>(null);
  const [quickRow, setQuickRow] = useState<MyListingRowDto | null>(null);
  const [confirmRow, setConfirmRow] = useState<{ row: MyListingRowDto; kind: "pause" | "delete" } | null>(
    null,
  );
  const [profile, setProfile] = useState<VendorProfileViewDto | null>(null);
  const [profileSheet, setProfileSheet] = useState(false);
  const [shareRow, setShareRow] = useState<MyListingRowDto | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /* الموجة 6 (أمر wave-6.md الخطوة 3): ورقتا S-4 وS-10 وفتح ?verify=1
   * — في marketMyListingsWave6.tsx (فصل راتشة الحجم). */
  const markVerificationPending = useCallback(() => {
    setView(current =>
      current === null ? current : { ...current, vendor: { ...current.vendor, verifiedStatus: "pending" } },
    );
  }, []);
  const wave6 = useWave6VendorSheets(
    search,
    session.authenticated === true,
    view === null ? null : view.vendor,
    markVerificationPending,
  );

  /* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية «عنوان صفحة واحد لكل
   * شاشة»): عنوان S-01 الثابت من الكتالوج. */
  useEffect(() => {
    claimPageTitle(location, t("mk.doc.my_listings"));
  }, []);

  /* التبويب من الرابط (?tab= — معجم EXE-016) إن كان قانونياً — حالة أولية
   * تُقرأ من الرابط نفسه (خطوة 5: القراءة الأولى كانت تُبعث قبل تحديث
   * الأثر بـ?tab فتضيع — تهيئة الحالة من الجملة نفسها تحلها بقراءة واحدة) */
  useEffect(() => {
    setTab(tabFromSearch(search));
  }, [search]);

  /* ملف المورد (S-03) للصف والورقة — لا يعطل القائمة إن فشل. */
  useEffect(() => {
    if (!session.authenticated) return;
    fetchVendorProfile()
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [session.authenticated]);

  const load = useCallback(async (tabId: MyListingsTabId, query: string | null) => {
    setPhase("loading");
    try {
      const next = await fetchMyListings(tabId, query);
      setView(next);
      setPhase("ready");
      setNow(Date.now());
    } catch (error) {
      if (error instanceof MyListingsApiError && error.code === "vendor_profile_required") {
        setPhase("start");
        return;
      }
      setPhase("error");
    }
  }, []);

  /* القراءة عند الجلسة/التبويب/البحث — والافتراضي عند أول قراءة بلا ?tab
   * (خطوة 5: فحوص الواجهة كشفت أن القراءة الأولى كانت لا تُبعث أبداً بلا
   * ?tab — القراءة كانت محجوزة خلف tab !== null والافتراضي خلف view !==
   * null): بلا ?tab تُقرأ أول قراءة بتبويب «منشورة» القانوني (الخادم
   * يقبلها دائماً ويعيد أعداد الخمسة كلها) ثم يطبّق الافتراضي — «تحتاج
   * إجراء» إن لم يكن صفراً (إعادة قراءة) وإلا «منشورة» بلا إعادة قراءة
   * (البذرة نفسها — قفل المفتاح يمنع التكرار). */
  const loadedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!session.authenticated) return;
    const effective = tab ?? "published";
    const key = `${effective}|${committedQuery ?? ""}`;
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    void load(effective, committedQuery);
  }, [session.authenticated, tab, committedQuery, load]);

  useEffect(() => {
    if (view !== null && tab === null) setTab(defaultTab(view.tabs));
  }, [view, tab]);

  const rows = view?.rows ?? [];
  const total = useMemo(
    () => (view === null ? 0 : Object.values(view.tabs).reduce((sum, count) => sum + count, 0)),
    [view],
  );
  const searchVisible = total >= 6;

  /* فعل سريع واحد لكل صف: ✓ في الزر ثم إعادة القراءة (الصف ينتقل ح15).
   * سوق-10 (المرحلة 1-ب): الفشل (400/500/انقطاع) يُعلن بNotice role=alert
   * ولا يُعاد التحميل ولا انتقال — كان الرفض يضيع صامتاً (أُكّد بالتشغيل
   * لزر «أكّد التوفر»). */
  const [actionError, setActionError] = useState<string | null>(null);
  const runRowAction = async (row: MyListingRowDto, action: MyListingsAction) => {
    if (busyRow !== null) return;
    setActionError(null);
    setBusyRow(row.id);
    try {
      if (action === "confirm") await confirmListing(row.id);
      else if (action === "republish") await republishListing(row.id);
      else if (action === "restore") await restoreListing(row.id);
      else if (action === "withdraw") await withdrawListingEditor(row.id);
      else if (action === "pause") await pauseListing(row.id);
      else if (action === "delete") await deleteListing(row.id);
      else return;
      setDoneRow(row.id);
      window.setTimeout(() => {
        setDoneRow(null);
        setBusyRow(null);
      }, 700);
      await load(tab ?? "published", committedQuery);
    } catch (cause) {
      /* ص10 (أمر 29/12/2026): 409 حد الإعلانات يعرض رسالة الحد الصادقة
       * («بلغت حد الإعلانات المسموح لحسابك حالياً.») — إعادة المحاولة لن
       * تنفع حتى يوقف أو يحذف إعلاناً فعالاً؛ باقي الأخطاء كما اليوم
       * برسالته العامة (سوق-10). أفعال الصف ترمي MyListingsApiError لا
       * ApiError العامة (سوق-1). */
      setActionError(
        cause instanceof MyListingsApiError && cause.code === "listing_limit_reached"
          ? t("mk.ml.listing_limit")
          : t("mk.ml.action_failed"),
      );
    } finally {
      setBusyRow(null);
    }
  };

  /* أفعال ورقة «⋯» — التنقل إلى المحرر/المشاركة أو التحويلات أعلاه. */
  const onMoreAction = (action: MyListingsAction) => {
    if (moreRow === null) return;
    const row = moreRow;
    setMoreRow(null);
    if (action === "edit" || action === "edit_resend" || action === "complete") {
      /* سوق-57: «أكمل الإعلان» يفتح أول خطوة ناقصة (?complete=1) — التحرير
       * العادي كما كان. */
      navigate(
        action === "complete"
          ? `/market/vendor/listing/${row.id}/edit?complete=1`
          : `/market/vendor/listing/${row.id}/edit`,
      );
      return;
    }
    if (action === "share") {
      setShareRow(row);
      return;
    }
    if (action === "pause") {
      setConfirmRow({ row, kind: "pause" });
      return;
    }
    if (action === "delete") {
      setConfirmRow({ row, kind: "delete" });
      return;
    }
    if (action === "quick_update") {
      setQuickRow(row);
      return;
    }
    /* سوق-68 (أمر باقي السوق): «أكّد التوفر» من «⋯» ينفّذ التأكيد مباشرة
     * بضغطة واحدة — لا يفتح ورقة التحديث السريع. */
    void runRowAction(row, action);
  };

  /* المرحلة 1 (M-01 — أمر 25/12/2026): فحص الجلسة الفاشل ليس «غير مسجل» —
   * شاشة الاتصال قبل فحص الدخول (فقط بلا جلسة معروفة حتى لا يضيع ما هو
   * مفتوح)، وحالة تحميل صادقة بدل وميض بوابة الدخول أثناء الفحص. */
  if (failed && !session.authenticated) {
    return <ConnectionFailedState onRetry={() => void refresh()} />;
  }
  if (sessionLoading) {
    return <SessionCheckLoading />;
  }
  if (!session.authenticated) {
    return <MyListingsGuestGate onSignIn={() => signIn("/market/vendor")} />;
  }

  const quickOf = (row: MyListingRowDto): MyListingsAction | null => quickActionOf(row.status);
  /* سوق-29 (أمر market-part1): الدالة المشتركة نفسها لصفحة الإعلان — نص
   * واحد بصيغة المواصفة 10.2. */
  const shareTextOf = (row: MyListingRowDto) =>
    shareListingText({
      id: row.id,
      title: row.title,
      priceMode: row.priceMode,
      price: row.price,
      tiers: [],
      unitId: row.unitId,
      unitOther: row.unitOther,
      showFrom: row.showFrom,
    });

  return (
    <section className="market-ml micro-page" data-testid="market-my-listings">
      <div className="market-screen-head">
        <button
          type="button"
          className="market-screen-head__back"
          onClick={() => navigate("/market")}
          aria-label={t("mk.nav.back")}
        >
          <MARKET_ICONS.forward size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <h1 className="market-screen-title">{t("mk.ml.title")}</h1>
      </div>

      {phase === "error" ? (
        <MyListingsError onRetry={() => void load(tab ?? "published", committedQuery)} />
      ) : null}

      {/* سوق-68: هيكل تحميل لصفوف القائمة — لا فراغ صامت. */}
      {phase === "loading" ? <MarketRowsSkeleton /> : null}
      {phase === "start" ? <MyListingsStart /> : null}

      {/* عرض القائمة ما دام العرض موجوداً (خطوة 5: إعادة القراءة بعد فعل أو
       * تبويب أو بحث كانت تفرّغ القائمة كلها فوراً فلا يُرى ✓ في الزر قبل
       * انتقال الصف — ح15 تطلب «✓ في الزر ثم ينتقل الصف» فالعرض القائم
       * يبقى ظاهراً حتى تصل القراءة الجديدة؛ الخطأ يخفيه والبداية بلا عرض). */}
      {view !== null && phase !== "error" && phase !== "start" ? (
        <>
          {searchVisible ? (
            <form
              className="market-ml-search"
              onSubmit={event => {
                event.preventDefault();
                setCommittedQuery(queryInput.trim() === "" ? null : queryInput.trim());
              }}
              role="search"
            >
              {/* الموجة 8 (أمر wave-8.md الخطوة 5 — الوصولية): حقل البحث
               * بلا تسمية — aria-label بمفتاح العنصر النائب نفسه (نمط
               * market-loc-search نفسه؛ العنصر النائب وحده ليس تسمية
               * دائمة للقارئ). */}
              <input
                type="search"
                className="market-ml-search__input"
                placeholder={t("mk.ml.search_placeholder")}
                aria-label={t("mk.ml.search_placeholder")}
                value={queryInput}
                onChange={event => setQueryInput(event.target.value)}
                data-testid="market-ml-search"
              />
            </form>
          ) : null}
          {committedQuery !== null ? (
            <p className="market-ml-search__line">
              {tf("mk.ml.search_line", { النص: committedQuery })}{" "}
              <button
                type="button"
                className="market-ml-search__clear"
                onClick={() => {
                  setCommittedQuery(null);
                  setQueryInput("");
                }}
                data-testid="market-ml-search-clear"
              >
                {t("mk.ml.search_clear")}
              </button>
            </p>
          ) : null}

          <VendorRows
            vendor={view.vendor}
            onOpenProfile={() => setProfileSheet(true)}
            onOpenVerification={wave6.openVerification}
          />

          <Metrics30 stats={view.stats30} />

          {actionError !== null ? (
            /* سوق-10: فشل فعل الصف يُعلن — role="alert" من Notice بنبرة الخطأ. */
            <Notice tone="error" className="market-ml-action-error" data-testid="market-ml-action-error">
              {actionError}
            </Notice>
          ) : null}

          {total > 0 ? <TabsRow tabs={view.tabs} selected={tab ?? "published"} onSelect={setTab} /> : null}

          {/* 6.6 (SYS-93): الفارغ بـEmptyState كالباقي — بلا فقرات خاصة. */}
          {committedQuery !== null && rows.length === 0 ? (
            <EmptyState title={tf("mk.ml.search_no_match", { النص: committedQuery })} />
          ) : rows.length === 0 ? (
            <EmptyState title={t(TAB_EMPTY_KEYS[tab ?? "published"])} data-testid="market-ml-empty" />
          ) : (
            <ul className="market-ml-list" data-testid="market-ml-list">
              {rows.map(row => {
                const action = quickOf(row);
                return (
                  <li key={row.id} className="market-ml-list__row">
                    <OrderRow
                      row={row}
                      priceText={orderPriceText(row)}
                      action={
                        action === null
                          ? null
                          : action === "quick_update"
                            ? {
                                label: t(ACTION_KEYS[action]),
                                onAction: () => setQuickRow(row),
                                done: doneRow === row.id,
                              }
                            : action === "edit_resend" || action === "complete"
                              ? {
                                  label: t(ACTION_KEYS[action]),
                                  onAction: () => navigate(`/market/vendor/listing/${row.id}/edit`),
                                  done: false,
                                }
                              : {
                                  label: t(ACTION_KEYS[action]),
                                  onAction: () => void runRowAction(row, action),
                                  done: doneRow === row.id,
                                }
                      }
                      more={{ open: moreRow?.id === row.id, onOpen: () => setMoreRow(row) }}
                      onOpenRow={() => {
                        if (row.status === "draft") navigate(`/market/vendor/listing/${row.id}/edit`);
                        else navigate(`/market/listing/${row.id}`);
                      }}
                      now={now}
                      testId={`market-ml-row-${row.id}`}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}

      <footer className="market-ml-actionbar">
        <button
          type="button"
          className="market-ml-actionbar__add"
          onClick={() => navigate("/market/vendor/new")}
          data-testid="market-ml-add"
        >
          {t("mk.ml.action_add")}
        </button>
      </footer>

      <RowActionsSheet
        open={moreRow !== null}
        row={moreRow}
        onDismiss={() => setMoreRow(null)}
        onAction={onMoreAction}
        busy={busyRow !== null}
      />
      <QuickUpdateSheet
        open={quickRow !== null}
        row={quickRow}
        onDismiss={() => setQuickRow(null)}
        onSaved={() => {
          setQuickRow(null);
          void load(tab ?? "published", committedQuery);
        }}
      />
      {confirmRow !== null ? (
        confirmRow.kind === "pause" ? (
          <PauseConfirmSheet
            open
            onDismiss={() => setConfirmRow(null)}
            onConfirm={() => {
              const row = confirmRow.row;
              setConfirmRow(null);
              void runRowAction(row, "pause");
            }}
          />
        ) : (
          <DeleteConfirmSheet
            open
            onDismiss={() => setConfirmRow(null)}
            onConfirm={() => {
              const row = confirmRow.row;
              setConfirmRow(null);
              void runRowAction(row, "delete");
            }}
          />
        )
      ) : null}
      <ShareSheet
        open={shareRow !== null}
        onDismiss={() => setShareRow(null)}
        shareText={shareRow === null ? "" : shareTextOf(shareRow)}
      />
      {profile !== null ? (
        <EditorProfileSheet
          profile={profile}
          open={profileSheet}
          onDismiss={() => setProfileSheet(false)}
          onSaved={next => {
            setProfileSheet(false);
            setProfile(next);
            void load(tab ?? "published", committedQuery);
          }}
          onOpenVerification={() => {
            /* الموجة 6: من S-3 — تُغلق ورقة الملف وتفتح ورقة S-4. */
            setProfileSheet(false);
            wave6.openVerification();
          }}
        />
      ) : null}
      {/* الموجة 6: ورقتا S-4 وS-10 (فصل marketMyListingsWave6). */}
      {wave6.sheets}
    </section>
  );
}
