/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ1): كتلة مال الحجز للمدير — كل
 * رقم باسمه في الشاشتين (عرض الحجز من البحث وشاشة الحالة A-09):
 *
 *   المطلوب من الزبون: 20.000 د        ← cod_amount_minor (ما يطلبه الحجز)
 *   المستلم من الزبون: 15.000 د        ← cod_received_minor (المسجَّل فعلاً)
 *   المستلم من الزبون: غير مسجَّل       ← null يظهر كذلك لا صفراً (وصفر
 *                                        المسجَّل يظهر «0.000 د»)
 *   الأجرة المتفق عليها: 4.000 د · يدفعها المشروع للسائق
 *                                     ← تظهر حتى مع وجود تحصيل؛ «المتفق
 *                                        عليها» غير «المعروضة»
 *   الصافي: 15.000 د                   ← netMinor من الخادم (codNetMinor)
 *   سُلّم المبلغ: {الوقت} / أُكد الاستلام: {الوقت}
 *
 * كل مبلغ نص الخادم منسّق ببيت مال التوصيل — لا حساب هنا. الدالة النقية
 * `adminBookingMoneyLines` تُختبر بلا DOM، والمكوّن يعرض أسطرها.
 */
import { t, tf } from "@/application/delivery/strings";
import { formatLocalDateTime } from "@/presentation/formatters";
import { adminDeliveryMoneyText, type DeliveryMinorInput } from "@/components/delivery/Money";

/** حقول مال الحجز كما تصل المدير من الخادم — الأسماء نفسها في الاستجابتين. */
export interface AdminBookingMoneyInput {
  codAmountMinor: string | null;
  codReceivedMinor: string | null;
  codFareMode: "owner_pays" | "driver_deducts" | null;
  agreedFareMinor: string | null;
  offeredFareMinor: string | null;
  netMinor: string | null;
  codHandedAt: number | null;
  codConfirmedAt: number | null;
}

export interface AdminBookingMoneyLine {
  /** معرّف السطر للاختبار — `required` و`received` و`fare` و`net` و`handed` و`confirmed`. */
  key: "required" | "received" | "fare" | "net" | "handed" | "confirmed";
  text: string;
}

function timeText(epochMs: number | null): string | null {
  if (epochMs === null) return null;
  return formatLocalDateTime(new Date(epochMs).toISOString()) ?? null;
}

/** أسطر مال الحجز بأسمائها — السطر بلا قيمة يُحذف؛ بلا أي مبلغ تُحذف الكتلة. */
export function adminBookingMoneyLines(input: AdminBookingMoneyInput): AdminBookingMoneyLine[] {
  const money = (minor: DeliveryMinorInput): string => adminDeliveryMoneyText(minor, "detailed");
  const lines: AdminBookingMoneyLine[] = [];
  if (input.codAmountMinor !== null) {
    lines.push({ key: "required", text: `${t("a09.money_required")}: ${money(input.codAmountMinor)}` });
    lines.push({
      key: "received",
      text:
        input.codReceivedMinor === null
          ? `${t("a09.money_received")}: ${t("a09.money_received_missing")}`
          : `${t("a09.money_received")}: ${money(input.codReceivedMinor)}`,
    });
  }
  const fare = input.agreedFareMinor !== null ? input.agreedFareMinor : input.offeredFareMinor;
  if (fare !== null) {
    const label = input.agreedFareMinor !== null ? t("a09.money_fare_agreed") : t("a09.money_fare_offered");
    const payer =
      input.codFareMode === "owner_pays"
        ? ` · ${t("a09.money_fare_owner_pays")}`
        : input.codFareMode === "driver_deducts"
          ? ` · ${t("a09.money_fare_driver_deducts")}`
          : "";
    lines.push({ key: "fare", text: `${label}: ${money(fare)}${payer}` });
  }
  if (input.netMinor !== null) lines.push({ key: "net", text: `${t("m15.net")}: ${money(input.netMinor)}` });
  const handed = timeText(input.codHandedAt);
  if (handed !== null) lines.push({ key: "handed", text: tf("a09.money_handed_at", { الوقت: handed }) });
  const confirmed = timeText(input.codConfirmedAt);
  if (confirmed !== null) {
    lines.push({ key: "confirmed", text: tf("a09.money_confirmed_at", { الوقت: confirmed }) });
  }
  return lines;
}

/** كتلة مال الحجز للمدير — section بالـtestid الذي تعرفه الشاشتان، أو لا شيء
 * بلا أي مبلغ (كما كان الشرطان القديمان: تحصيل أو أجرة). */
export function AdminBookingMoney({ booking, testId }: { booking: AdminBookingMoneyInput; testId: string }) {
  const lines = adminBookingMoneyLines(booking);
  if (lines.length === 0) return null;
  return (
    <section className="micro-dl-money" data-testid={testId}>
      {lines.map(line => (
        <p key={line.key} className="micro-dl-body" data-testid={`${testId}-${line.key}`}>
          {line.text}
        </p>
      ))}
    </section>
  );
}
