/**
 * أوراق تنفيذ السائق D-10 (الجزء 3ج — المواصفة §9) + خطاف طابور انقطاء
 * G-07: الأوراق الأربع (استلمت/وصّلت ومعها المال/تعذّر/أرجعت) والاعتراض
 * على «لم يحضر» (قرار 18) و«سلّمت المبلغ» (ر-ص9) وإلغاء السائق بعد
 * التأكيد (11.3) — كل ورقة تُرسل عبر طابور G-07 (تُحفظ بوقت الضغط عند
 * الانقطاع وتُرسل وحدها عند عودة الاتصال بوقتها الأصلي) والرفض الخادمي
 * يُعرض صادقًا. مشترك بين D-08 (أزرار الصفوف) وD-09 (بطاقة الحالة).
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t, tf } from "@/application/delivery/strings";
import { deliveryMoneyText, formatDeliveryMinor } from "@/components/delivery/Money";
import {
  driverCancelAfterConfirm,
  driverObjectNoShow,
  flushOutbox,
  queueDriverSheet,
  readOutbox,
  type DeliveryV2SheetOutcome as SheetOutcome,
} from "@/application/delivery";
import {
  COD_NOT_RECEIVED_REASON_KEYS,
  DRIVER_CANCEL_REASON_KEYS,
  FAILURE_REASON_KEYS,
  FULL_DAY_FAILURE_REASON_KEYS,
  ReasonList,
  ReportSheet,
  majorInputToMinor,
} from "@/components/delivery/ExecutionSheetsShared";

export interface DriverSheetContext {
  bookingId: string;
  bookingNo: number;
  fullDay: boolean;
  projectName: string;
  /** المستلم (توصيل لعميل) أو اسم المشروع (إحضار أغراض/يوم كامل). */
  recipientLabel: string;
  codAmountMinor: string | null;
  agreedFareMinor: string | null;
  money: { receivedMinor: string | null; handedAt: number | null; netMinor: string | null };
  onDone: () => void;
}

/** نتيجة واحدة لكل ورقة: أُرسلت / في الطابور / رفضت. */
type SheetSend = { kind: "sent" } | { kind: "queued" } | { kind: "rejected"; reason: string };

/** خطاف G-07: يفرّغ الطابور عند عودة الاتصال وعند فتح الشاشة. */
export function useOutboxFlush(reload: () => void): { rejected: string[] } {
  const [rejected, setRejected] = useState<string[]>([]);
  const flush = useCallback(async () => {
    const result = await flushOutbox();
    if (result.sent.length > 0) reload();
    if (result.rejected.length > 0) {
      setRejected(current => [...current, ...result.rejected.map(entry => entry.reason)]);
      reload();
    }
  }, [reload]);
  useEffect(() => {
    void flush();
    const onOnline = () => void flush();
    globalThis.addEventListener("online", onOnline);
    return () => globalThis.removeEventListener("online", onOnline);
  }, [flush]);
  return { rejected };
}

/** شارة «بانتظار الاتصال» لخطوة محفوظة في الطابور لهذا الحجز. */
export function OutboxWaitingBadge({ bookingId }: { bookingId: string }) {
  const pending = readOutbox().filter(entry => entry.bookingId === bookingId);
  if (pending.length === 0) return null;
  return (
    <p className="micro-dl-body" data-testid="g07-waiting">
      {t("g07.waiting")}
    </p>
  );
}

/** معطيات ورقة السائق — المال بوحدات صغرى نصية (لا قوالب مجهولة ولا قسر). */
interface DriverSheetPayload {
  receivedMinor?: string;
  notReceivedReasonKey?: string;
  reasonKey?: string;
}

async function sendSheet(
  bookingId: string,
  sheet: "pickup" | "deliver" | "fail" | "return",
  payload: DriverSheetPayload,
): Promise<SheetSend> {
  try {
    const outcome: SheetOutcome = await queueDriverSheet(bookingId, sheet, payload);
    if (outcome.queued) return { kind: "queued" };
    return { kind: "sent" };
  } catch (error) {
    return { kind: "rejected", reason: error instanceof Error ? error.message : t("v2.error.title") };
  }
}

/** D-10.1: «استلمت الغرض» (اليوم الكامل: «بدأت اليوم») — ورقة تأكيد. */
export function PickupSheet({ context }: { context: DriverSheetContext }) {
  const [result, setResult] = useState<SheetSend | null>(null);
  const send = async () => {
    const sent = await sendSheet(context.bookingId, "pickup", {});
    setResult(sent);
    if (sent.kind === "sent") context.onDone();
  };
  return (
    <section className="micro-dl-sheet" data-testid="d10-pickup-sheet" aria-label={t("d10.pickup_title")}>
      <h2>{context.fullDay ? t("d10.pickup_title_fd") : t("d10.pickup_title")}</h2>
      <p className="micro-dl-body">{t("d10.pickup_body")}</p>
      {result !== null && result.kind === "rejected" ? (
        <p className="micro-dl-body" data-testid="d10-pickup-rejected">
          {tf("g07.rejected", { الخطوة: t("g07.step_pickup"), السبب: result.reason })}
        </p>
      ) : null}
      <Button data-testid="d10-pickup-yes" onClick={() => void send()} disabled={result?.kind === "queued"}>
        {context.fullDay ? t("d10.pickup_yes_fd") : t("d10.pickup_yes")}
      </Button>
    </section>
  );
}

