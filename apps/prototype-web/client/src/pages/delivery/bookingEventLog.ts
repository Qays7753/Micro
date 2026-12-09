/**
 * 4ج (الجزء 15 «النصوص» — 2.2.4/13.5، 09/12/2026): أسطر السجل الدائم
 * لأحداث الحجز — الأزرار تكتب سطور ActivityLog بنصوص 13.5 الحرفية،
 * وأسطح O-10 وD-09 كانت تعرض رمز الحدث الخام (event.eventType) بدل
 * الجملة — هذا التحويل الصرف يعيد كل حدث إلى سطره من الكتالوج
 * (log.*) بمتغيراته (الطرف والسعر والوقت والسبب والمبلغ والملاحظة).
 *
 * الأسماء: {السائق} و{المشروع} و{الطرف} يأتون من السياق (اسم السائق
 * واسم المشروع للحجز)، والفعل من يعرض السجل يمرر الأسماء نفسها. المال
 * بالأرقام مجردة (الجمل تحمل «د» بنفسها) بformatDeliveryMinor، والوقت
 * بformatTimestampTime الكنونية، والأسباب بreasonKeyToLabel بعائلة
 * السبب الموافقة (11.x) أو النص الحر للاعتذار.
 */
import { t, tf } from "@/application/delivery/strings";
import { reasonKeyToLabel } from "@/components/delivery/ExecutionSheetsShared";
import { formatDeliveryMinor } from "@/components/delivery/Money";
import { formatTimestampTime } from "@/presentation/formatters";

export interface BookingEventLogEntry {
  id: number;
  actorKind: string;
  eventType: string;
  detailJson: string | null;
  createdAt: number;
}

export interface EventActorNames {
  driverName: string;
  projectName: string;
}

