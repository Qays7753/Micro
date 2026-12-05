/**
 * ديليفري v2 — BookingRow (خطة التسليم 2ب، المواصفة §2.2.12): صف الحجز
 * في القوائم عند الطرفين (O-09، D-05، D-08، D-11، D-03). تركيب في
 * التطبيق: الاسم + الشارة، ثم المسار compact، ثم caption بأجزاء « · »:
 * الموعد الأهم للحالة، الأجرة Money compact، «+ عند التسليم»، ورقم الحجز
 * مجرداً بلا بادئة (§0.4.1 — البادئة في بحث الإدارة فقط).
 *
 * الصف يفتح الحجز — لا تواصل في الصفوف (قاعدة 2.2.11-4): زرّا التواصل
 * يزحمان القائمة والضغط عليهما سهل خطأً أثناء التمرير.
 */
import { deliveryMoneyText, Money } from "@/components/delivery/Money";
import { RouteLine, type RouteLinePoint } from "@/components/delivery/RouteLine";
import { t, tf } from "@/application/delivery/strings";

export interface BookingRowProps {
  /** اسم الطرف الآخر: السائق عند صاحب المشروع والمشروع عند السائق. */
  partyName: string;
  /** حالة الحجز (نص الشارة من الجدول 3.4). */
  status: string;
  /** المسار (compact). */
  from?: RouteLinePoint | null;
  to?: RouteLinePoint | null;
  /** الموعد الأهم للحالة: «الجلب 11:30 ص» قبل الجلب و«التسليم حتى 3:00 م» بعده. */
  when?: string | null;
  /** الأجرة بوحدات دنيا (Money compact — بلا تقريب). */
  fareMinor?: string | number | null;
  /** مبلغ عند التسليم إن وُجد (يفصل «+ عند التسليم 25 د»). */
  codMinor?: string | number | null;
  /** رقم الحجز مجرداً بلا بادئة: «20931». */
  bookingNo?: number | null;
  /** نقطة «مطلوب منك» — تجذب العين للقرار المطلوب. */
  attention?: string | null;
  /** فتح الحجز. */
  onPress: () => void;
}

export function BookingRow({
  partyName,
  status,
  from,
  to,
  when,
  fareMinor,
  codMinor,
  bookingNo,
  attention,
  onPress,
}: BookingRowProps) {
  return (
    <button
      type="button"
      className="micro-dl-booking-row"
      data-testid="booking-row"
      data-attention={attention ? "true" : "false"}
      onClick={onPress}
      aria-label={`${partyName}، ${status}`}
    >
      <span className="micro-dl-booking-head">
        <span className="micro-dl-booking-party">{partyName}</span>
        <span className="micro-dl-booking-status" data-testid="booking-row-status">
          {status}
        </span>
      </span>
      <RouteLine variant="compact" from={from} to={to} />
      <span className="micro-dl-booking-caption" data-testid="booking-row-caption">
        {[
          when ? <span key="when">{when}</span> : null,
          fareMinor !== null && fareMinor !== undefined ? (
            <Money key="fare" minor={fareMinor} mode="compact" />
          ) : null,
          codMinor !== null && codMinor !== undefined ? (
            <span key="cod" data-testid="booking-row-cod">
              {"+ " + t("comp.cod_prefix") + " " + deliveryMoneyText(codMinor, "compact")}
            </span>
          ) : null,
          bookingNo !== null && bookingNo !== undefined ? (
            <span key="no" data-testid="booking-row-no">
              {tf("comp.booking_no_caption", { الرقم: bookingNo })}
            </span>
          ) : null,
        ]
          .filter(part => part !== null)
          .map((part, index, parts) => (
            <span key={index} className="micro-dl-booking-caption-part">
              {part}
              {index < parts.length - 1 ? <span aria-hidden="true"> · </span> : null}
            </span>
          ))}
      </span>
      {attention ? (
        <span className="micro-dl-booking-attention" data-testid="booking-row-attention">
          {attention}
        </span>
      ) : null}
    </button>
  );
}
