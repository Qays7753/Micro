/**
 * M5.3 (UX P-21 «تفاصيل الطلب» + §6): كل شي عن الطلب وكل إجراء متاح عليه
 * حسب حالته — الرأس (الاسم + الحالة + تعديل + ⋯)، الدفع وخط الرد المفتوح،
 * الربح المتوقع، التواريخ (المخطط/الفعلي/التسجيل/آخر تعديل)، البنود،
 * السعر النهائي، تكلفة التوصيل (+ إضافة)، الملاحظة، السجل المالي (صفوف
 * C-10: التاريخ والنوع والمبلغ والصندوق مع صندوقين)، المتتبّع (الحذف
 * والإضافة من هنا وحده)، وشريط الإجراءات (أساسي واحد حسب الحالة والباقي
 * في ⋯).
 *
 * كل رقم من استجابة الخادم كما هي (صفر حساب)؛ أزرار الحالات توجّه لنماذجها
 * (M5.8/M5.9) وروابطها القانونية.
 *
 * و3 (أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026): إجراء «شارك
 * الملخص» في قائمة ⋯ لكل طلب غير ملغى — القائمة تظهر حتى لو كان هو
 * الإجراء الوحيد — يفتح ورقة الرسالة المشتركة بملخص من الحقول المسموحة
 * وحدها (دالة بناء نقية) وبالباقي نص الخادم الجديد؛ لا إرسال تلقائي ولا
 * حفظ للنص.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useNetworkSession } from "@/app/useNetworkSession";
import { Edit, MoreHorizontal, Plus } from "lucide-react";
import { Button, EmptyState, Notice } from "@/components/primitives";
import { OrderRow, saleStatusText } from "@/components/manage/OrderRow";
import { manageFormLink } from "@/components/manage/formLinks";
import { MessageSheet } from "@/components/manage/MessageSheet";
import { buildSaleSummary } from "@/application/manage";
import { t, type ManageStringKey } from "@/application/manage/strings";
import {
  fill,
  formatDateR21,
  jodInputText,
  jodSignedAmountText,
  manageErrorText,
} from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import {
  addSaleToTracker,
  classifyManageLoadFailure,
  fetchManageProducts,
  fetchManageProject,
  fetchSaleDetails,
  type SaleDetailsResponse,
} from "@/application/manage/api";
import { saveAsProductEditorLink, saveAsProductPrefillPriceFils } from "@/application/manage/productPrefill";

/** أسماء أنواع السجل المالي (جدول ج-1) — المفتاح حسب العملية. */
const HISTORY_KIND_LABELS: Readonly<Record<string, ManageStringKey>> = {
  "OP-SALE-CREATE": "op.sale",
  "OP-PREPAYMENT": "a.prepayment",
  "OP-DELIVER": "op.deliver",
  "OP-CANCEL-SALE": "op.cancel_sale",
  "OP-RETURN": "a.return",
  "OP-PRICE-CORRECTION": "a.price_correction",
  "OP-UNDO-DELIVERY": "a.undo_delivery",
  "OP-COLLECT": "op.collect",
  "OP-WRITE-OFF": "f.short_writeoff",
  "OP-PAY": "op.pay",
  /* تدقيق L3 (جدول ج-1): «توصيل طلب» — لا «تكلفة التوصيل». */
  "OP-SALE-DELIVERY-COST": "sale_delivery",
};

/** نص الصندوق (C-10: «الصندوق (مع صندوقين بس)»). */
function boxText(boxKind: string): string {
  return boxKind === "cash" ? t("f.cash") : t("f.account");
}

/** #46 (المرحلة 2-أ): أسماء الخطوات في النص المعتمد — «انحفظ الطلب،
 * ولم يكتمل: {step}. أكمل من هنا.» */
const INCOMPLETE_STEP_LABELS: Readonly<Record<string, ManageStringKey>> = {
  deliver: "s.incomplete_deliver",
  prepayment: "s.incomplete_prepayment",
  "delivery-cost": "s.incomplete_delivery_cost",
};