/** D-10.2: «وصّلت» ومعها المال (استلمت المبلغ أو لم أستلمه بسبب 11.5). */
export function DeliverSheet({ context }: { context: DriverSheetContext }) {
  const [amount, setAmount] = useState("");
  const [notReceived, setNotReceived] = useState(false);
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [result, setResult] = useState<SheetSend | null>(null);
  const [netLine, setNetLine] = useState<string | null>(null);

  const moneyNeeded = context.codAmountMinor !== null;
  const title = context.fullDay ? t("d10.deliver_title_fd") : t("d10.deliver_title_project");

  const send = async () => {
    const payload: DriverSheetPayload = {};
    if (moneyNeeded) {
      if (notReceived) payload.notReceivedReasonKey = reasonKey ?? "other";
      else {
        // المُدخل بالدينار — السلك بوحدات صغرى نصية (تحويل نصي لا عائم).
        const minor = majorInputToMinor(amount);
        if (minor === null) return;
        payload.receivedMinor = minor;
      }
    }
    const sent = await sendSheet(context.bookingId, "deliver", payload);
    setResult(sent);
    if (sent.kind === "sent") context.onDone();
  };

  return (
    <section className="micro-dl-sheet" data-testid="d10-deliver-sheet" aria-label={title}>
      <h2>{title}</h2>
      {moneyNeeded ? (
        <>
          <p className="micro-dl-body" data-testid="d10-money-q">
            {t("d10.money_q")} ({deliveryMoneyText(context.codAmountMinor ?? "0", "compact")})
          </p>
          <label className="micro-dl-field">
            <input
              type="radio"
              name="d10-money"
              data-testid="d10-money-yes"
              checked={!notReceived}
              onChange={() => setNotReceived(false)}
            />
            <span>{t("d10.money_yes")}</span>
          </label>
          <label className="micro-dl-field">
            <input
              type="radio"
              name="d10-money"
              data-testid="d10-money-no"
              checked={notReceived}
              onChange={() => setNotReceived(true)}
            />
            <span>{t("d10.money_no")}</span>
          </label>
          {!notReceived ? (
            <label className="micro-dl-field">
              <span>{t("o11.arrived_amount_q")}</span>
              <input
                data-testid="d10-money-amount"
                inputMode="decimal"
                value={amount}
                onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
              />
              {netLine !== null ? <p className="micro-dl-body">{netLine}</p> : null}
            </label>
          ) : (
            <ReasonList
              keys={COD_NOT_RECEIVED_REASON_KEYS}
              family="cnr"
              name="d10-cnr"
              selected={reasonKey}
              onSelect={setReasonKey}
            />
          )}
        </>
      ) : null}
      {result !== null && result.kind === "rejected" ? (
        <p className="micro-dl-body" data-testid="d10-deliver-rejected">
          {tf("g07.rejected", { الخطوة: t("g07.step_deliver"), السبب: result.reason })}
        </p>
      ) : null}
      <Button
        data-testid="d10-deliver-record"
        disabled={
          result?.kind === "queued" ||
          (moneyNeeded && !notReceived && amount.length === 0) ||
          (notReceived && reasonKey === null)
        }
        onClick={() => void send()}
      >
        {t("d10.record")}
      </Button>
    </section>
  );
}

/** D-10.3: «تعذّر التسليم» بسبب من 11.4 (ولليوم الكامل قائمته). */
export function FailureSheet({ context }: { context: DriverSheetContext }) {
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [result, setResult] = useState<SheetSend | null>(null);
  const keys = context.fullDay ? FULL_DAY_FAILURE_REASON_KEYS : FAILURE_REASON_KEYS;
  const send = async () => {
    const sent = await sendSheet(context.bookingId, "fail", { reasonKey: reasonKey ?? "other" });
    setResult(sent);
    if (sent.kind === "sent") context.onDone();
  };
  return (
    <section className="micro-dl-sheet" data-testid="d10-fail-sheet" aria-label={t("d10.fail_title")}>
      <h2>{context.fullDay ? t("d10.fail_title_fd") : t("d10.fail_title")}</h2>
      <ReasonList
        keys={keys}
        family={context.fullDay ? "fdf" : "df"}
        name="d10-fail"
        selected={reasonKey}
        onSelect={setReasonKey}
      />
      <p className="micro-dl-body">{tf("d10.fail_hint", { المشروع: context.projectName })}</p>
      {result !== null && result.kind === "rejected" ? (
        <p className="micro-dl-body" data-testid="d10-fail-rejected">
          {tf("g07.rejected", { الخطوة: t("g07.step_fail"), السبب: result.reason })}
        </p>
      ) : null}
      <Button
        data-testid="d10-fail-record"
        disabled={reasonKey === null || result?.kind === "queued"}
        onClick={() => void send()}
      >
        {t("d10.fail_record")}
      </Button>
    </section>
  );
}

