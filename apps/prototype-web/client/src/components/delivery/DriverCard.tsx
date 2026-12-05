/**
 * ديليفري v2 — DriverCard (خطة التسليم 2ب، المواصفة §2.1.1): صورة السائق
 * واسمه وسيارته وتقييمه — لدليل السائقين (O-01/V-01) ومعاينة الصورة عند
 * التقديم (D-02.1). لا يُستخدم في القوائم (ObjectRow).
 *
 *  - سطر السمعة: المعدّل نجمة واحدة ورقم (2.2.9) — ليس RatingStars.
 *  - السائق الجديد: شارة «سائق جديد» بدل سطر السمعة.
 *  - isSelf: «أنت» مكان زر المفضلين؛ favorite: زر المفضلين بمنطق aria-pressed.
 *  - preview (D-02.1): بلا ضغط ولا مفضلين.
 *  - كل نص عربي من الكتالوج حصراً (قاعدة 2أ نفسها).
 *
 * الصورة الآن منطق فقط (مساحة محجوزة بصرياً لاحقاً بموجب §0.1) — البديل
 * النصي الصادق يظهر عند غيابها.
 */
import { t, tf } from "@/application/delivery/strings";

export interface DriverCardProps {
  /** اسم السائق. */
  name: string;
  /** صورة السائق (رابط) — غيابها يعرض البديل النصي. */
  photo?: string | null;
  /** السمعة: المعدّل وعدد التقييمات، أو سائق جديد (isNew). */
  rating?: { value: number; count: number } | { isNew: true } | null;
  /** سطر المركبة والمنطقة: «بكب · ماركا، عمّان». */
  meta: string;
  /** إشارة الخط الثابت (اختيارية): يوم ووقت التكرار. */
  routeHint?: { day: string; time: string } | null;
  /** زر المفضلين — يظهر للمسجّل الذي له مشروع فقط (يُشبك 3ب). */
  favorite?: { isFavorite: boolean; onToggle: () => void } | null;
  /** هذه بطاقة السائق نفسه. */
  isSelf?: boolean;
  /** وضع المعاينة في D-02.1: بلا ضغط ولا مفضلين. */
  preview?: boolean;
  /** الضغط على البطاقة (فتح الملف O-04). */
  onPress?: () => void;
}

/** سطر السمعة النصي: «4.8» — المعدّل رقم واحد (2.2.9)، أو null للجديد. */
export function driverReputationText(rating: DriverCardProps["rating"]): string | null {
  if (rating === null || rating === undefined || "isNew" in rating) return null;
  return String(rating.value);
}

function DriverCardBody({ name, photo, rating, meta, routeHint }: DriverCardProps) {
  const isNew = rating !== null && rating !== undefined && "isNew" in rating;
  return (
    <>
      <span className="micro-dl-driver-photo" data-testid="driver-photo">
        {photo ? <img src={photo} alt="" /> : <span aria-hidden="true">◇</span>}
      </span>
      <span className="micro-dl-driver-body">
        <span className="micro-dl-driver-name">{name}</span>
        {isNew ? (
          <span className="micro-dl-driver-new" data-testid="driver-new">
            {t("comp.driver_new")}
          </span>
        ) : (
          <span className="micro-dl-driver-reputation" data-testid="driver-reputation">
            {"isNew" in (rating ?? {}) ? null : rating ? (
              <span>
                ★ {rating.value} ({rating.count})
              </span>
            ) : null}
          </span>
        )}
        <span className="micro-dl-driver-meta">{meta}</span>
        {routeHint ? (
          <span className="micro-dl-driver-route-hint">
            <span className="micro-dl-driver-fixed">{t("comp.fixed_route")}</span>
            <span className="micro-dl-driver-route-time">
              {tf("comp.route_hint_time", { اليوم: routeHint.day, الوقت: routeHint.time })}
            </span>
          </span>
        ) : null}
      </span>
    </>
  );
}

export function DriverCard(props: DriverCardProps) {
  const { name, rating, meta, favorite, isSelf = false, preview = false, onPress } = props;
  const isNew = rating !== null && rating !== undefined && "isNew" in rating;

  if (preview) {
    return (
      <div className="micro-dl-driver-card" data-testid="driver-card" data-preview="true">
        <DriverCardBody {...props} />
      </div>
    );
  }

  const ariaLabel = isNew
    ? tf("comp.new_driver_a11y", { الاسم: name }) + (meta ? `، ${meta}` : "")
    : rating
      ? tf("comp.card_a11y_rating", { الاسم: name, القيمة: rating.value, العدد: rating.count }) +
        (meta ? `، ${meta}` : "")
      : name + (meta ? `، ${meta}` : "");

  return (
    <div className="micro-dl-driver-card" data-testid="driver-card">
      {favorite && !isSelf ? (
        <button
          type="button"
          className="micro-dl-driver-favorite"
          data-testid="driver-favorite"
          aria-pressed={favorite.isFavorite}
          aria-label={tf("comp.favorite_add", { الاسم: name })}
          onClick={event => {
            event.stopPropagation();
            favorite.onToggle();
          }}
        >
          <span aria-hidden="true">{favorite.isFavorite ? "♥" : "♡"}</span>
        </button>
      ) : null}
      {isSelf ? (
        <span className="micro-dl-driver-self" data-testid="driver-self">
          {t("comp.you")}
        </span>
      ) : null}
      <button
        type="button"
        className="micro-dl-driver-press"
        data-testid="driver-press"
        onClick={onPress}
        aria-label={ariaLabel}
        disabled={onPress === undefined}
      >
        <DriverCardBody {...props} />
      </button>
    </div>
  );
}
