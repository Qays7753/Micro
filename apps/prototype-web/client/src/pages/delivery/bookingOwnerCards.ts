/**
 * O-10 «بطاقة الخطوة التالية» — حساب البطاقة لصاحب المشروع (جدول 3.4.1
 * ص5–ص18 — الجزء 3ج): دالة صرفة تُرجع وصف البطاقة (الجملة والشرح
 * والأزرار) بحسب الحالة المشتقة والأوقات؛ العرض في BookingDetailPage
 * والنصوص كلها من الكتالوج dl.* (لا نص عربي هنا).
 */
import type { DeliveryStringKey } from "@/application/delivery/strings";
import { reasonKeyToLabel } from "@/components/delivery/ExecutionSheetsShared";
import { deliveryMoneyText } from "@/components/delivery/Money";
import {
  businessDateFromTimestamp,
  formatLocalDate,
  formatLocalDateTime,
  formatTimestampTime,
} from "@/presentation/formatters";

export type OwnerCardButton =
  | "arrived"
  | "noshow"
  | "not_arrived"
  | "all_good"
  | "problem"
  | "received_money"
  | "contact"
  | "book_again"
  | "send_other"
  | "modify";

export interface OwnerCard {
  /** مفتاح حالة البطاقة (صN) للاختبارات والتشخيص. */
  caseId: string;
  sentenceKey: DeliveryStringKey;
  explainKey: DeliveryStringKey | null;
  vars: Record<string, string>;
  /** سطر مال إضافي (ص11: المبلغ المستلم) — مفتاحان ونص جاهز. */
  moneyLines: { text: string }[];
  buttons: OwnerCardButton[];
}

export interface OwnerCardBooking {
  status: string;
  effectiveStatus: string;
  noShowSettled: boolean;
  fullDay: boolean;
  bookingNo: number;
  pickupAt: number | null;
  pickupRecordedAt: number | null;
  deliveredAt: number | null;
  arrivalStart: number;
  arrivalEnd: number;
  driverName: string | null;
  apologyReason: string | null;
  agreedFareMinor: string | null;
  failureReason: string | null;
  notCompletedReason: string | null;
  statusReason: string | null;
  adminNote: string | null;
  noShowObjectedAt: number | null;
  noShowReportedAt: number | null;
  codAmountMinor: string | null;
  money: {
    receivedMinor: string | null;
    notReceivedReason: string | null;
    recordedBy: string | null;
    handedAt: number | null;
    confirmedAt: number | null;
    netMinor: string | null;
  };
  /** آخر حدث إداري ذي صلة (لتصنيف سبب «لدى الإدارة» ص12) وسبب الإلغاء. */
  lastAdminEventType: string | null;
  lastAdminReasonKey: string | null;
  lastCancelReasonKey: string | null;
}

const HOUR = 60 * 60 * 1000;

/* 4ج (الجزء 15 «النصوص»/§0.5): {الوقت} و{الموعد} و{اليوم} عبر النواة
 * الكنونية لا toLocale المحلية — 12 ساعة بص/م وأرقام ASCII، والتاريخ
 * dd/mm/yyyy بتاريخ الأعمال الكنوني بتوقيت عمّان. */
function timeVars(at: number): Record<string, string> {
  const iso = new Date(at).toISOString();
  return {
    الوقت: formatTimestampTime(iso) ?? "",
    الموعد: formatLocalDateTime(iso) ?? "",
  };
}

function reasonLabel(key: string | null): string {
  return key === null ? "" : reasonKeyToLabel(key, "df");
}