function parseDetail(raw: string | null): Record<string, unknown> {
  if (raw === null || raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function minorText(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? (formatDeliveryMinor(value, "detailed") ?? "")
    : "";
}

/** اسم الفاعل بحسب دوره — {الطرف} في جمل 13.5 (الإدارة من الكتالوج). */
function actorName(actorKind: string, names: EventActorNames): string {
  if (actorKind === "driver") return names.driverName;
  if (actorKind === "owner") return names.projectName;
  return t("log.admin_actor");
}

/** سطر السجل الحرفي لحدث حجز واحد (2.2.4: جملة قصيرة، ثم من فعله، ثم الوقت). */
export function bookingEventLine(event: BookingEventLogEntry, names: EventActorNames): string {
  const detail = parseDetail(event.detailJson);
  const side = actorName(event.actorKind, names);
  const reasonText = (value: unknown): string => (typeof value === "string" ? value : "");
  const reasonKeyLabel = (value: unknown, family: string): string =>
    typeof value === "string" ? reasonKeyToLabel(value, family) : "";

  switch (event.eventType) {
    /* ─── 13.5: أسطر الأفعال الحرفية ─── */
    case "request_sent":
      return tf("log.request_sent", {});
    case "request_modified":
      return tf("log.request_modified", { المشروع: names.projectName });
    case "driver_approved":
      return tf("log.driver_agreed", {
        السائق: names.driverName,
        السعر: minorText(detail.priceMinor),
        الوقت:
          typeof detail.pickupAt === "number"
            ? (formatTimestampTime(new Date(detail.pickupAt).toISOString()) ?? "")
            : "",
      });
    case "driver_apologized":
      /* الاعتذار يصل سببه حرفيًا (§12.2) — نص حر لا مفتاح قائمة. */
      return tf("log.driver_declined", { السائق: names.driverName, السبب: reasonText(detail.reason) });
    case "price_approved":
      return tf("log.price_approved", { المشروع: names.projectName, السعر: minorText(detail.priceMinor) });
    case "price_rejected":
      return tf("log.price_rejected", { المشروع: names.projectName });
    case "request_cancelled":
      return tf("log.request_cancelled", { المشروع: names.projectName });
    case "booking_cancelled": {
      const family = detail.by === "driver" ? "dc" : "oc";
      return tf("log.booking_cancelled", {
        الطرف: side,
        السبب: reasonKeyLabel(detail.reasonKey, family),
      });
    }
    case "driver_picked_up":
      return tf("log.pickup_recorded", { السائق: names.driverName });
    case "driver_delivered":
      return typeof detail.receivedMinor === "string" || typeof detail.receivedMinor === "number"
        ? tf("log.delivery_recorded_cod", {
            السائق: names.driverName,
            المبلغ: minorText(detail.receivedMinor),
          })
        : tf("log.delivery_recorded", { السائق: names.driverName });
    case "driver_failed_delivery":
      /* 3ج: يوم كامل — «تعذّر إكمال اليوم» بدل «تعذّر التسليم». */
      return detail.fullDay === true
        ? tf("log.driver_failed_fd", { السبب: reasonKeyLabel(detail.reasonKey, "df") })
        : tf("log.delivery_failed", { السبب: reasonKeyLabel(detail.reasonKey, "df") });
    case "driver_returned_goods":
      return tf("log.return_recorded", { السائق: names.driverName });
    case "driver_handed_money":
      return tf("log.money_handed_by_driver", {
        السائق: names.driverName,
        المبلغ: minorText(detail.amountMinor),
      });
    case "owner_confirmed_money":
      return tf("log.money_receipt_confirmed", {
        المشروع: names.projectName,
        المبلغ: minorText(detail.amountMinor),
      });
    case "owner_recorded_no_show":
      return tf("log.no_show_recorded", { المشروع: names.projectName });
    case "driver_objected_no_show":
    case "booking_rating_objected":
      return tf("log.objection_filed", { الطرف: names.driverName });
    case "owner_confirmed_completion":
      return tf("log.completion_confirmed", { المشروع: names.projectName });
    case "owner_confirmed_arrival":
      return typeof detail.receivedMinor === "string" || typeof detail.receivedMinor === "number"
        ? tf("log.goods_arrived_cod", { المشروع: names.projectName, المبلغ: minorText(detail.receivedMinor) })
        : tf("log.goods_arrived", { المشروع: names.projectName });
    case "booking_rated":
      return tf("log.rating_submitted", { المشروع: names.projectName });
    case "owner_reported_problem":
      /* 3ج: «هناك مشكلة» (11.6) و«الغرض لم يصل» (11.7) بخطيهما المسجلين. */
      return tf("log.owner_reported_problem", {
        المشروع: names.projectName,
        السبب: reasonKeyLabel(detail.reasonKey, "pr"),
      });
    case "owner_reported_not_arrived":
      return tf("log.owner_reported_not_arrived", {
        المشروع: names.projectName,
        السبب: reasonKeyLabel(detail.reasonKey, "na"),
      });
    /* ─── الانتقالات المحسومة: نصوص المواصفة الحرفية (ص16/ص18/ص12/§1100/قرار 18) ─── */
    case "request_expired":
      return tf("log.request_expired", {});
    case "auto_closed_completed":
      return tf("log.auto_closed_completed", {});
    case "stale_not_completed":
      return tf("log.stale_not_completed", {});
    case "moved_to_admin_stuck":
      return tf("log.moved_to_admin_stuck", {});
    case "no_show_settled":
      return tf("log.no_show_settled", {});
    case "cancelled_by_project_suspension":
      return tf("log.cancelled_by_suspension", {});
    case "booking_cancelled_driver_suspended":
      return tf("log.cancelled_driver_suspended", { السبب: reasonText(detail.reason) });
    case "proposal_dropped":
      return tf("log.proposal_dropped", {
        الطرف: detail.fromSide === "driver" ? names.driverName : names.projectName,
      });
    /* ─── 2.2.4: قرار الإدارة سطر مميز بملاحظته كاملة ─── */
    case "admin_closed_booking":
    case "admin_rating_objection_decided":
      return tf("log.admin_decision", { الملاحظة: reasonText(detail.note) });
    case "admin_no_show_decision":
      return detail.decision === "uphold"
        ? tf("log.admin_no_show_decision_uphold", {})
        : detail.decision === "cancel"
          ? tf("log.admin_no_show_decision_cancel", {})
          : tf("log.admin_decision", { الملاحظة: reasonText(detail.note) });
    default:
      /* الحدث المجهول لا يُختفى ولا يُزوَّر — يظهر رمزه الخام (توسعة
       * مستقبلية تُراجع عند إضافتها) مع أسلوب السطر نفسه. */
      return event.eventType;
  }
}
