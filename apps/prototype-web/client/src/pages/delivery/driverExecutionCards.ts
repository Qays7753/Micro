/**
 * D-09 «بطاقة الخطوة التالية» للسائق (جدول 3.4.2 س3–س14 — الجزء 3ج):
 * دالة صرفة تُرجع وصف البطاقة (الجملة والشرح والأزرار) بحسب الحالة
 * المشتقة والأوقات؛ النصوص كلها من الكتالوج dl.* (لا نص عربي هنا).
 */
import type { DeliveryStringKey } from "@/application/delivery/strings";
import { reasonKeyToLabel } from "@/components/delivery/ExecutionSheetsShared";
import { businessDateFromTimestamp, formatLocalDate, formatTimestampTime } from "@/presentation/formatters";

export type DriverCardButton =
  "pickup" | "deliver" | "fail" | "return" | "hand" | "object" | "cancel" | "report";

export interface DriverCard {
  caseId: string;
  sentenceKey: DeliveryStringKey;
  explainKey: DeliveryStringKey | null;
  vars: Record<string, string>;
  buttons: DriverCardButton[];
}

export interface DriverCardBooking {
  status: string;
  effectiveStatus: string;
  noShowSettled: boolean;
  fullDay: boolean;
  bookingNo: number;
  pickupAt: number | null;
  pickupRecordedAt: number | null;
  deliveredAt: number | null;
  failedAt: number | null;
  arrivalStart: number;
  arrivalEnd: number;
  projectName: string | null;
  apologyReason: string | null;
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
  lastCancelReasonKey: string | null;
}

const HOUR = 60 * 60 * 1000;

/* 4ج (الجزء 15 «النصوص»/§0.5): {الوقت} و{اليوم} عبر النواة الكنونية لا
 * toLocale المحلية — 12 ساعة بص/م وأرقام ASCII، والتاريخ dd/mm/yyyy بتاريخ
 * الأعمال الكنوني بتوقيت عمّان. */
function timeVars(at: number): Record<string, string> {
  return { الوقت: formatTimestampTime(new Date(at).toISOString()) ?? "" };
}

