/**
 * M5.6 (UX P-41 «الحركات» + ج-١ + R-28): السجل الكامل — البحث (الاسم
 * والملاحظة وأسماء البنود ورقم الطلب — أمر «البحث داخل الصفحات» ش1) وفلتر
 * النوع وفلتر الفترة (C-06)، والقائمة الأحدث أولًا صفوف C-10 مع الصفوف
 * المجمّعة (R-28: مبلغها حسب القاعدة وتطابق فلتر أي جزء من أجزائها).
 *
 * سطح قراءة يبقي الشريط (U-005). الفلاتر تُطبق في الخادم والاستجابة
 * تُستهلك كما هي — لا بحث ولا تصنيف في العميل. الحقل من مكوّن ش4 المشترك
 * (SearchField)؛ ونص البحث هنا في الرابط كما كان (بقية الصفحات في ذاكرتها).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, ChoiceRow, ChoiceButton, EmptyState, Notice } from "@/components/primitives";
import { ActivityRowView } from "@/components/manage/ActivityRowView";
/* ش4 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): حقل البحث المشترك
 * (type=search وزر «امسح البحث» ومفتاح البحث وإعلان العدد) — «الحركات»
 * تبقى كما هي في الرابط: النص حالة محلية بتأخير كما كان. */
import { SearchField } from "@/components/manage/SearchField";
import { t, type ManageStringKey } from "@/application/manage/strings";
import { formatDateR21, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { saleStatusText } from "@/components/manage/OrderRow";
import {
  fetchActivityLog,
  fetchManageFigures,
  classifyManageLoadFailure,
  type ActivityLogRow,
  type ManageFiguresResponse,
  type ManagePeriod,
} from "@/application/manage/api";

const PERIODS: ReadonlyArray<{ kind: ManagePeriod; key: ManageStringKey }> = [
  { kind: "week", key: "p.week" },
  { kind: "month", key: "p.month" },
  { kind: "year", key: "p.year" },
  { kind: "since_start", key: "p.all" },
];

/** مجموعات فلتر النوع (ج-١) بترتيب الجدول. */
const TYPE_FILTERS: ReadonlyArray<{ key: ManageStringKey }> = [
  { key: "t.all" },
  { key: "rep.opening" },
  { key: "op.sale" },
  { key: "op.collect" },
  { key: "op.pay" },
  { key: "op.expense" },
  { key: "op.deposit" },
  { key: "op.withdraw" },
  { key: "op.transfer" },
  { key: "op.reconcile" },
];

type ActivityState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; rows: ActivityLogRow[]; twoBoxes: boolean };

/** الفلاتر من الوصل (تُعاد كتابتها عند التغيير — الوصل يحمل الحالة). */
function filtersOf(search: string): { search: string; type: ManageStringKey; period: ManagePeriod } {
  const params = new URLSearchParams(search);
  const type = params.get("type");
  const period = params.get("period");
  const isType = TYPE_FILTERS.some(f => f.key === type);
  return {
    search: params.get("search") ?? "",
    type: isType ? (type as ManageStringKey) : "t.all",
    period: (["week", "month", "year", "since_start"] as const).includes(period as ManagePeriod)
      ? (period as ManagePeriod)
      : "since_start",
  };
}

