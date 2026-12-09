/**
 * ورقة O-12 «التقييم» (خطة التسليم 3د — المواصفة §8/O-12): نجوم الإدخال
 * (كل نجمة زر لمس، والضغط يختارها)، ومع نجمة أو نجمتين قائمة أسباب 11.9
 * الإلزامية، وزر «أرسل التقييم» معطّل حتى اكتمال النجوم (والسبب مع
 * الواطئة)، وتذييل «التقييم مرة واحدة، ولا يتغير.» — التحقق النهائي في
 * الخادم. مشتركة بين O-09 (صف «قيّم» بنجمة مسبقة الاختيار) وO-10 (زر
 * بطاقة c13/c15).
 */
import { useState } from "react";
import { Button, Notice } from "@/components/primitives";
import { t, tf, type DeliveryStringKey } from "@/application/delivery/strings";
import { submitRating } from "@/application/delivery";
import { businessDateFromTimestamp, formatLocalDate } from "@/presentation/formatters";

export const LOW_RATING_REASON_KEYS = [
  "late",
  "no_answer",
  "rude",
  "goods_damaged_or_missing",
  "amount_not_paid",
  "wrong_person_or_vehicle",
  "other",
] as const;

function reasonLabel(key: string): string {
  const mapped: Record<string, DeliveryStringKey> = {
    late: "rr.late",
    no_answer: "rr.no_answer",
    rude: "rr.rude",
    goods_damaged_or_missing: "rr.goods_damaged_or_missing",
    amount_not_paid: "rr.amount_not_paid",
    wrong_person_or_vehicle: "rr.wrong_person_or_vehicle",
  };
  const key2 = mapped[key];
  return key2 === undefined ? t("rr.oc_other") : t(key2);
}

export interface RatingSheetContext {
  bookingId: string;
  bookingNo: number;
  driverName: string | null;
  createdAt: number;
  /** نجمة مسبقة الاختيار من صف «قيّم» (O-09) — أو 0. */
  initialStars?: number;
  onDone: (rated: boolean) => void;
  onClose: () => void;
}

export function RatingSheet({ context }: { context: RatingSheetContext }) {
  const [stars, setStars] = useState(context.initialStars ?? 0);
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rated, setRated] = useState(false);
  const low = stars === 1 || stars === 2;

  const send = async () => {
    setError(null);
    try {
      await submitRating(context.bookingId, stars, low ? reasonKey : null);
      setRated(true);
      context.onDone(true);
    } catch {
      setError(t("v2.error.title"));
    }
  };

  return (
    <section className="micro-dl-sheet" data-testid="o12-sheet" aria-label={t("o12.title")}>
      <h2>{tf("o12.title", { السائق: context.driverName ?? "—" })}</h2>
      <p className="micro-dl-body" data-testid="o12-caption">
        {tf("o12.caption", {
          رقم_الحجز: String(context.bookingNo),
          /* 4ج (الجزء 15 «النصوص»/§0.5): التاريخ عبر النواة الكنونية لا toLocale المحلية. */
          التاريخ:
            formatLocalDate(businessDateFromTimestamp(new Date(context.createdAt).toISOString())) ?? "",
        })}
      </p>
      <div role="radiogroup" aria-label={t("o12.reason_q")} data-testid="o12-stars">
        {[1, 2, 3, 4, 5].map(star => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={stars === star}
            aria-label={tf("o12.stars_aria", { N: String(star) })}
            data-testid={`o12-star-${star}`}
            onClick={() => setStars(star)}
          >
            {star <= stars ? "★" : "☆"}
          </button>
        ))}
      </div>
      {low ? (
        <fieldset data-testid="o12-reasons">
          <legend className="micro-dl-body">{t("o12.reason_q")}</legend>
          {LOW_RATING_REASON_KEYS.map(key => (
            <label key={key} className="micro-dl-field" data-testid={`o12-reason-${key}`}>
              <input
                type="radio"
                name="o12-reason"
                checked={reasonKey === key}
                onChange={() => setReasonKey(key)}
              />
              <span>{reasonLabel(key)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <p className="micro-dl-body">{t("o12.once")}</p>
      {rated ? (
        <p className="micro-dl-body" data-testid="o12-rated">
          {t("o12.once")}
        </p>
      ) : null}
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Button
        data-testid="o12-send"
        disabled={stars === 0 || (low && reasonKey === null) || rated}
        onClick={() => void send()}
      >
        {t("o12.send")}
      </Button>
      <Button action="secondary" onClick={context.onClose}>
        {t("o12.later")}
      </Button>
    </section>
  );
}