/** D-10.4: «أرجعت الغرض» (أجرة الإرجاع اقتراحها 4أ بقرار 19). */
export function ReturnSheet({ context }: { context: DriverSheetContext }) {
  const [result, setResult] = useState<SheetSend | null>(null);
  const send = async () => {
    const sent = await sendSheet(context.bookingId, "return", {});
    setResult(sent);
    if (sent.kind === "sent") context.onDone();
  };
  return (
    <section className="micro-dl-sheet" data-testid="d10-return-sheet" aria-label={t("d10.return_title")}>
      <h2>{context.fullDay ? t("d10.return_title_fd") : t("d10.return_title")}</h2>
      {result !== null && result.kind === "rejected" ? (
        <p className="micro-dl-body" data-testid="d10-return-rejected">
          {tf("g07.rejected", { الخطوة: t("g07.step_return"), السبب: result.reason })}
        </p>
      ) : null}
      <Button
        data-testid="d10-return-record"
        disabled={result?.kind === "queued"}
        onClick={() => void send()}
      >
        {t("d10.return_record")}
      </Button>
    </section>
  );
}

/** D-10.6: «غير صحيح» — الاعتراض على «لم يحضر» داخل مهلة 48 ساعة. */
export function ObjectNoShowSheet({ context }: { context: DriverSheetContext }) {
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    try {
      await driverObjectNoShow(context.bookingId);
      context.onDone();
    } catch {
      setError(t("v2.error.title"));
    }
  };
  return (
    <section className="micro-dl-sheet" data-testid="d10-object-sheet" aria-label={t("d10.object_title")}>
      <h2>{t("d10.object_title")}</h2>
      <p className="micro-dl-body">{t("d10.object_body")}</p>
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button data-testid="d10-object-yes" onClick={() => void send()}>
        {t("d10.object_yes")}
      </Button>
    </section>
  );
}

/** D-10.5: «سلّمت المبلغ» — نصف زوج التسوية (ر-ص9). */
export function HandOverMoneySheet({ context }: { context: DriverSheetContext }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const send = async () => {
    try {
      await import("@/application/delivery").then(door => door.driverHandOverMoney(context.bookingId));
      setDone(true);
      context.onDone();
    } catch {
      setError(t("v2.error.title"));
    }
  };
  return (
    <section className="micro-dl-sheet" data-testid="d10-hand-sheet" aria-label={t("d10.hand_title")}>
      <h2>
        {tf("d10.hand_title", {
          المبلغ:
            formatDeliveryMinor(context.money.netMinor ?? context.money.receivedMinor ?? "0", "detailed") ??
            "",
          المشروع: context.projectName,
        })}
      </h2>
      {done ? (
        <p className="micro-dl-body">{tf("d10.hand_state", { المشروع: context.projectName })}</p>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button data-testid="d10-hand-yes" disabled={done} onClick={() => void send()}>
        {tf("d10.hand_yes", {
          المجموع:
            formatDeliveryMinor(context.money.netMinor ?? context.money.receivedMinor ?? "0", "compact") ??
            "",
        })}
      </Button>
    </section>
  );
}

/** G-09 للسائق: «ألغِ الحجز» بعد التأكيد بسبب من 11.3. */
export function DriverCancelSheet({ context }: { context: DriverSheetContext }) {
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    try {
      await driverCancelAfterConfirm(context.bookingId, reasonKey ?? "other");
      context.onDone();
    } catch {
      setError(t("v2.error.title"));
    }
  };
  return (
    <section className="micro-dl-sheet" data-testid="d09-cancel-sheet" aria-label={t("db.cancel")}>
      <h2>{t("db.cancel")}</h2>
      <ReasonList
        keys={DRIVER_CANCEL_REASON_KEYS}
        family="dc"
        name="d09-cancel"
        selected={reasonKey}
        onSelect={setReasonKey}
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button
        action="destructive"
        data-testid="d09-cancel-yes"
        disabled={reasonKey === null}
        onClick={() => void send()}
      >
        {t("db.cancel")}
      </Button>
    </section>
  );
}

export { ReportSheet };
