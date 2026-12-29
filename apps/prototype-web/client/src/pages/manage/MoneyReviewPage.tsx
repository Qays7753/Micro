/**
 * أمر «راجع فلوسك» 29/12/2026 (ر4): الشاشة الواحدة /manage/review — اسم
 * ومدخل واحد لما هو موجود، تجمع ما هو موجود وتحل محل صفحات /manage/return/*
 * الثلاث (ر6 يحوّلها). تعرض فقط ما هو مفتوح، والعدّ آخراً:
 *
 * من الأعلى: «آخر مراجعة {التاريخ}» أو جملة الانقطاع القائمة
 * r.absence_intro. ثم الخطوات المفتوحة كل خطوة بعددها وبطاقاتها، بلا
 * ترقيم وبلا شريط تقدم (العدد يتغير بحسب ما هو مفتوح). ثم «عدّ فلوسك»
 * (ر5: يفتح /manage/reconcile القائمة بسياقه القائم).
 *
 * الأجوبة (جدول الأمر):
 *  - طلب: «تم التسليم»/«أُلغي» يفتحان نافذتي الطلب وترجعان إلى المراجعة،
 *    و«ما زال قائماً» بلا عملية.
 *  - دفعة موعد واحدة: «دفعت» يفتح نموذج المصروف معبّأً ومربوطاً بالدفعة
 *    (لا يُسجَّل شيء قبل «حفظ» — L2)، و«لن أدفعه هذه المرة» تخطٍّ (PS-8).
 *  - مجموعة دفعات: «دفعتها كلها» (ر2) بعد اختيار الصندوق وعرض المجموع،
 *    و«دفعت بعضها» تعرض الدفعات ليختار منها وتستعمل ر2 للمختار.
 *  - دين له تاريخ فات: «دفعت» يفتح نموذج السداد معبّأً والمبلغ قابل
 *    للتعديل.
 *  - دين مفتوح: «حُصِّل أو سُدِّد» بكامل المتبقي وبتاريخ اليوم — فوراً
 *    بصندوق واحد أو بعد اختيار الصندوق.
 *
 * «تراجع» (ر3): بعد كل جواب سجّل عملية، رسالة فيها «تراجع» لخمس ثوانٍ —
 * وتعمل أيضاً بعد الرجوع من نموذج التسليم أو المصروف أو السداد (النموذج
 * يرجع بـ?savedOps=). نجاحه يعيد البطاقة مفتوحة.
 *
 * البطاقة المُجابة تنطوي على جوابها وتبقى في مكانها؛ «ما زال قائماً»
 * يُحفظ لهذه المراجعة فقط في تخزين الجلسة بمفتاح المشروع وآخر مراجعة
 * (جهاز returnFlow المعمَّم) ويُمسح بعد «إنهاء» العدّ (مراجعة جديدة
 * تمسك مفاتيحها وحدها). التخطي مسموح ولا يمنع العدّ، وفشل أي حفظ يبقي
 * البطاقة مفتوحة مع رسالة الخطأ. المبالغ تحترم «إخفاء المبالغ»، ووجهة
 * الدين تُقرأ كلمةً «لك» أو «عليك» لا باللون وحده.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { Button, ChoiceRow, ChoiceButton, Notice } from "@/components/primitives";
import { OrderRow, paidOfText } from "@/components/manage/OrderRow";
import { t } from "@/application/manage/strings";
import { ageTextR19, fill, formatDateR21, manageErrorText } from "@/application/manage/presentation";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import { todayInAmman } from "@/application/time";
import {
  collectPayment,
  fetchReviewMoney,
  payDebt,
  payScheduleOccurrences,
  skipPaymentOccurrence,
  undoReviewAnswer,
  type ReviewMoneyPaymentCard,
  type ReviewMoneyResponse,
} from "@/application/manage/api";
import {
  pruneReturnFlowAnswers,
  readReturnFlowAnswers,
  reviewAnswersKey,
  saveReturnFlowAnswers,
  savedAnswerOf,
  type ReviewSavedKind,
} from "@/application/manage/returnFlow";

/** رسالة «تراجع» الخمس ثوان — عمليات الجواب ونوعه (نص الرسالة). */
interface UndoToast {
  operationIds: string[];
  kind: ReviewSavedKind;
  requestId: string;
}

