/**
 * ديليفري v2 — RatingStars (خطة التسليم 2ب، المواصفة §2.1.4): إدخال
 * التقييم في O-12 وعرض تقييم واحد في السجلات. ليس للمعدّل (المعدّل نجمة
 * واحدة ورقم — سطر السمعة في DriverCard).
 *
 *  - input: خمسة أزرار لمس 48 متلاصقة، النجمة 1 في البداية (اليمين في
 *    RTL)، والكلمة تحت (محجوزة قبل الاختيار — لا تقفز الورقة)،
 *    وradiogroup/ radio لقارئ الشاشة.
 *  - display: خمس نجوم للعرض فقط + «{القيمة} من 5».
 *  - في O-09 كل نجمة زر يفتح O-12 بالمختار — عبر onPressStar.
 *
 * الشكل (★/☆) مؤقت بموجب §0.1 (المنطق الآن والشكل لاحقاً مع مكتبة
 * التصميم) — الحالة والترتيب والقراءة الصادقة كاملة الآن.
 */
import { t, tf } from "@/application/delivery/strings";
import type { ReactElement } from "react";

const STARS = [1, 2, 3, 4, 5] as const;

export interface RatingStarsProps {
  /** input: إدخال التقييم؛ display: عرض تقييم واحد. */
  mode: "input" | "display";
  /** القيمة 1..5 (null = بلا قيمة: كل النجوم فارغة ومكان الكلمة محجوز). */
  value: number | null;
  /** input فقط: الاختيار. */
  onChange?: (value: number) => void;
  /** O-09 فقط: الضغط على نجمة يفتح ورقة التقييم بالمختار. */
  onPressStar?: (value: number) => void;
}

function ratingWord(value: number): string {
  switch (value) {
    case 1:
      return t("comp.rating_word.1");
    case 2:
      return t("comp.rating_word.2");
    case 3:
      return t("comp.rating_word.3");
    case 4:
      return t("comp.rating_word.4");
    case 5:
      return t("comp.rating_word.5");
    default:
      throw new Error(`ratingWord out of range: ${value}`);
  }
}

/** عرض المجموعة كنص للقراءة: «4 من 5». */
export function ratingDisplayText(value: number | null): string {
  if (value === null || value < 1 || value > 5) return t("comp.money_empty");
  return tf("comp.rating_of_5", { القيمة: value });
}

/** نجوم العرض خماسية (حرفية — الشكل لاحقاً) مع الفارغة المقابلة. */
export function ratingStarsGlyphs(value: number | null): ReactElement[] {
  return STARS.map(star => (
    <span
      key={star}
      aria-hidden="true"
      className={star <= (value ?? 0) ? "micro-dl-star micro-dl-star--filled" : "micro-dl-star"}
    >
      {star <= (value ?? 0) ? "★" : "☆"}
    </span>
  ));
}

export function RatingStars({ mode, value, onChange, onPressStar }: RatingStarsProps) {
  if (mode === "display") {
    const valid = value !== null && value >= 1 && value <= 5 ? value : null;
    return (
      <span
        className="micro-dl-rating-display"
        data-testid="rating-display"
        aria-label={ratingDisplayText(value)}
      >
        {ratingStarsGlyphs(valid)}
        <span className="micro-dl-rating-value">{ratingDisplayText(valid)}</span>
      </span>
    );
  }

  const valid = value !== null && value >= 1 && value <= 5 ? value : null;
  return (
    <div
      className="micro-dl-rating-input"
      role="radiogroup"
      aria-label={t("comp.rating_group")}
      data-testid="rating-input"
    >
      <div className="micro-dl-rating-row">
        {STARS.map(star => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={valid === star}
            aria-label={tf("comp.rating_of_5", { القيمة: star }) + "، " + ratingWord(star)}
            className={
              star <= (valid ?? 0)
                ? "micro-dl-rating-star micro-dl-rating-star--filled"
                : "micro-dl-rating-star"
            }
            data-testid={`rating-star-${star}`}
            onClick={() => {
              if (onPressStar) {
                onPressStar(star);
                return;
              }
              onChange?.(star);
            }}
          >
            <span aria-hidden="true">{star <= (valid ?? 0) ? "★" : "☆"}</span>
          </button>
        ))}
      </div>
      <p className="micro-dl-rating-word" aria-live="polite">
        {valid === null ? "" : ratingWord(valid)}
      </p>
    </div>
  );
}
