/**
 * M5.3 (UX P-20 «متتبّع الطلبات» + الكونسبت §11): شو مطلوب ومتى — تقويم
 * أسبوعي (الأحد–السبت R-5) وقائمة، والمفتاح يذكر آخر اختيار (الافتراضي
 * تقويم).
 *
 * من يظهر (§11 حرفيًا): الطلبات المضافة للمتتبّع غير المخفية
 * (tracked ∧ !hidden) — أيًا كانت حالته، ولا يُحذف طلب تلقائيًا؛ المجدول
 * والمتأخر والملغى بتاريخ التسليم المخطط، والمسلَّم بتاريخ التسليم الفعلي.
 *
 * التقويم: عنوان الشهر بصيغة R-21 («11/2026») وكبسته تفتح منتقي تاريخ
 * للقفز لأي يوم؛ زر «اليوم» يظهر فقط إذا كان اليوم خارج الشريط أو غير
 * مختار. القائمة تفتح على اليوم (تمرير إليه).
 *
 * كل تاريخ عبر نواة التاريخ المشتركة (فهرس اليوم، الإزاحات) — لا حساب
 * مالي؛ الأرقام نصوص الخادم (paidOfText بقيم §8.2 الخام).
 *
 * ش2 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): حقل بحث تحت الرأس
 * يبحث الطلبات الظاهرة (visible) في اسم الزبون وبنود الطلب ورقمه، محلياً
 * بلا طلب جديد. أثناء النص تظهر النتائج قائمة واحدة من كل الأيام بصفوف
 * OrderRow نفسها وأزرارها وتاريخ كل طلب، مكان التقويم أو القائمة؛ ومسح
 * النص يعيد العرض واليوم المختار كما كانا (حالة العرض لا تُمس أثناء
 * البحث). نص البحث في ذاكرة الصفحة وحدها لا في الرابط (قد يكون اسم زبون).
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Button, ChoiceRow, ChoiceButton, EmptyState, Notice } from "@/components/primitives";
import { OrderRow, paidOfText } from "@/components/manage/OrderRow";
/* ش4: حقل البحث المشترك (type=search وزر «امسح البحث» ومفتاح البحث وإعلان العدد). */
import { SearchField } from "@/components/manage/SearchField";
import { t } from "@/application/manage/strings";
/* ديليفري v2 — الجزء 4أ/O-14: زر «احجز توصيلاً» على طلب في صفحة طلبات مانج
 * يفتح منتقي السائق؛ نصه من كتالوج ديليفري (الوظيفة توصيل والنص حرفي من
 * مواصفته) — بلا أي مساس بمكوّنات مانج المشتركة أو نصوصه. */
import { t as tDelivery } from "@/application/delivery/strings";
import { useManageFormLinks } from "@/components/manage/formLinks";
import {
  formatDateR21,
  formatMonthR21,
  manageErrorText,
  shiftLocalDate,
  weekStartAnchor,
} from "@/application/manage/presentation";
import { classifyManageLoadFailure, fetchManageSaleRows, type SaleRow } from "@/application/manage/api";
import { todayInAmman } from "@/application/time";
/* ش2 (أمر «البحث داخل الصفحات» 30/12/2026 — DOC-071): قاعدة المطابقة الواحدة
 * المشتركة (تطبيع العربية للطرفين) — البحث محلي فوق الطلبات الظاهرة فقط. */
import { matchesSearchText } from "@/application/searchText";

/** آخر وضع محفوظ بين الزيارات (الافتراضي تقويم). */
let lastTrackerMode: "calendar" | "list" = "calendar";

