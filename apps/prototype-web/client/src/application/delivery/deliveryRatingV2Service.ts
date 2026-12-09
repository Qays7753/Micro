/**
 * خدمات التقييم (ديليفري v2 — الجزء 3د): ورقة O-12 (نجوم 1-5 وسبب 11.9
 * إلزامي لنجمة أو نجمتين — التحقق النهائي في الخادم) وسجلّي D-11
 * (المقاييس والأقسام الثلاثة بفترات الأجور) واعتراض D-12 — كلها عبر باب
 * الشبكة خلف الجلسة والمفتاح؛ لا كتابة تخزين محلي أبدًا.
 */
import { apiFetch } from "../network";

export interface DeliveryV2RatingReceipt {
  bookingId: string;
  bookingNo: number;
  stars: number;
}

export interface DeliveryV2Reputation {
  averageText: string | null;
  ratingCount: number;
  projectCount: number;
  isNew: boolean;
  completedCount: number;
  confirmedEverCount: number;
  driverSinceMonth: string;
}

export interface DeliveryV2DriverLogBookingRow {
  bookingId: string;
  bookingNo: number;
  projectName: string;
  status: string;
  effectiveStatus: string;
  createdAt: number;
  agreedFareMinor: string | null;
}

export interface DeliveryV2DriverRatingRow {
  bookingId: string;
  bookingNo: number;
  projectName: string;
  stars: number;
  reasonKey: string | null;
  createdAt: number;
  objectionState: "none" | "pending" | "removed" | "kept";
}

export interface DeliveryV2DriverMoneyProject {
  projectId: string;
  projectName: string;
  netMinor: string;
  bookingsCount: number;
  phone: string | null;
  bookings: {
    bookingId: string;
    bookingNo: number;
    createdAt: number;
    recipientName: string | null;
    fareMinor: string | null;
    receivedMinor: string;
    netMinor: string;
    state: "not_handed" | "handed" | "awaiting_driver" | "settled";
    handedAt: number | null;
    confirmedAt: number | null;
  }[];
}

export interface DeliveryV2DriverLog {
  reputation: DeliveryV2Reputation;
  earnings: { totalMinor: string; period: "month" | "last_month" | "all" };
  deliveries: DeliveryV2DriverLogBookingRow[];
  ratings: DeliveryV2DriverRatingRow[];
  money: { totalMinor: string; projects: DeliveryV2DriverMoneyProject[] };
}

/** O-12: أرسل التقييم (مرة واحدة — الخادم يرفض التكرار 409). */
export async function submitRating(
  bookingId: string,
  stars: number,
  reasonKey: string | null,
): Promise<DeliveryV2RatingReceipt> {
  return apiFetch<DeliveryV2RatingReceipt>(`/api/delivery-v2/bookings/${bookingId}/rating`, {
    method: "POST",
    body: JSON.stringify({ stars, reasonKey }),
  });
}

/** D-11 «سجلّي» بفترة الأجور (month | last_month | all). */
export async function fetchDriverLog(
  period: "month" | "last_month" | "all" = "month",
): Promise<DeliveryV2DriverLog> {
  const body = await apiFetch<{ log: DeliveryV2DriverLog }>(`/api/delivery-v2/driver/log?period=${period}`);
  return body.log;
}

/** D-12: اعتراض السائق على تقييمه (نافذة 7 أيام). */
export async function objectRating(
  bookingId: string,
): Promise<{ bookingNo: number; objectionState: "pending" }> {
  return apiFetch<{ bookingNo: number; objectionState: "pending" }>(
    `/api/delivery-v2/driver/bookings/${bookingId}/object-rating`,
    { method: "POST", body: JSON.stringify({}) },
  );
}