/** جدول 3.4.2 — اختيار البطاقة بحسب الحالة المشتقة والأوقات والساعة. */
export function driverCard(booking: DriverCardBooking, now: number): DriverCard | null {
  const status = booking.effectiveStatus;
  const project = booking.projectName ?? "";
  const pickup = booking.pickupAt ?? booking.arrivalStart;
  const toGovernorateArea = "";

  if (status === "awaiting_driver" || status === "awaiting_price_approval") return null; // D-06 بورقتيه

  if (status === "confirmed") {
    // س3/س4: الجلب قادم — استلم، أو (سلّمت الغرض أيضاً) إن حان وقت التسليم.
    return {
      caseId: now >= booking.arrivalStart ? "s4" : "s3",
      sentenceKey: "dr3.sentence",
      explainKey: "dr4.explain",
      vars: {
        اليوم: formatLocalDate(businessDateFromTimestamp(new Date(pickup).toISOString())) ?? "",
        ...timeVars(pickup),
        المنطقة: toGovernorateArea,
        الاسم: "",
      },
      buttons: [
        "pickup",
        ...(now >= booking.arrivalStart ? (["deliver"] as DriverCardButton[]) : []),
        "cancel",
      ],
    };
  }
  if (status === "with_driver") {
    // س5: الغرض معك — سلّم أو تعذّر (وقاعدة المال قبل التسليم).
    return {
      caseId: "s5",
      sentenceKey: "dr5.sentence",
      explainKey: "dr5.explain",
      vars: {
        اليوم: formatLocalDate(businessDateFromTimestamp(new Date(booking.arrivalStart).toISOString())) ?? "",
        /* 4ج (الجزء 15 «النصوص»/§0.5): فترة الوصول عبر النواة الكنونية لا getHours
         * العددية — نمط c7 نفسه في bookingOwnerCards: طرفا الفترة وقتا
         * نهار بص/م لا ساعات 24 بلا فترة. */
        الفترة: `${formatTimestampTime(new Date(booking.arrivalStart).toISOString()) ?? ""}–${formatTimestampTime(new Date(booking.arrivalEnd).toISOString()) ?? ""}`,
        المنطقة: toGovernorateArea,
      },
      buttons: [
        "deliver",
        "fail",
        ...(booking.codAmountMinor !== null && booking.money.handedAt === null
          ? (["hand"] as DriverCardButton[])
          : []),
        "report",
      ],
    };
  }
  if (status === "delivery_failed") {
    // س6: تعذّر — محاولة ثانية أو الإرجاع.
    return {
      caseId: "s6",
      sentenceKey: "dr6.sentence",
      explainKey: "dr6.explain",
      vars: { السبب: booking.failureReason === null ? "" : reasonKeyToLabel(booking.failureReason, "df") },
      buttons: ["deliver", "return", "report"],
    };
  }
  if (status === "delivered") {
    // س7: بانتظار تأكيد المشروع (+ سلّم المبلغ إن لم يكن قد سلّمه).
    return {
      caseId: "s7",
      sentenceKey: "dr7.sentence",
      explainKey: "dr7.explain",
      vars: booking.deliveredAt === null ? {} : timeVars(booking.deliveredAt),
      buttons: [
        ...(booking.money.receivedMinor !== null && booking.money.handedAt === null
          ? (["hand"] as DriverCardButton[])
          : []),
        "report",
      ],
    };
  }
  if (status === "with_admin") {
    // س8: لدى الإدارة.
    return {
      caseId: "s8",
      sentenceKey: "dr8.sentence",
      explainKey: "dr8.explain",
      vars: {},
      buttons: [],
    };
  }
  if (status === "not_completed") {
    if (booking.notCompletedReason === "owner_no_show") {
      // س9: لم يحضر — الاعتراض داخل المهلة (قرار 18) أو التسجيل البديل.
      const inWindow =
        booking.noShowReportedAt !== null &&
        booking.noShowObjectedAt === null &&
        !booking.noShowSettled &&
        now < booking.noShowReportedAt + 48 * HOUR;
      return {
        caseId: "s9",
        sentenceKey: "dr9.sentence",
        explainKey: "dr9.explain",
        vars: { المشروع: project },
        buttons: inWindow ? (["object", "pickup"] as DriverCardButton[]) : [],
      };
    }
    if (booking.notCompletedReason === "admin_decision") {
      return {
        caseId: "s11",
        sentenceKey: "dr11.not_done",
        explainKey: null,
        vars: { السبب: booking.adminNote ?? "" },
        buttons: [],
      };
    }
    // س10: أرجعت الغرض.
    return {
      caseId: "s10",
      sentenceKey: "dr10.sentence",
      explainKey: "dr10.explain",
      vars: {},
      buttons: [],
    };
  }
  if (status === "completed") {
    return {
      caseId: "s11",
      sentenceKey: "dr11.done",
      explainKey: null,
      vars: {},
      buttons: [],
    };
  }
  if (status === "cancelled") {
    return {
      caseId: "s12",
      sentenceKey: "dr12.sentence",
      explainKey:
        booking.statusReason === "owner_cancelled"
          ? "dr12.reason_owner"
          : booking.statusReason === "driver_cancelled"
            ? "dr12.reason_self"
            : "dr12.reason_admin",
      vars: {
        السبب:
          booking.lastCancelReasonKey === null ? "" : reasonKeyToLabel(booking.lastCancelReasonKey, "dc"),
      },
      buttons: [],
    };
  }
  if (status === "driver_declined") {
    return {
      caseId: "s13",
      sentenceKey: "dr13.sentence",
      explainKey: "dr13.explain",
      vars: { السبب: booking.apologyReason ?? "" },
      buttons: [],
    };
  }
  // س14: انتهى.
  return {
    caseId: "s14",
    sentenceKey: "dr14.sentence",
    explainKey: "dr14.explain_price",
    vars: { المشروع: project },
    buttons: [],
  };
}