/** «لدى الإدارة» — تصنيف السبب من آخر حدث إداري. */
function adminReasonCard(booking: OwnerCardBooking): {
  sentenceKey: DeliveryStringKey;
  explainKey: DeliveryStringKey;
  vars: Record<string, string>;
} {
  const kind = booking.lastAdminEventType;
  if (kind === "owner_reported_problem") {
    return {
      sentenceKey: "c12.reason_problem",
      explainKey: "c12.explain",
      vars: { السبب: reasonLabel(booking.lastAdminReasonKey) },
    };
  }
  if (kind === "owner_reported_not_arrived") {
    return { sentenceKey: "c12.reason_not_arrived", explainKey: "c12.explain", vars: {} };
  }
  if (kind === "driver_objected_no_show") {
    return { sentenceKey: "c12.reason_not_arrived", explainKey: "c15.objection", vars: {} };
  }
  return { sentenceKey: "c12.reason_stuck", explainKey: "c12.explain", vars: {} };
}

/** جدول 3.4.1 — اختيار البطاقة بحسب الحالة المشتقة والأوقات والساعة. */
export function ownerCard(booking: OwnerCardBooking, now: number): OwnerCard | null {
  const status = booking.effectiveStatus;
  const driver = booking.driverName ?? "";
  const pickup = booking.pickupAt ?? booking.arrivalStart;
  const arrival = timeVars(booking.arrivalStart);
  const arrivalEnd = timeVars(booking.arrivalEnd);
  const closeAt = booking.arrivalEnd + 24 * HOUR;
  if (status === "awaiting_driver" || status === "awaiting_price_approval") return null;
  if (status === "confirmed") {
    if (now < pickup + HOUR) return null; // ص1–ص4 ببطاقات 3ب القائمة
    if (now >= pickup + HOUR && now < booking.arrivalStart) {
      // ص5
      return {
        caseId: "c5",
        sentenceKey: "c5.sentence",
        explainKey: "c5.explain",
        vars: {},
        moneyLines: [],
        buttons: ["contact", "noshow"] as OwnerCardButton[],
      };
    }
    if (now >= booking.arrivalStart) {
      // ص6
      return {
        caseId: "c6",
        sentenceKey: "c6.sentence",
        explainKey: "c6.explain",
        vars: { الموعد: formatLocalDateTime(new Date(closeAt).toISOString()) ?? "" },
        moneyLines: [],
        buttons: ["arrived", ...(now >= pickup + HOUR ? (["noshow"] as OwnerCardButton[]) : [])],
      };
    }
  }
  if (status === "with_driver") {
    if (now < booking.arrivalStart) {
      // ص7
      return {
        caseId: "c7",
        sentenceKey: "c7.sentence",
        explainKey: "c7.explain",
        vars: {
          السائق: driver,
          ...(booking.pickupRecordedAt === null ? {} : timeVars(booking.pickupRecordedAt)),
          اليوم:
            formatLocalDate(businessDateFromTimestamp(new Date(booking.arrivalStart).toISOString())) ?? "",
          الفترة: `${arrival.الوقت} – ${arrivalEnd.الوقت}`,
        },
        moneyLines: [],
        buttons: [] as OwnerCardButton[],
      };
    }
    if (now <= booking.arrivalEnd) {
      // ص8
      return {
        caseId: "c8",
        sentenceKey: "c8.sentence",
        explainKey: "c8.explain",
        vars: { الوقت: arrivalEnd.الوقت },
        moneyLines: [],
        buttons: ["arrived"] as OwnerCardButton[],
      };
    }
    // ص9
    return {
      caseId: "c9",
      sentenceKey: "c9.sentence",
      explainKey: "c9.explain",
      vars: { الموعد: formatLocalDateTime(new Date(closeAt).toISOString()) ?? "" },
      moneyLines: [],
      buttons: ["contact", "arrived", "not_arrived"] as OwnerCardButton[],
    };
  }
  if (status === "delivery_failed") {
    return {
      caseId: "c10",
      sentenceKey: "c10.sentence",
      explainKey: "c10.explain",
      vars: { السائق: driver, السبب: reasonLabel(booking.failureReason) },
      moneyLines: [],
      buttons: ["contact"] as OwnerCardButton[],
    };
  }
  if (status === "delivered") {
    /* 4ج (الجزء 15 «النصوص»): سطر المال بالوحدة من الكتالوج (comp.money_unit)
     * عبر deliveryMoneyText — كانت الوحدة «د» حرفية قالب هنا. */
    const moneyLine =
      booking.codAmountMinor !== null && booking.money.receivedMinor !== null
        ? { text: `+ ${deliveryMoneyText(booking.money.receivedMinor, "compact")}` }
        : null;
    return {
      caseId: "c11",
      sentenceKey: "c11.sentence",
      explainKey: "c11.explain",
      vars: { السائق: driver, ...(booking.deliveredAt === null ? {} : timeVars(booking.deliveredAt)) },
      moneyLines: moneyLine === null ? [] : [moneyLine],
      buttons: ["all_good", "problem"] as OwnerCardButton[],
    };
  }
  if (status === "with_admin") {
    const reason = adminReasonCard(booking);
    return {
      caseId: "c12",
      sentenceKey: "c12.sentence",
      explainKey: reason.explainKey,
      vars: reason.vars,
      moneyLines: [],
      buttons: [] as OwnerCardButton[],
    };
  }
  if (status === "completed") {
    return {
      caseId: "c14",
      sentenceKey: "c14.sentence",
      explainKey: null,
      vars: {},
      moneyLines: [],
      buttons: ["book_again"] as OwnerCardButton[],
    };
  }
  if (status === "not_completed") {
    if (booking.notCompletedReason === "owner_no_show") {
      return {
        caseId: "c15",
        sentenceKey: "c15.sentence",
        explainKey: booking.noShowObjectedAt !== null ? "c15.objection" : "c15.reason_noshow",
        vars: {},
        moneyLines: [],
        buttons: ["book_again"] as OwnerCardButton[],
      };
    }
    if (booking.notCompletedReason === "returned") {
      return {
        caseId: "c15",
        sentenceKey: "c15.sentence",
        explainKey: "c15.reason_returned",
        vars: {},
        moneyLines: [],
        buttons: ["book_again"] as OwnerCardButton[],
      };
    }
    if (booking.notCompletedReason === "admin_decision") {
      return {
        caseId: "c15",
        sentenceKey: "c15.sentence",
        explainKey: "c15.reason_admin",
        vars: { الملاحظة: booking.adminNote ?? "" },
        moneyLines: [],
        buttons: ["book_again"] as OwnerCardButton[],
      };
    }
    return {
      caseId: "c15",
      sentenceKey: "c15.sentence",
      explainKey: "c15.reason_no_progress",
      vars: {},
      moneyLines: [],
      buttons: ["book_again"] as OwnerCardButton[],
    };
  }
  if (status === "cancelled") {
    const explainKey: DeliveryStringKey =
      booking.statusReason === "driver_cancelled"
        ? "c16.reason_driver"
        : booking.statusReason === "project_delivery_suspended"
          ? "c16.reason_suspend_project"
          : "c16.reason_owner";
    return {
      caseId: "c16",
      sentenceKey: "c16.sentence",
      explainKey,
      vars: { السبب: reasonLabel(booking.lastCancelReasonKey) },
      moneyLines: [],
      buttons: ["book_again"] as OwnerCardButton[],
    };
  }
  if (status === "driver_declined") {
    return {
      caseId: "c17",
      sentenceKey: "c17.sentence",
      explainKey: "c17.explain",
      vars: { السائق: driver, السبب: booking.apologyReason ?? "" },
      moneyLines: [],
      buttons: ["send_other", "book_again"] as OwnerCardButton[],
    };
  }
  return {
    caseId: "c18",
    sentenceKey: "c18.sentence",
    explainKey: "c18.explain",
    vars: { السائق: driver },
    moneyLines: [],
    buttons: ["send_other", "book_again"] as OwnerCardButton[],
  };
}