type ReviewState =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; data: ReviewMoneyResponse };

/** مسودة مجموعة دفعات (اختيار الدفعات) — وصندوق بطاقات الصندوقين. */
type BoxKind = "cash" | "account";

const FIVE_SECONDS_MS = 5000;

export default function MoneyReviewPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const today = todayInAmman();

  const [state, setState] = useState<ReviewState>({ phase: "loading" });
  const [formError, setFormError] = useState<string | null>(null);
  /** البطاقات المنطوية: ما أُجيب في هذه الجلسة وما زال في القراءة. */
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  /** رسالة «تراجع» — تختفي وحدها بعد خمس ثوان. */
  const [toast, setToast] = useState<UndoToast | null>(null);
  const [busyCard, setBusyCard] = useState<string | null>(null);
  /** اختيار الدفعات في «دفعت بعضها» لكل مجموعة. */
  const [groupSelection, setGroupSelection] = useState<Record<string, Record<string, boolean>>>({});
  /** اختيار الصندوق (بطاقات الصندوقين — الافتراط آخر صندوق استُعمل C-02). */
  const [boxChoice, setBoxChoice] = useState<Record<string, BoxKind>>({});
  const toastTimer = useRef<number | null>(null);
  const consumedSaved = useRef(false);

  /** القراءة الواحدة: تحميل الخطوات وإجابات «ما زال قائماً» لهذه المراجعة
   *  (وتنظيف مفاتيح المراجعات والأحداث الأخرى — جهاز الجلسة المعمَّم). */
  const load = useCallback(async () => {
    try {
      const data = await fetchReviewMoney();
      const key = reviewAnswersKey(data.projectId, data.lastReviewOn);
      pruneReturnFlowAnswers(key);
      setFolded(readReturnFlowAnswers(key));
      setState({ phase: "ready", data });
    } catch (error) {
      setState({ phase: "error", message: manageErrorText(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** جواب مسجَّل من نموذج (تسليم/مصروف/سداد) رجع إلى المراجعة: رسالة
   *  «تراجع» تعمل بعد الرجوع من النموذج كما بعد الجواب المباشر. */
  useEffect(() => {
    if (consumedSaved.current) return;
    const saved = savedAnswerOf(search);
    if (saved === null) return;
    consumedSaved.current = true;
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({
      operationIds: saved.operationIds,
      kind: saved.kind,
      requestId: globalThis.crypto?.randomUUID() ?? `undo-${Math.random()}`,
    });
    toastTimer.current = window.setTimeout(() => setToast(null), FIVE_SECONDS_MS);
    navigate("/manage/review", { replace: true });
  }, [search, navigate]);

  if (state.phase === "loading") {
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
          {t("a.retry")}
        </Button>
      </div>
    );
  }

  const data = state.data;
  const boxes = data.countCash.boxes;
  const twoBoxes = boxes.length > 1;
  const defaultBox: BoxKind = data.countCash.lastBoxKind ?? boxes[0]?.kind ?? "cash";
  const sessionKey = reviewAnswersKey(data.projectId, data.lastReviewOn);
  const reviewFormFrom = encodeURIComponent("/manage/review");

  function showUndoToast(operationIds: string[], kind: ReviewSavedKind): void {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({
      operationIds,
      kind,
      requestId: globalThis.crypto?.randomUUID() ?? `undo-${Math.random()}`,
    });
    toastTimer.current = window.setTimeout(() => setToast(null), FIVE_SECONDS_MS);
  }

  /** طي بطاقة — «ما زال قائماً» يُحفظ لهذه المراجعة في تخزين الجلسة. */
  function foldCard(cardId: string, persist: boolean): void {
    setFolded(previous => {
      const next = { ...previous, [cardId]: true };
      if (persist) saveReturnFlowAnswers(sessionKey, next);
      return next;
    });
  }

  /** تنفيذ جواب مباشر سجّل عمليات (ر2/تسوية): النجاح يطوي البطاقة ويعرض
   *  رسالة «تراجع»؛ والفشل يبقيها مفتوحة مع رسالة الخطأ. */
  async function runRecordedAnswer(
    cardId: string,
    kind: ReviewSavedKind,
    run: () => Promise<string[]>,
  ): Promise<void> {
    setBusyCard(cardId);
    setFormError(null);
    try {
      const operationIds = await run();
      foldCard(cardId, false);
      showUndoToast(operationIds, kind);
    } catch (error) {
      setFormError(manageErrorText(error));
    } finally {
      setBusyCard(null);
    }
  }

  /** «تراجع» (ر3): نجاحه يعيد البطاقة مفتوحة (قراءة جديدة بالحالة
   *  الحقيقية)؛ ورفضه يظهر رسالته الواضحة ولا يتغير شيء. */
  async function onUndo(): Promise<void> {
    if (toast === null) return;
    setBusyCard("undo");
    try {
      await undoReviewAnswer({ requestId: toast.requestId, operationIds: toast.operationIds });
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      setToast(null);
      setFormError(null);
      await load();
    } catch (error) {
      setFormError(manageErrorText(error));
      setToast(null);
    } finally {
      setBusyCard(null);
    }
  }

  /* الخطوات المفتوحة — البطاقة المُجابة تنطوي وتبقى في مكانها. */
  const ordersOpen = data.overdueOrders.orders.filter(order => folded[`order:${order.saleId}`] !== true);
  const paymentsOpen = data.overduePayments.cards.filter(card => folded[paymentCardId(card)] !== true);
  const debtsOpen = data.openDebts.debts.filter(debt => folded[`debt:${debt.lineId}`] !== true);

  return (
    <div className="micro-manage-page" dir="rtl">
      <header className="micro-manage-head">
        <h1 className="micro-manage-head__title">{t("s.money_review")}</h1>
      </header>

      {/* الرأس: جملة الانقطاع القائمة أو «آخر مراجعة {التاريخ}». */}
      {data.openAbsence !== null ? (
        <p className="micro-manage-card__line" data-testid="review-intro">
          {fill("r.absence_intro", { days: String(data.openAbsence.daysSinceLastRecord) })}
        </p>
      ) : data.lastReviewOn !== null ? (
        <p className="micro-manage-card__line micro-manage-card__line--secondary" data-testid="review-last">
          {fill("r.last_review", { date: formatDateR21(data.lastReviewOn) })}
        </p>
      ) : null}

      {/* رسالة «تراجع» — خمس ثوان بعد كل جواب سجّل عملية (ر3). */}
      {toast !== null ? (
        <section className="micro-manage-card" data-testid="review-undo-toast" role="status">
          <p className="micro-manage-card__line">
            {toast.kind === "payment" ? t("r.payment_recorded") : t("a.deliver")}
          </p>
          <div className="micro-manage-card__actions">
            <Button action="quiet" onClick={() => void onUndo()} disabled={busyCard !== null}>
              {t("a.undo")}
            </Button>
          </div>
        </section>
      ) : null}

      {formError !== null ? (
        <Notice tone="error" role="alert">
          {formError}
        </Notice>
      ) : null}

      {/* ١. طلبات فات موعدها — بشرط ReturnOrdersPage نفسه (من القراءة). */}
      {data.overdueOrders.orders.length > 0 ? (
        <section className="micro-manage-section" data-testid="review-step-orders">
          <h2 className="micro-manage-section__title">
            {t("r.step_overdue_orders")} · {data.overdueOrders.count}
          </h2>
          <div className="micro-manage-rows">
            {data.overdueOrders.orders.map(order => (
              <div key={order.saleId} className="micro-manage-row micro-manage-row--card">
                <OrderRow
                  saleId={order.saleId}
                  customerName={order.customerName}
                  titleText={order.titleText}
                  firstLineDescription={order.firstLineDescription}
                  status="overdue"
                  paidText={paidOfText(order, "report")}
                  plannedText={`${t("f.planned_date")}: ${formatDateR21(order.plannedDeliveryOn)}`}
                  showStatus={folded[`order:${order.saleId}`] === true}
                />
                {folded[`order:${order.saleId}`] === true ? null : (
                  <div className="micro-manage-card__actions">
                    <Button
                      action="secondary"
                      onClick={() => navigate(`/manage/op/deliver/${order.saleId}?from=${reviewFormFrom}`)}
                    >
                      {t("a.deliver")}
                    </Button>
                    <Button
                      action="secondary"
                      onClick={() =>
                        navigate(`/manage/op/cancel-sale/${order.saleId}?from=${reviewFormFrom}`)
                      }
                    >
                      {t("r.cancelled")}
                    </Button>
                    <Button action="quiet" onClick={() => foldCard(`order:${order.saleId}`, true)}>
                      {t("r.still_open")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ٢. دفعات فات موعدها — بطاقة لكل موعد: مفردة أو مجموعة، ودين مؤرَّخ. */}
      {data.overduePayments.cards.length > 0 ? (
        <section className="micro-manage-section" data-testid="review-step-payments">
          <h2 className="micro-manage-section__title">
            {t("r.step_overdue_payments")} · {data.overduePayments.count}
          </h2>
          <div className="micro-manage-rows">
            {data.overduePayments.cards.map(card => renderPaymentCard(card))}
          </div>
        </section>
      ) : null}

      {/* ٣. ديون مفتوحة لك وعليك — بعد انقطاع فقط (القراءة تُخفيها بدونه). */}
      {data.openDebts.debts.length > 0 ? (
        <section className="micro-manage-section" data-testid="review-step-debts">
          <h2 className="micro-manage-section__title">
            {t("r.step_open_debts")} · {data.openDebts.count}
          </h2>
          <div className="micro-manage-rows">
            {data.openDebts.debts.map(debt => (
              <div key={debt.lineId} className="micro-manage-row micro-manage-row--card">
                <div className="micro-manage-row__main">
                  <span className="micro-manage-row__title">
                    {debt.counterpartyName ?? t("l.no_name")} ·{" "}
                    {debt.direction === "to_me" ? t("t.to_me") : t("t.by_me")}
                  </span>
                  <span className="micro-manage-row__amount">{visibleMoneyText(debt.outstandingText)}</span>
                </div>
                <span className="micro-manage-row__meta">{ageTextR19(debt.originOn, today)}</span>
                {folded[`debt:${debt.lineId}`] === true ? null : (
                  <div className="micro-manage-card__actions">
                    {twoBoxes ? (
                      <ChoiceRow>
                        <ChoiceButton
                          selected={boxOf(`debt:${debt.lineId}`) === "cash"}
                          onClick={() => setBoxOf(`debt:${debt.lineId}`, "cash")}
                        >
                          {t("f.cash")}
                        </ChoiceButton>
                        <ChoiceButton
                          selected={boxOf(`debt:${debt.lineId}`) === "account"}
                          onClick={() => setBoxOf(`debt:${debt.lineId}`, "account")}
                        >
                          {t("f.account")}
                        </ChoiceButton>
                      </ChoiceRow>
                    ) : null}
                    <Button
                      action="create"
                      disabled={busyCard !== null}
                      onClick={() =>
                        void runRecordedAnswer(`debt:${debt.lineId}`, "payment", async () => {
                          const input = {
                            requestId: globalThis.crypto?.randomUUID() ?? `settle-${Math.random()}`,
                            amountFils: debt.outstandingFils,
                            box: twoBoxes ? boxOf(`debt:${debt.lineId}`) : defaultBox,
                            balanceLineId: debt.lineId,
                            effectiveOn: today,
                          };
                          const outcome =
                            debt.direction === "to_me" ? await collectPayment(input) : await payDebt(input);
                          return [outcome.result.operationId];
                        })
                      }
                    >
                      {t("r.settled")}
                    </Button>
                    <Button action="quiet" onClick={() => foldCard(`debt:${debt.lineId}`, true)}>
                      {t("r.still_open")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* العدّ آخراً (ر5): يفتح المطابقة القائمة بسياقها القائم. */}
      <section className="micro-manage-section" data-testid="review-step-count">
        <div className="micro-manage-sheet__save">
          <Button
            action="save"
            block
            onClick={() =>
              navigate(
                data.openAbsence === null
                  ? `/manage/reconcile?from=${reviewFormFrom}&done=${encodeURIComponent("/")}`
                  : `/manage/reconcile?context=return_after_absence&from=${reviewFormFrom}&done=${encodeURIComponent("/")}`,
              )
            }
          >
            {t("a.count_money")}
          </Button>
        </div>
      </section>
    </div>
  );

  /** معرّف بطاقة الدفعات (للطي وإجابات الجلسة). */
  function paymentCardId(card: ReviewMoneyPaymentCard): string {
    if (card.kind === "group") return `payment:${card.scheduleId}`;
    if (card.kind === "single") return `payment:${card.scheduleId}:${card.dueOn}`;
    return `payment:${card.lineId}`;
  }

  /** صندوق بطاقة باختيار الصندوق (الافتراضي آخر صندوق استُعمل — C-02). */
  function boxOf(cardId: string): BoxKind {
    return boxChoice[cardId] ?? defaultBox;
  }
  function setBoxOf(cardId: string, box: BoxKind): void {
    setBoxChoice(previous => ({ ...previous, [cardId]: box }));
  }

  /** اختيار دفعات «دفعت بعضها» لكل مجموعة. */
  function selectionOf(cardId: string): Record<string, boolean> {
    return groupSelection[cardId] ?? {};
  }
  function toggleSelected(cardId: string, dueOn: string): void {
    setGroupSelection(previous => {
      const current = previous[cardId] ?? {};
      const next = { ...current };
      if (next[dueOn] === true) delete next[dueOn];
      else next[dueOn] = true;
      return { ...previous, [cardId]: next };
    });
  }

  /** بطاقة واحدة من بطاقات الدفعات — بحسب نوعها (جدول الأمر)؛ المُجابة
   *  تنطوي على جوابها وتبقى في مكانها (بلا أزرار). */
  function renderPaymentCard(card: ReviewMoneyPaymentCard): ReactNode {
    const cardId = paymentCardId(card);
    if (folded[cardId] === true) {
      /* المنطوية: السطر وحده — المفردة والدين المؤرَّخ بتاريخهما ومبلغيهما،
       * والمجموعة بعنوان سؤالها المجمّع ومجموعها. */
      if (card.kind === "group") {
        return (
          <div key={cardId} className="micro-manage-row micro-manage-row--card">
            <div className="micro-manage-row__main">
              <span className="micro-manage-row__title">
                {fill("r.overdue_group", { name: card.name, n: String(card.missedCount) })}
              </span>
              <span className="micro-manage-row__amount">{visibleMoneyText(card.totalText)}</span>
            </div>
          </div>
        );
      }
      return (
        <div key={cardId} className="micro-manage-row micro-manage-row--card">
          <div className="micro-manage-row__main">
            <span className="micro-manage-row__title">{card.name}</span>
            <span className="micro-manage-row__amount">{visibleMoneyText(card.amountText)}</span>
          </div>
          <span className="micro-manage-row__meta">{formatDateR21(card.dueOn)}</span>
        </div>
      );
    }
    if (card.kind === "single") {
      return (
        <div key={cardId} className="micro-manage-row micro-manage-row--card">
          <div className="micro-manage-row__main">
            <span className="micro-manage-row__title">{card.name}</span>
            <span className="micro-manage-row__amount">{visibleMoneyText(card.amountText)}</span>
          </div>
          <span className="micro-manage-row__meta">{formatDateR21(card.dueOn)}</span>
          <div className="micro-manage-card__actions">
            <Button
              action="create"
              onClick={() =>
                navigate(
                  `/manage/op/expense?review=1&schedule=${encodeURIComponent(card.scheduleId)}&dueOn=${card.dueOn}&amountFils=${card.amountFils}&category=${encodeURIComponent(card.category)}&from=${reviewFormFrom}`,
                )
              }
            >
              {t("a.paid")}
            </Button>
            <Button
              action="secondary"
              disabled={busyCard !== null}
              onClick={() => {
                setBusyCard(cardId);
                setFormError(null);
                skipPaymentOccurrence(card.scheduleId, card.dueOn)
                  .then(() => foldCard(cardId, false))
                  .catch(error => setFormError(manageErrorText(error)))
                  .finally(() => setBusyCard(null));
              }}
            >
              {t("r.pay_skip")}
            </Button>
            <Button action="quiet" onClick={() => foldCard(cardId, true)}>
              {t("r.still_open")}
            </Button>
          </div>
        </div>
      );
    }
    if (card.kind === "group") {
      const selection = selectionOf(cardId);
      const selectedDueOns = card.missed.filter(missed => selection[missed.dueOn] === true);
      return (
        <div key={cardId} className="micro-manage-row micro-manage-row--card">
          <div className="micro-manage-row__main">
            <span className="micro-manage-row__title">
              {fill("r.overdue_group", { name: card.name, n: String(card.missedCount) })}
            </span>
          </div>
          {card.missed.map(missed => (
            <label key={missed.dueOn} className="micro-manage-row__meta">
              <input
                type="checkbox"
                checked={selection[missed.dueOn] === true}
                onChange={() => toggleSelected(cardId, missed.dueOn)}
                data-testid={`review-select-${missed.dueOn}`}
              />
              {formatDateR21(missed.dueOn)} · {visibleMoneyText(missed.amountText)}
            </label>
          ))}
          <span className="micro-manage-row__meta">
            {t("l.total")}: {visibleMoneyText(card.totalText)}
          </span>
          {twoBoxes ? (
            <div className="micro-manage-field" role="group" aria-label={t("f.box")}>
              <ChoiceRow>
                <ChoiceButton selected={boxOf(cardId) === "cash"} onClick={() => setBoxOf(cardId, "cash")}>
                  {t("f.cash")}
                </ChoiceButton>
                <ChoiceButton
                  selected={boxOf(cardId) === "account"}
                  onClick={() => setBoxOf(cardId, "account")}
                >
                  {t("f.account")}
                </ChoiceButton>
              </ChoiceRow>
            </div>
          ) : null}
          <div className="micro-manage-card__actions">
            <Button
              action="create"
              disabled={busyCard !== null}
              onClick={() =>
                void runRecordedAnswer(cardId, "payment", async () => {
                  const outcome = await payScheduleOccurrences({
                    requestId: globalThis.crypto?.randomUUID() ?? `group-${Math.random()}`,
                    scheduleId: card.scheduleId,
                    dueOns: card.missed.map(missed => missed.dueOn),
                    box: twoBoxes ? boxOf(cardId) : defaultBox,
                  });
                  return outcome.result.operations.map(operation => operation.operationId);
                })
              }
            >
              {t("r.paid_all")}
            </Button>
            <Button
              action="secondary"
              disabled={busyCard !== null || selectedDueOns.length === 0}
              onClick={() =>
                void runRecordedAnswer(cardId, "payment", async () => {
                  const outcome = await payScheduleOccurrences({
                    requestId: globalThis.crypto?.randomUUID() ?? `some-${Math.random()}`,
                    scheduleId: card.scheduleId,
                    dueOns: selectedDueOns.map(missed => missed.dueOn),
                    box: twoBoxes ? boxOf(cardId) : defaultBox,
                  });
                  return outcome.result.operations.map(operation => operation.operationId);
                })
              }
            >
              {t("r.paid_some")}
            </Button>
            <Button action="quiet" onClick={() => foldCard(cardId, true)}>
              {t("r.not_paid")}
            </Button>
          </div>
        </div>
      );
    }
    /* دين له تاريخ فات: «دفعت» يفتح نموذج السداد معبّأً والمبلغ قابل للتعديل. */
    return (
      <div key={cardId} className="micro-manage-row micro-manage-row--card">
        <div className="micro-manage-row__main">
          <span className="micro-manage-row__title">{card.name}</span>
          <span className="micro-manage-row__amount">{visibleMoneyText(card.amountText)}</span>
        </div>
        <span className="micro-manage-row__meta">{formatDateR21(card.dueOn)}</span>
        <div className="micro-manage-card__actions">
          <Button
            action="create"
            onClick={() =>
              navigate(
                `/manage/op/collect?review=1&pay=1&line=${encodeURIComponent(card.lineId)}&amountFils=${card.amountFils}&box=${defaultBox}&from=${reviewFormFrom}`,
              )
            }
          >
            {t("a.paid")}
          </Button>
          <Button action="quiet" onClick={() => foldCard(cardId, true)}>
            {t("r.still_open")}
          </Button>
        </div>
      </div>
    );
  }
}