export default function TrackerPage() {
  const [, navigate] = useLocation();
  /* #42 (المرحلة 2-ج): روابط النماذج من المتتبّع تحمل from = هذه
   * الصفحة بيومها ووضعها — بعد الحفظ يعود إلى الطلبات كما تركها. */
  const formTo = useManageFormLinks();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد. */
  const { refresh: refreshSession } = useNetworkSession();
  const params = new URLSearchParams(useSearch());
  /* الوضع: معامل الوصول إن وُجد (وصول «عرض الكل» من P-10) وإلا آخر
   * اختيار — والوصول الحالي نفسه يصير «آخر اختيار» (المعامل اختيار
   * المستخدم أيضاً). */
  const [mode, setMode] = useState<"calendar" | "list">(() => {
    const initial =
      params.get("mode") === "list"
        ? "list"
        : params.get("mode") === "calendar"
          ? "calendar"
          : lastTrackerMode;
    lastTrackerMode = initial;
    return initial;
  });
  const today = todayInAmman();
  const [selectedDay, setSelectedDay] = useState(params.get("day") ?? today);
  const [weekAnchor, setWeekAnchor] = useState(params.get("day") ?? today);
  const [rows, setRows] = useState<SaleRow[] | null>(null);
  /* #26/#27: فشل التحميل ليس «لا يوجد» — رسالة الخطأ مع إعادة المحاولة. */
  const [error, setError] = useState<string | null>(null);
  /* ش2: نص البحث في ذاكرة الصفحة وحدها (لا وصل ولا تخزين). */
  const [searchText, setSearchText] = useState("");
  const todaySection = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setRows((await fetchManageSaleRows()).sales);
    setError(null);
  }, []);
  /* #26/#27 (المرحلة 2-أ): الدالة المشتركة وحدها تقرر — انقطاع ← E-OFFLINE
   * مع إعادة محاولة (لا فراغاً)، و401 ← تحديث الجلسة فبوابة الدخول الموجودة،
   * و404 manage_v2_project ← البداية، وكل ما عداهما ← رسالة خطأ بلا انتقال. */
  const reload = useCallback(() => {
    load().catch((cause: unknown) => {
      const failure = classifyManageLoadFailure(cause);
      if (failure === "auth") {
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        navigate("/manage/start");
        return;
      }
      setError(manageErrorText(cause));
    });
  }, [load, navigate, refreshSession]);
  useEffect(() => {
    reload();
  }, [reload]);

  /* من يظهر: المتتبّع غير المخفي بأي حالة (§11 — الملغى يبقى بمخطط تسليمه). */
  const visible = useMemo(() => (rows ?? []).filter(row => row.tracked && !row.hiddenFromTracker), [rows]);
  /* ش2: نتائج البحث من الطلبات الظاهرة وحدها — الاسم وبنود الطلب ورقمه
   * (بعد تطبيع العربية)؛ النص الفارغ لا يبحث. */
  const searching = searchText.trim().length > 0;
  const searchResults = useMemo(
    () =>
      searching
        ? visible.filter(row =>
            matchesSearchText(searchText, [
              row.customerName,
              ...(Array.isArray(row.lineDescriptions) ? row.lineDescriptions : []),
              row.orderNo === null ? null : String(row.orderNo),
            ]),
          )
        : visible,
    [visible, searchText, searching],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, SaleRow[]>();
    for (const row of visible) {
      const day = row.deliveredOn ?? row.plannedDeliveryOn;
      const list = map.get(day) ?? [];
      list.push(row);
      map.set(day, list);
    }
    return map;
  }, [visible]);

  /* شريط الأسبوع: الأحد أولًا (R-5) — عبر بوابة العرض (STR-106). */
  const weekDays = useMemo(() => {
    const sunday = weekStartAnchor(weekAnchor);
    return Array.from({ length: 7 }, (_, i) => shiftLocalDate(sunday, i));
  }, [weekAnchor]);

  const selectedRows = byDay.get(selectedDay) ?? [];
  /* المتأخرة مثبتة أول القائمة — ولا تتكرر داخل مجموعات التاريخ (القراءة
   * المجموعة للمواصفة: مجموعة التثبيت تحل مكان مجموعة تاريخها) — أيام
   * القائمة من الصفوف غير المتأخرة وحدها (لا مجموعة فارغة ليوم متأخره). */
  const overdueRows = visible.filter(row => row.status === "overdue");
  const overdueIds = new Set(overdueRows.map(row => row.id));
  const listDays = useMemo(() => {
    const days = new Set<string>();
    for (const row of visible) {
      if (overdueIds.has(row.id)) continue;
      const day = row.deliveredOn ?? row.plannedDeliveryOn;
      if (day.length > 0) days.add(day);
    }
    return [...days].sort();
  }, [visible, overdueIds]);
  const todayVisible = weekDays.includes(today);

  /* القائمة تفتح على اليوم: تمرير إلى مجموعته بعد الرسم (إن وُجدت) —
   * النداء الاختياري يحرس بيئات بلا تمرير (jsdom). */
  useEffect(() => {
    if (mode === "list" && rows !== null) {
      todaySection.current?.scrollIntoView?.({ block: "start" });
    }
  }, [mode, rows]);

  /** 4أ/O-14: «احجز توصيلاً» بجانب كل طلب متتبّع — رقم الطلب والاسم فقط
   * يعبران إلى ديليفري (0.6 — بلا أي مبلغ). #22 (المرحلة 2-ج): وصف
   * المنتج الأول ليس عنواناً — حُذف &address=. */
  function bookDeliveryOf(row: SaleRow) {
    navigate(
      "/v2/booking/pick?sale=" +
        encodeURIComponent(row.id) +
        "&name=" +
        encodeURIComponent(row.customerName ?? ""),
    );
  }

  /** زر الصف حسب الحالة: «تم التسليم» للمجدول/المتأخر، «تحصيل» للمسلَّم غير المدفوع.
   * #42 (المرحلة 2-ج): العودة بعد الحفظ إلى المتتبّع بنفس اليوم والوضع. */
  function rowAction(row: SaleRow) {
    if (row.status === "scheduled" || row.status === "overdue") {
      return {
        labelKey: "a.deliver" as const,
        onClick: () => navigate(formTo(`/manage/op/deliver/${row.id}`)),
      };
    }
    if (row.status === "delivered_unpaid") {
      return {
        labelKey: "a.collect_now" as const,
        onClick: () => navigate(formTo(`/manage/op/collect?sale=${row.id}`)),
      };
    }
    return undefined;
  }

  /* #26/#27: الفشل يظهر برسالة وزر إعادة محاولة — لا قائمة فارغة كاذبة. */
  if (error !== null) {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {error}
        </Notice>
        <Button action="secondary" onClick={reload}>
          {t("a.retry")}
        </Button>
      </div>
    );
  }

  return (
    <div className="micro-manage-page">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.tracker")}</h1>
        <Button action="secondary" onClick={() => navigate("/manage/products")}>
          {t("s.products")}
        </Button>
        <Button action="create" onClick={() => navigate(formTo("/manage/op/sale"))}>
          {t("t.new_order")}
        </Button>
      </header>

      {/* ش2: حقل البحث تحت الرأس — يظهر حين يوجد أي طلب ظاهر فقط. */}
      {rows !== null && visible.length > 0 ? (
        <SearchField
          value={searchText}
          onChange={setSearchText}
          label={t("t.search")}
          testId="manage-tracker-search"
          resultCount={searching ? searchResults.length : undefined}
        />
      ) : null}

      <ChoiceRow>
        <ChoiceButton
          selected={mode === "calendar"}
          onClick={() => {
            setMode("calendar");
            lastTrackerMode = "calendar";
          }}
        >
          {t("t.calendar")}
        </ChoiceButton>
        <ChoiceButton
          selected={mode === "list"}
          onClick={() => {
            setMode("list");
            lastTrackerMode = "list";
          }}
        >
          {t("t.list")}
        </ChoiceButton>
      </ChoiceRow>

      {rows === null ? (
        <span className="micro-manage-page__loading" />
      ) : searching ? (
        /* ش2: النتائج قائمة واحدة من كل الأيام بصفوف C-09 نفسها وأزرارها
         * وتاريخ كل طلب — مكان التقويم أو القائمة. */
        <>
          {searchResults.length === 0 ? (
            <EmptyState title={t("e.empty_search")} />
          ) : (
            <div className="micro-manage-rows">
              {searchResults.map(row => (
                <Fragment key={row.id}>
                  <OrderRow
                    saleId={row.id}
                    customerName={row.customerName}
                    titleText={row.titleText}
                    firstLineDescription={row.firstLineDescription}
                    status={row.status}
                    paidText={paidOfText(row, "report")}
                    plannedText={formatDateR21(row.deliveredOn ?? row.plannedDeliveryOn)}
                    action={rowAction(row)}
                  />
                  <button
                    type="button"
                    className="micro-manage-link"
                    data-testid="tracker-book-delivery"
                    onClick={() => bookDeliveryOf(row)}
                  >
                    {tDelivery("o14.entry")}
                  </button>
                </Fragment>
              ))}
            </div>
          )}
        </>
      ) : mode === "calendar" ? (
        <>
          <div className="micro-manage-week">
            <div className="micro-manage-week__head">
              <button
                type="button"
                className="micro-manage-icon-button"
                aria-label={t("a.back")}
                onClick={() => setWeekAnchor(shiftLocalDate(weekDays[0]!, -7))}
              >
                ‹
              </button>
              {/* عنوان الشهر R-21 — يتبع الأسبوع المعروض لا اليوم المختار
               * (تدقيق L5: كان يبقى على شهر اليوم عند التنقل)؛ كبسته تفتح
               * منتقي التاريخ للقفز لأي يوم. */}
              <label className="micro-manage-week__month">
                {formatMonthR21(weekDays[3] ?? selectedDay)}
                <input
                  type="date"
                  className="micro-manage-week__picker"
                  value={selectedDay}
                  onChange={event => {
                    if (event.target.value.length > 0) {
                      setSelectedDay(event.target.value);
                      setWeekAnchor(event.target.value);
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="micro-manage-icon-button"
                aria-label={t("a.next")}
                onClick={() => setWeekAnchor(shiftLocalDate(weekDays[6]!, 1))}
              >
                ›
              </button>
            </div>
            <div className="micro-manage-week__days" role="grid">
              {weekDays.map(day => (
                <button
                  key={day}
                  type="button"
                  className={
                    "micro-manage-week__day" +
                    (day === today ? " micro-manage-week__day--today" : "") +
                    (day === selectedDay ? " micro-manage-week__day--selected" : "")
                  }
                  onClick={() => setSelectedDay(day)}
                >
                  <span>{day.slice(8, 10)}</span>
                  {(byDay.get(day) ?? []).length > 0 ? (
                    <span className="micro-manage-week__dot" aria-hidden="true" />
                  ) : null}
                </button>
              ))}
            </div>
            {/* «اليوم» يظهر فقط إذا كان اليوم خارج الشريط أو غير مختار. */}
            {!todayVisible || selectedDay !== today ? (
              <Button
                action="secondary"
                onClick={() => {
                  setSelectedDay(today);
                  setWeekAnchor(today);
                }}
              >
                {t("a.today")}
              </Button>
            ) : null}
          </div>
          {selectedRows.length === 0 ? (
            <EmptyState title={t("e.empty_orders_day")} />
          ) : (
            <div className="micro-manage-rows">
              {selectedRows.map(row => (
                <Fragment key={row.id}>
                  <OrderRow
                    saleId={row.id}
                    customerName={row.customerName}
                    titleText={row.titleText}
                    firstLineDescription={row.firstLineDescription}
                    status={row.status}
                    paidText={paidOfText(row, "report")}
                    action={rowAction(row)}
                  />
                  <button
                    type="button"
                    className="micro-manage-link"
                    data-testid="tracker-book-delivery"
                    onClick={() => bookDeliveryOf(row)}
                  >
                    {tDelivery("o14.entry")}
                  </button>
                </Fragment>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {visible.length === 0 ? (
            <EmptyState title={t("e.empty_tracker")} />
          ) : (
            <>
              {overdueRows.length > 0 ? (
                <section className="micro-manage-section">
                  <h2 className="micro-manage-section__title">{t("s.overdue_orders")}</h2>
                  <div className="micro-manage-rows">
                    {overdueRows.map(row => (
                      <Fragment key={row.id}>
                        <OrderRow
                          saleId={row.id}
                          customerName={row.customerName}
                          titleText={row.titleText}
                          firstLineDescription={row.firstLineDescription}
                          status={row.status}
                          paidText={paidOfText(row, "report")}
                          action={rowAction(row)}
                        />
                        <button
                          type="button"
                          className="micro-manage-link"
                          data-testid="tracker-book-delivery"
                          onClick={() => bookDeliveryOf(row)}
                        >
                          {tDelivery("o14.entry")}
                        </button>
                      </Fragment>
                    ))}
                  </div>
                </section>
              ) : null}
              {listDays.map(day => (
                <section
                  key={day}
                  ref={day === today ? todaySection : undefined}
                  className="micro-manage-section"
                >
                  <h2 className="micro-manage-section__title">{formatDateR21(day)}</h2>
                  <div className="micro-manage-rows">
                    {(byDay.get(day) ?? [])
                      .filter(row => !overdueIds.has(row.id))
                      .map(row => (
                        <Fragment key={row.id}>
                          <OrderRow
                            saleId={row.id}
                            customerName={row.customerName}
                            titleText={row.titleText}
                            firstLineDescription={row.firstLineDescription}
                            status={row.status}
                            paidText={paidOfText(row, "report")}
                            action={rowAction(row)}
                          />
                          <button
                            type="button"
                            className="micro-manage-link"
                            data-testid="tracker-book-delivery"
                            onClick={() => bookDeliveryOf(row)}
                          >
                            {tDelivery("o14.entry")}
                          </button>
                        </Fragment>
                      ))}
                  </div>
                </section>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
