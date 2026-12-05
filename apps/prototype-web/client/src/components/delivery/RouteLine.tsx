/**
 * ديليفري v2 — RouteLine (خطة التسليم 2ب، المواصفة §2.1.2): لغة بصرية
 * واحدة لكل «من / إلى» في التوصيل.
 *
 *  - compact (صف الحجز BookingRow): سطر واحد «ماركا ← الرصيفة» —
 *    والمحافظة بعد المنطقة فقط إن اختلفت المحافظتان؛ السهم ← (U+2190)
 *    نصاً لا أيقونة.
 *  - provinces: «عمّان ← الزرقاء، المفرق» سطر واحد.
 *  - full (صفحة الحجز): كتلتا الجلب والتسليم مع «اسأل عن:»/«المستلم:»
 *    وزر اتصال عند النقطة (ContactBar بقنوات الاتصال المناسبة)،
 *    ورابط الخرائط عند السائق (الاستعلام مرمّز وفيه «الأردن»).
 *  - fullDay: نقطة واحدة «يبدأ من …» مع «يوم كامل».
 *
 * التشريح البصري (النقاط والخط) معلّق بموجب §0.1 (المنطق الآن والشكل
 * لاحقاً) — المحتوى والقراءة الصادقة كاملة الآن.
 */
import { t, tf } from "@/application/delivery/strings";
import { ContactBar } from "@/components/delivery/ContactBar";

export interface RouteLinePoint {
  /** المحافظة (مطلوب). */
  governorate: string;
  /** المنطقة (مطلوب). */
  area: string;
  /** وصف العنوان (حتى ثلاثة أسطر). */
  address?: string | null;
  /** «اسأل عن:» أو «المستلم:» مع الاسم — يعرض سطر الاتصال بالنقطة. */
  contact?: { kind: "ask_for" | "recipient"; name: string; phone: string } | null;
  /** رابط الخرائط (عند السائق فقط) — الاستعلام المرمّز مع «الأردن». */
  mapQuery?: string | null;
}

export type RouteLineVariant = "compact" | "provinces" | "full" | "fullDay";

export interface RouteLineProps {
  variant: RouteLineVariant;
  from?: RouteLinePoint | null;
  to?: RouteLinePoint | null;
}

/** سطر compact: «ماركا ← الرصيفة» — والمحافظة إن اختلفت. */
export function compactRouteText(from?: RouteLinePoint | null, to?: RouteLinePoint | null): string {
  const left = from ? `${from.area}, ${from.governorate}` : t("comp.money_empty");
  const right = to
    ? from && to.governorate === from.governorate
      ? to.area
      : `${to.area}, ${to.governorate}`
    : t("comp.money_empty");
  return `${left} ← ${right}`;
}

/** سطر provinces: «عمّان ← الزرقاء، المفرق». */
export function provincesRouteText(from?: RouteLinePoint | null, to?: RouteLinePoint | null): string {
  const left = from?.governorate ?? t("comp.money_empty");
  const right = to
    ? from && to.governorate === from.governorate
      ? ""
      : to.governorate
    : t("comp.money_empty");
  return right === "" ? left : `${left} ← ${right}`;
}

/** استعلام خرائط مرمّز مع «الأردن» حرفياً (المواصفة 2.1.2 ق3). */
export function mapsUrlForPoint(point: RouteLinePoint): string {
  const query = point.address
    ? `${point.address}، ${point.area}، ${point.governorate}، الأردن`
    : `${point.area}، ${point.governorate}، الأردن`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function PointBlock({ point }: { point: RouteLinePoint }) {
  const label =
    point.contact?.kind === "ask_for"
      ? t("comp.ask_for") + point.contact.name
      : point.contact?.kind === "recipient"
        ? t("comp.recipient") + point.contact.name
        : null;
  return (
    <div className="micro-dl-route-point">
      <p className="micro-dl-route-place">
        {point.area}, {point.governorate}
      </p>
      {point.address ? <p className="micro-dl-route-address">{point.address}</p> : null}
      {label ? <p className="micro-dl-route-contact-label">{label}</p> : null}
      {point.contact ? <ContactBar phone={point.contact.phone} channels="call" showNumber={false} /> : null}
      {point.mapQuery ? (
        <a
          className="micro-dl-route-maps"
          href={mapsUrlForPoint(point)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("comp.opens_maps")}
        </a>
      ) : null}
    </div>
  );
}

export function RouteLine({ variant, from, to }: RouteLineProps) {
  if (variant === "compact") {
    return (
      <p className="micro-dl-route-compact" data-testid="route-compact">
        {compactRouteText(from, to)}
      </p>
    );
  }
  if (variant === "provinces") {
    return (
      <p className="micro-dl-route-provinces" data-testid="route-provinces">
        {provincesRouteText(from, to)}
      </p>
    );
  }
  if (variant === "fullDay") {
    return (
      <div className="micro-dl-route-fullday" data-testid="route-full-day">
        <p className="micro-dl-route-place">
          {from ? `${from.area}, ${from.governorate}` : t("comp.money_empty")}
        </p>
        <p className="micro-dl-route-fullday-label">{t("comp.full_day")}</p>
      </div>
    );
  }
  // full — كتلتا الجلب والتسليم
  return (
    <div className="micro-dl-route-full" data-testid="route-full">
      {from ? <PointBlock point={from} /> : null}
      {to ? <PointBlock point={to} /> : null}
    </div>
  );
}