export default function SaleDetailPage() {
  const [, navigate] = useLocation();
  /* #26/#27 (المرحلة 2-أ): عند 401 تُحدَّث الجلسة فتظهر شاشة الدخول الموجودة
   * (NetworkSessionGate) — لا شاشة ولا تحويل جديد. */
  const { refresh: refreshSession } = useNetworkSession();
  const params = useParams<{ id: string }>();
  const saleId = params.id ?? "";
  /* #46: الطلب انحفظ وفشلت خطوة لاحقة (التسليم/الدفعة/تكلفة التوصيل) —
   * النص المعتمد مع سبب الخطأ؛ والصفحة تعرض الحالة من الخادم فلا تتكرر
   * خطوة نُفذت وانقطع ردها. */
  const searchParams = new URLSearchParams(useSearch());
  const incompleteStep = searchParams.get("incomplete");
  const incompleteError = searchParams.get("error");
  const [details, setDetails] = useState<SaleDetailsResponse | null>(null);
  const [missing, setMissing] = useState(false);
  /* #26/#27: فشل التحميل ليس «غير موجود» — رسالة الخطأ مع إعادة المحاولة. */
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /* و3: نص ملخص الطلب المعروض في الورقة — null = لا ورقة؛ إغلاقها يلغيه.
   * واسم المشروع لسطر «ملخص طلبك من …» — قراءة ثانوية لا تُسقط الصفحة. */
  const [summary, setSummary] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectNameSettled, setProjectNameSettled] = useState(false);
  /* أمر أساس القالب 2/1/2027 (البند 8): الخطوة التالية بعد حفظ البيع هي
   * «شارك الملخص»، وهي موجودة اليوم في هذه الصفحة؛ القدوم منها (?share=1)
   * يفتح ورقة الملخص مباشرة بلا كبسة ثانية، ومرة واحدة بعد اكتمال القراءة. */
  const openShareOnArrival = searchParams.get("share") === "1";
  const shareOpened = useRef(false);
  /* مق2 (27/12/2026): فشل قراءة المنتجات عند «احفظه كمنتج» — رسالة بلا
   * انتقال (التحقق من الاسم نفسه يتعذّر بلا القراءة، فلا فتح للمحرر). */
  const [saveAsProductError, setSaveAsProductError] = useState<string | null>(null);

  /* #26/#27 (المرحلة 2-أ): الدالة المشتركة وحدها تقرر — انقطاع ← E-OFFLINE
   * مع إعادة محاولة (لا فراغاً)، و401 ← تحديث الجلسة فبوابة الدخول الموجودة،
   * و404 manage_v2_project ← البداية، و404 آخر (manage_v2_sale: طلب غير
   * موجود فعلاً) ← الفراغ الصادق القائم، وكل ما عداهما ← رسالة خطأ. */
  const load = useCallback(async () => {
    try {
      setDetails(await fetchSaleDetails(saleId));
      setMissing(false);
      setError(null);
    } catch (cause: unknown) {
      const failure = classifyManageLoadFailure(cause);
      if (failure === "auth") {
        void refreshSession();
        return;
      }
      if (failure === "project-missing") {
        navigate("/manage/start");
        return;
      }
      if (failure === "not-found") {
        setMissing(true);
        return;
      }
      setError(manageErrorText(cause));
    }
  }, [navigate, refreshSession, saleId]);
  useEffect(() => {
    if (saleId.length > 0) void load();
    else setMissing(true);
  }, [load, saleId]);
  useEffect(() => {
    void fetchManageProject().then(
      project => {
        setProjectName(project.name);
        setProjectNameSettled(true);
      },
      () => {
        setProjectName("");
        setProjectNameSettled(true);
      },
    );
  }, []);
  useEffect(() => {
    if (!openShareOnArrival || shareOpened.current || details === null || !projectNameSettled) return;
    if (details.sale.status === "cancelled") return;
    shareOpened.current = true;
    setSummary(
      buildSaleSummary({
        projectName,
        orderNo: details.sale.orderNo,
        lines: details.lines.map(line => ({
          description: line.description,
          quantityMilli: line.quantityMilli,
          unitLabel: line.unitLabel,
        })),
        finalPriceText: details.sale.finalPriceText,
        paidFils: details.sale.paidFils,
        remainingText: details.sale.remainingText,
        deliveredOn: details.sale.deliveredOn,
        plannedDeliveryOn: details.sale.plannedDeliveryOn,
        plannedTimeMinutes: details.sale.plannedTimeMinutes,
      }),
    );
  }, [openShareOnArrival, details, projectName, projectNameSettled]);

  if (missing) {
    return (
      <div className="micro-manage-page">
        <EmptyState title={t("e.empty_search")} />
        <Button action="secondary" onClick={() => navigate("/")}>
          {t("a.back")}
        </Button>
      </div>
    );
  }
  /* #26/#27: الفشل (انقطاع/خادم) يظهر برسالة وزر إعادة محاولة — لا «لا نتائج». */
  if (error !== null) {
    return (
      <div className="micro-manage-page">
        <Notice tone="error" role="alert">
          {error}
        </Notice>
        <Button action="secondary" onClick={() => void load()}>
          {t("a.retry")}
        </Button>
      </div>
    );
  }
  if (details === null) {
    return (
      <div className="micro-manage-page" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }

  /* #46: إشعار الخطوة الناقصة أعلى الصفحة (النص المعتمد + السبب). */
  const incompleteNotice =
    incompleteStep !== null && INCOMPLETE_STEP_LABELS[incompleteStep] !== undefined ? (
      <Notice tone="error" data-testid="manage-sale-incomplete">
        {fill("S-SALE-INCOMPLETE", { step: t(INCOMPLETE_STEP_LABELS[incompleteStep]!) })}
        {incompleteError !== null && incompleteError.length > 0 ? (
          <span className="micro-manage-card__line micro-manage-card__line--secondary">
            {incompleteError}
          </span>
        ) : null}
      </Notice>
    ) : null;

  const { sale } = details;
  /* #42 (المرحلة 2-ج): روابط النماذج من صفحة الطلب تحمل from = الصفحة
   * نفسها فبعد الحفظ يعود إليها (تحصيل وسداد كذلك — كانا يذهبان إلى
   * المستحقات). */
  const formTo = (formPath: string): string => manageFormLink(formPath, `/manage/sale/${sale.id}`);
  /* مق2 (أمر المالك 27/12/2026 — «حفظ البند النصي كمنتج»): البند بلا
   * productId في تفاصيل الطلب يفتح محرر المنتج معبأ بالاسم والسعر — سعر
   * الوحدة إن وُجد، وإلا بند واحد: السعر النهائي ÷ الكمية بلا كسر فلس.
   * منتج بالاسم نفسه يُفتح هو (لا نسخة ثانية). لا إنشاء تلقائي ولا أي
   * كتابة هنا: البيع القديم لا يتغير — لا سعره ولا ربحه ولا بنوده. */
  const saveLineAsProduct = async (line: SaleDetailsResponse["lines"][number]): Promise<void> => {
    setSaveAsProductError(null);
    const priceFils = saveAsProductPrefillPriceFils({
      unitPriceFils: line.unitPriceFils,
      linesCount: details.lines.length,
      finalPriceFils: sale.finalPriceFils,
      quantityMilli: line.quantityMilli,
    });
    try {
      const listing = await fetchManageProducts();
      const existing = [...listing.active, ...listing.archived].find(
        product => product.name === line.description,
      );
      navigate(
        existing !== undefined
          ? `/manage/products/${existing.productId}`
          : saveAsProductEditorLink(line.description, priceFils),
      );
    } catch (cause: unknown) {
      setSaveAsProductError(manageErrorText(cause));
    }
  };
  const status = sale.status;
  const isScheduled = status === "scheduled" || status === "overdue";
  const isDelivered = status === "delivered_unpaid" || status === "completed";
  const hasOpenRefund = sale.customerRefundDueFils !== null;
  const twoBoxes = details.boxesCount > 1;

  /** الأزرار بحسب انتقالات §6 — الأساسي حسب الحالة والباقي بقائمة ⋯. */
  const actions: Array<{ key: ManageStringKey; to: string; primary?: boolean }> = [];
  if (isScheduled) {
    actions.push({ key: "a.deliver", to: formTo(`/manage/op/deliver/${sale.id}`), primary: true });
    actions.push({ key: "a.prepayment", to: formTo(`/manage/op/prepayment/${sale.id}`) });
    actions.push({ key: "a.cancel", to: formTo(`/manage/op/cancel-sale/${sale.id}`) });
  }
  if (status === "delivered_unpaid") {
    actions.push({ key: "a.collect_now", to: formTo(`/manage/op/collect?sale=${sale.id}`), primary: true });
    actions.push({ key: "f.short_writeoff", to: formTo(`/manage/op/writeoff?sale=${sale.id}`) });
    actions.push({ key: "a.return", to: formTo(`/manage/op/return/${sale.id}`) });
    actions.push({ key: "a.price_correction", to: formTo(`/manage/op/price-correction/${sale.id}`) });
    actions.push({ key: "a.undo_delivery", to: formTo(`/manage/op/undo-delivery/${sale.id}`) });
  }
  if (status === "completed") {
    actions.push({ key: "a.return", to: formTo(`/manage/op/return/${sale.id}`) });
    actions.push({ key: "a.price_correction", to: formTo(`/manage/op/price-correction/${sale.id}`) });
    actions.push({ key: "a.undo_delivery", to: formTo(`/manage/op/undo-delivery/${sale.id}`) });
  }
  if (hasOpenRefund) {
    /* «سداد» أساسي إذا ما في غيره (مكتمل/ملغى)؛ وإلا فهو بالقائمة الثانوية. */
    actions.push({
      key: "op.pay",
      to: formTo(`/manage/op/collect?refund=${sale.id}`),
      primary: !isScheduled && status !== "delivered_unpaid",
    });
  }
  const primaryActions = actions.filter(action => action.primary);
  const secondaryActions = actions.filter(action => !action.primary);
  /* و3: «شارك الملخص» لكل طلب غير ملغى — والقائمة تظهر حتى لو كان وحده. */
  const canShareSummary = status !== "cancelled";

  return (
    <div className="micro-manage-page">
      {incompleteNotice}
      <header className="micro-manage-head">
        {/* ق2 (27/12/2026): العنوان الجاهز من الخادم كبيراً والاسم تحته —
         *  «بدون اسم» لا يظهر عنواناً كبيراً في أي شاشة. */}
        <h1 className="micro-manage-head__title">
          {sale.titleText.length > 0 ? sale.titleText : (sale.customerName ?? t("l.no_name"))}{" "}
          <span className="micro-manage-chip">{saleStatusText(status)}</span>
        </h1>
        <p className="micro-manage-head__subtitle">{sale.customerName ?? t("l.no_name")}</p>
        {/* نق12 (أمر المالك 28/12/2026 — manage-batch-a): الرقم القصير نصاً
         *  تحت الاسم — ولا يظهر إن كان فارغاً (طلب قديم بلا رقم). */}
        {sale.orderNo !== null ? (
          <p className="micro-manage-head__subtitle">{fill("l.order_no", { N: String(sale.orderNo) })}</p>
        ) : null}
        <button
          type="button"
          className="micro-manage-icon-button"
          aria-label={t("a.edit")}
          onClick={() => navigate(formTo(`/manage/op/sale?id=${sale.id}`))}
        >
          <Edit aria-hidden="true" />
        </button>
        <button
          type="button"
          className="micro-manage-icon-button"
          aria-label="⋯"
          onClick={() => setMenuOpen(open => !open)}
        >
          <MoreHorizontal aria-hidden="true" />
        </button>
      </header>

      {/* قائمة ⋯: الإجراءات الثانوية (الأساسي بشريط الإجراءات) و«شارك الملخص»
          (و3) لكل طلب غير ملغى — تظهر حتى لو كان الإجراء الوحيد. */}
      {menuOpen && (secondaryActions.length > 0 || canShareSummary) ? (
        <div className="micro-manage-rows">
          {secondaryActions.map(action => (
            <button
              key={action.key + action.to}
              type="button"
              className="micro-manage-row"
              onClick={() => navigate(action.to)}
            >
              <span className="micro-manage-row__title">{t(action.key)}</span>
            </button>
          ))}
          {canShareSummary ? (
            <button
              type="button"
              className="micro-manage-row"
              data-testid="manage-sale-share-summary"
              onClick={() =>
                setSummary(
                  buildSaleSummary({
                    projectName,
                    orderNo: sale.orderNo,
                    lines: details.lines.map(line => ({
                      description: line.description,
                      quantityMilli: line.quantityMilli,
                      unitLabel: line.unitLabel,
                    })),
                    finalPriceText: sale.finalPriceText,
                    paidFils: sale.paidFils,
                    remainingText: sale.remainingText,
                    deliveredOn: sale.deliveredOn,
                    plannedDeliveryOn: sale.plannedDeliveryOn,
                    plannedTimeMinutes: sale.plannedTimeMinutes,
                  }),
                )
              }
            >
              <span className="micro-manage-row__title">{t("w.share_summary")}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* الدفع + خط الرد المفتوح + الربح المتوقع. */}
      <section className="micro-manage-card">
        <p className="micro-manage-card__line">
          {/* المدفوع كله: «مدفوع بالكامل» (كلمة واحدة لكل شيء، مرجع 2/1/2027). */}
          {sale.paidOfFils !== null && sale.paidOfFils === sale.paidFils
            ? t("f.pay_full")
            : sale.paidOfFils === null
              ? fill("l.paid_only", { X: `${jodInputText(sale.paidFils)} ${t("l.currency")}` })
              : fill("l.paid_of", {
                  X: `${jodInputText(sale.paidFils)} ${t("l.currency")}`,
                  Y: `${jodInputText(sale.paidOfFils)} ${t("l.currency")}`,
                })}
        </p>
        {hasOpenRefund ? (
          <p className="micro-manage-card__line">
            {fill("S-REFUND-DUE", { amount: sale.customerRefundDueText ?? "" })}
          </p>
        ) : null}
        {sale.expectedProfitFils !== null ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {/* #21 (المرحلة 2-ج): منسّق العرض الموقَّع — السالب بإشارته
             * (كان jodInputText يرجع فارغاً للسالب). */}
            {t("l.expected_profit")} {visibleMoneyText(jodSignedAmountText(sale.expectedProfitFils))}{" "}
            {t("l.currency")}
          </p>
        ) : null}
      </section>

      {/* التواريخ: المخطط والفعلي والتسجيل وآخر تعديل. */}
      <section className="micro-manage-card">
        <p className="micro-manage-card__line micro-manage-card__line--secondary">
          {t("f.planned_date")}: {formatDateR21(sale.plannedDeliveryOn)}
        </p>
        {sale.deliveredOn !== null ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {t("f.actual_date")}: {formatDateR21(sale.deliveredOn)}
          </p>
        ) : null}
        <p className="micro-manage-card__line micro-manage-card__line--secondary">
          {t("f.registered")}: {formatDateR21(sale.registeredOn)}
        </p>
        {sale.lastEditOn !== null ? (
          <p className="micro-manage-card__line micro-manage-card__line--secondary">
            {fill("l.last_edit", { date: formatDateR21(sale.lastEditOn) })}
          </p>
        ) : null}
      </section>

      {/* البنود: وصف · كمية مع الوحدة · سعر الوحدة كما أُدخل؛ ومق2: زر
          «احفظه كمنتج» للبند النصي وحده (بلا productId). */}
      <section className="micro-manage-section">
        <h2 className="micro-manage-section__title">{t("f.lines")}</h2>
        {saveAsProductError !== null ? (
          <Notice tone="error" role="alert" data-testid="manage-save-as-product-error">
            {saveAsProductError}
          </Notice>
        ) : null}
        <div className="micro-manage-rows">
          {details.lines.map(line => (
            <div key={line.id} className="micro-manage-row">
              <span className="micro-manage-row__main">
                <span className="micro-manage-row__title">{line.description}</span>
                <span className="micro-manage-row__meta">
                  {t("f.quantity")}: {jodInputText(line.quantityMilli)}
                  {line.unitLabel !== null ? ` ${line.unitLabel}` : ""}
                </span>
              </span>
              {line.unitPriceFils !== null ? (
                <span className="micro-manage-row__meta">
                  {t("f.unit_price")}: {visibleMoneyText(jodInputText(line.unitPriceFils))} {t("l.currency")}
                </span>
              ) : null}
              {line.productId === null ? (
                <Button
                  action="quiet"
                  data-testid={`manage-save-as-product-${line.id}`}
                  onClick={() => void saveLineAsProduct(line)}
                >
                  {t("a.save_as_product")}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* السعر النهائي. */}
      {sale.finalPriceText !== null ? (
        <section className="micro-manage-card">
          <p className="micro-manage-card__line">
            {t("f.final_price")}: {sale.finalPriceText}
          </p>
        </section>
      ) : null}

      {/* تكلفة التوصيل التي دفعتها: القسم ما دام الطلب غير ملغى (زر «+»
       * يظهر حتى مع عدم وجود حركات — P-21 §7/جدول الأزرار). */}
      {status !== "cancelled" ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("f.sale_delivery")}</h2>
          {details.deliveryCosts.length > 0 ? (
            <div className="micro-manage-rows">
              {details.deliveryCosts.map(cost => (
                <button
                  key={cost.operationId}
                  type="button"
                  className="micro-manage-row"
                  onClick={() => navigate(`/manage/activity/${cost.operationId}`)}
                >
                  <span className="micro-manage-row__main">
                    <span className="micro-manage-row__title">
                      {cost.source === "personal"
                        ? t("f.personal_money")
                        : cost.source === "cash"
                          ? t("f.cash")
                          : t("f.account")}
                    </span>
                    <span className="micro-manage-row__amount">{visibleMoneyText(cost.amountText)}</span>
                  </span>
                  <span className="micro-manage-row__meta">{formatDateR21(cost.effectiveOn)}</span>
                </button>
              ))}
            </div>
          ) : null}
          <Button action="secondary" onClick={() => navigate(formTo(`/manage/op/sale-delivery/${sale.id}`))}>
            <Plus aria-hidden="true" /> {t("f.sale_delivery")}
          </Button>
        </section>
      ) : null}

      {/* الملاحظة. */}
      {sale.note !== null && sale.note.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("f.note")}</h2>
          <p className="micro-manage-card__line">{sale.note}</p>
        </section>
      ) : null}

      {/* السجل المالي: صفوف C-10 — التاريخ والنوع والمبلغ والصندوق
       * (مع صندوقين فقط) ووسما «معدَّلة»/«ملغاة». */}
      {details.history.length > 0 ? (
        <section className="micro-manage-section">
          <h2 className="micro-manage-section__title">{t("s.sale_history")}</h2>
          <div className="micro-manage-rows">
            {details.history.map(entry => (
              <button
                key={entry.operationId}
                type="button"
                className="micro-manage-row"
                onClick={() => navigate(`/manage/activity/${entry.operationId}`)}
              >
                <span className="micro-manage-row__main">
                  <span className="micro-manage-row__title">
                    {HISTORY_KIND_LABELS[entry.kind] === undefined
                      ? entry.kind
                      : t(HISTORY_KIND_LABELS[entry.kind]!)}
                    {entry.corrected ? ` · ${t("l.edited")}` : ""}
                    {entry.status === "reversed" ? ` · ${t("l.cancelled_op")}` : ""}
                  </span>
                  {entry.amountText !== null ? (
                    <span className="micro-manage-row__amount">{visibleMoneyText(entry.amountText)}</span>
                  ) : null}
                </span>
                <span className="micro-manage-row__meta">
                  {formatDateR21(entry.effectiveOn)}
                  {twoBoxes && entry.boxKind !== null ? ` · ${boxText(entry.boxKind)}` : ""}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* المتتبّع: الحذف/الإضافة من هنا وحده (إخفاء بلا أثر مالي — T31)؛
          M5.9 (P-78): الحذف عبر نافذة تأكيد — لم يعد فعلًا مباشرًا. */}
      {sale.tracked && !sale.hiddenFromTracker ? (
        <Button action="quiet" onClick={() => navigate(formTo(`/manage/op/tracker-hide/${sale.id}`))}>
          {t("a.hide_tracker")}
        </Button>
      ) : (
        <Button action="quiet" onClick={() => void addSaleToTracker(sale.id).then(() => void load())}>
          {t("a.add_to_tracker")}
        </Button>
      )}

      {/* شريط الإجراءات: الأساسي حسب الحالة. */}
      {primaryActions.length > 0 ? (
        <div className="micro-manage-sheet__save">
          {primaryActions.map(action => (
            <Button key={action.key + action.to} action="create" block onClick={() => navigate(action.to)}>
              {t(action.key)}
            </Button>
          ))}
        </div>
      ) : null}

      {/* و3: ورقة ملخص الطلب — لا تُفتح إلا بضغط «شارك الملخص» وإغلاقها يلغي التعديل. */}
      {summary !== null ? (
        <MessageSheet title={t("w.share_summary")} initialText={summary} onClose={() => setSummary(null)} />
      ) : null}
    </div>
  );
}