export default function ActivityPage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد؛ داخل القشرة يستهلك
   * الخطاف مزوّد الجلسة نفسه. */
  const { refresh: refreshSession } = useNetworkSession();
  const search = useSearch();
  const [state, setState] = useState<ActivityState>({ phase: "loading" });
  const filters = filtersOf(search);
  /* #13 (المرحلة 2-ج): loading لأول تحميل فقط — إعادة البحث تحافظ على
   * الحقل والنتائج؛ والرد القديم يُتجاهل (رقم طلب متسلسل). */
  const hasLoadedRef = useRef(false);
  const requestSeqRef = useRef(0);
  /* تصحيح ت2 (31/12/2026): ما الفلاتر التي تطابقها الصفوف المعروضة الآن —
   * حين تغالف الفلاتر الحالية تكون النتائج متقادمة وطلبٌ جارٍ إليها، فلا
   * يختفي حقل البحث في تلك الفجوة (بين تنقّل الوصل وبدء الطلب) وإلا تفكّك
   * الحقل فضاع التركيز ولوحة المفاتيح. */
  const [loadedWith, setLoadedWith] = useState<{
    search: string;
    type: ManageStringKey;
    period: ManagePeriod;
  } | null>(null);
  /* #13 (المرحلة 2-ج): حقل البحث حالة محلية بتأخير ~300ms — الكتابة لا
   * تفكك الصفحة ولا ترسل طلباً لكل حرف، والوصل يُستبدل (replace) لا
   * يُضاف، فرجوع المتصفح يخرج من الصفحة بضغطة واحدة. */
  const [searchText, setSearchText] = useState(filters.search);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingRef = useRef(false);

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    if (!hasLoadedRef.current) setState({ phase: "loading" });
    try {
      const [log, figures]: [{ rows: ActivityLogRow[] }, ManageFiguresResponse] = await Promise.all([
        fetchActivityLog({
          search: filters.search.length > 0 ? filters.search : undefined,
          type: filters.type === "t.all" ? "all" : (filters.type as never),
          period: filters.period,
        }),
        fetchManageFigures("month", { lists: false }),
      ]);
      /* رد قديم وصل متأخراً — لا يغيّر النتائج. */
      if (seq !== requestSeqRef.current) return;
      hasLoadedRef.current = true;
      setLoadedWith({ search: filters.search, type: filters.type, period: filters.period });
      const twoBoxes = figures.boxes.filter(box => box.status === "active").length > 1;
      setState({ phase: "ready", rows: log.rows, twoBoxes });
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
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
      hasLoadedRef.current = true;
      setState({ phase: "error", message: manageErrorText(error) });
    }
  }, [navigate, refreshSession, filters.search, filters.type, filters.period]);
  useEffect(() => {
    void load();
  }, [load]);

  /* تنظيف مؤقّت البحث عند الخروج. */
  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) clearTimeout(searchTimerRef.current);
    };
  }, []);

  /* مزامنة الحقل من الوصل عند التغيير الخارجي (رجوع/رابط) — لا أثناء
   * الكتابة الجارية. */
  useEffect(() => {
    if (!typingRef.current && filters.search !== searchText) {
      setSearchText(filters.search);
    }
  }, [filters.search, searchText]);

  function onSearchChange(value: string): void {
    typingRef.current = true;
    setSearchText(value);
    if (searchTimerRef.current !== null) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      searchTimerRef.current = null;
      typingRef.current = false;
      setFilter({ search: value });
    }, 300);
  }

  function setFilter(patch: Record<string, string>): void {
    /* ملاحظة المراجعة 2: فلتر تغيّر أثناء مؤقّت البحث الجاري — المؤقّت
     * يُلغى (كان يُطلق بعد الفلتر فيبني الوصل من الرابط القديم فيُسقط
     * الفلتر الجديد)، ونص البحث الحالي يدخل الوصل نفسه فيُطبَّق مع
     * الفلتر فوراً (patch.search إن مُرِّر يبقى هو الحاكم). */
    let effective = patch;
    if (searchTimerRef.current !== null) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
      typingRef.current = false;
      effective = { search: searchText, ...patch };
    }
    const params = new URLSearchParams(search);
    for (const [key, value] of Object.entries(effective)) {
      if (value.length === 0) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    /* #13 (المرحلة 2-ج): استبدال تاريخ المتصفح (replace) لا إضافة —
     * رجوع المتصفح يخرج من الصفحة بضغطة واحدة. */
    navigate(`/manage/activity${query.length > 0 ? `?${query}` : ""}`, { replace: true });
  }

  if (state.phase === "loading" && !hasLoadedRef.current) {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {state.message}
        </Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("a.ok")}
        </Button>
      </div>
    );
  }
  /* #13 (المرحلة 2-ج): إعادة البحث بعد أول تحميل — الحالة الجاهزة القديمة
   * باقية (الحقل والفلاتر والنتائج السابقة) حتى يصل الرد الجديد؛ لا
   * تُعاد الشاشة إلى loading فتفقد الحقل والتركيز. (loading بعد أول
   * تحميل لا يقع أبداً — load لا يعيد loading إلا قبل أول نجاح.) */
  if (state.phase !== "ready") {
    return null;
  }

  const hasSearch = filters.search.trim().length > 0;
  const emptyText = hasSearch ? "e.empty_search" : "e.empty_activity";
  /* تصحيح ت2 (31/12/2026): يبقى الحقل ما دام فيه نص، أو كانت النتائج
   * متقادمة (طلبٌ جارٍ أو تغيير معلّق بعد الوصل — loadedWith يخالف الفلاتر
   * الحالية)، أو كان فلتر النوع أو الفترة مفعّلاً — ويختفي فقط حين يثبت
   * أن السجل فارغ بلا بحث ولا فلتر؛ وإلا تفكّك الحقل بعد مسح بحثٍ بلا
   * نتائج فضاع التركيز ولوحة المفاتيح. */
  const resultsStale =
    loadedWith === null ||
    loadedWith.search !== filters.search ||
    loadedWith.type !== filters.type ||
    loadedWith.period !== filters.period;
  const filterActive = filters.type !== "t.all" || filters.period !== "since_start";
  const fieldVisible =
    searchText.length > 0 || hasSearch || resultsStale || filterActive || state.rows.length > 0;

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.activity")}</h1>
      </header>

      {/* 2. البحث (الاسم والملاحظة والبنود ورقم الطلب — ش1) بحقل ش4 المشترك؛
          وظهوره محسوب فوق (تصحيح ت2). */}
      {fieldVisible ? (
        <SearchField
          value={searchText}
          onChange={onSearchChange}
          label={t("t.search")}
          testId="manage-activity-search"
          resultCount={hasSearch ? state.rows.length : undefined}
        />
      ) : null}

      {/* 3. فلتر النوع: «الكل» + مجموعات ج-١. */}
      <div className="micro-manage-activity-filters" role="group" aria-label={t("t.filter_type")}>
        <p className="micro-manage-section__title">{t("t.filter_type")}</p>
        <ChoiceRow>
          {TYPE_FILTERS.map(item => (
            <ChoiceButton
              key={item.key}
              selected={filters.type === item.key}
              onClick={() => setFilter({ type: item.key === "t.all" ? "" : item.key })}
            >
              {t(item.key)}
            </ChoiceButton>
          ))}
        </ChoiceRow>
      </div>

      {/* 4. فلتر الفترة (C-06) — الافتراضي «منذ البداية». */}
      <div role="group" aria-label={t("t.filter_period")}>
        <p className="micro-manage-section__title">{t("t.filter_period")}</p>
        <ChoiceRow>
          {PERIODS.map(item => (
            <ChoiceButton
              key={item.kind}
              selected={filters.period === item.kind}
              onClick={() => setFilter({ period: item.kind })}
            >
              {t(item.key)}
            </ChoiceButton>
          ))}
        </ChoiceRow>
      </div>

      {/* 5. القائمة — الأحدث أولًا صفوف C-10 (المجمّعة بمعرّفها). */}
      {state.rows.length === 0 ? (
        <EmptyState title={t(emptyText)} />
      ) : (
        <div className="micro-manage-rows">
          {state.rows.map(row =>
            row.compound ? (
              <button
                key={`group-${row.groupId}`}
                type="button"
                className="micro-manage-row"
                onClick={() => navigate(`/manage/activity/group-${encodeURIComponent(row.groupId)}`)}
              >
                <span className="micro-manage-row__main">
                  <span className="micro-manage-row__title">
                    {t(row.labelKey)}
                    {row.saleStatus !== null ? ` · ${saleStatusText(row.saleStatus)}` : ""}
                    {row.corrected ? ` · ${t("l.edited")}` : ""}
                  </span>
                  {row.amountText !== null ? (
                    <span className="micro-manage-row__amount">{visibleMoneyText(row.amountText)}</span>
                  ) : null}
                </span>
                <span className="micro-manage-row__meta">
                  {formatDateR21(row.effectiveOn)}
                  {row.name !== null ? ` · ${row.name}` : ""}
                </span>
              </button>
            ) : (
              <ActivityRowView key={row.operationId} row={row} twoBoxes={state.twoBoxes} />
            ),
          )}
        </div>
      )}
    </div>
  );
}
