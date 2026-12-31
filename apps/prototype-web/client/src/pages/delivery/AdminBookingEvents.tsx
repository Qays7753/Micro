/**
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ4): سجل أحداث الحجز للمدير في
 * شاشة عرض الحجز — قائمة قراءة بسيطة: الحدث (جملة الكتالوج نفسها التي
 * يراها صاحب المشروع من مولّد السجل القائم ./bookingEventLog)، ومن، ومتى،
 * والتغيير. وحدة صفحات لا مكوّن: R7 يمنع المكوّنات من استيراد الصفحات.
 *
 * تعديل مبلغ الحجز كان يضيّع القديم (حدث request_modified بلا أي مبلغ)؛
 * صار الحدث يحمل `changes` لما تغيّر فعلاً (المطلوب من الزبون، والأجرة
 * المعروضة، ومن يدفع الأجرة) فيظهر: «المطلوب من الزبون: 20.000 د ← 15.000 د».
 * حدث قديم بلا مبالغ يظهر بلا «null»: لا سطر تغيير له.
 */
import { t, tf } from "@/application/delivery/strings";
import { formatLocalDateTime } from "@/presentation/formatters";
import { adminDeliveryMoneyText } from "@/components/delivery/Money";
import { bookingEventLine, type BookingEventLogEntry, type EventActorNames } from "./bookingEventLog";

/** حدث حجز كما يصل المدير من الخادم (GET /api/admin/booking-view/:ref). */
export interface AdminBookingEvent extends BookingEventLogEntry {
  id: number;
  actorKind: string;
  eventType: string;
  detailJson: string | null;
  createdAt: number;
}

function parseDetail(raw: string | null): Record<string, unknown> {
  if (raw === null || raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface Change {
  from: string | null;
  to: string | null;
}

function changeOf(value: unknown): Change | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const from = record.from;
  const to = record.to;
  if ((typeof from !== "string" && from !== null) || (typeof to !== "string" && to !== null)) return null;
  return { from, to };
}

function moneyOrNone(minor: string | null): string {
  return minor === null ? t("a09.change_none") : adminDeliveryMoneyText(minor, "detailed");
}

function fareModeOrNone(mode: string | null): string {
  if (mode === "owner_pays") return t("a09.money_fare_owner_pays");
  if (mode === "driver_deducts") return t("a09.money_fare_driver_deducts");
  return t("a09.change_none");
}

/** أسطر التغيير لحدث تعديل — فقيرة إن لم يحمل الحدث تغييرات (الأحداث
 * القديمة): لا «null» ولا «undefined» يصل الشاشة أبداً. */
export function adminBookingChangeLines(
  event: Pick<AdminBookingEvent, "eventType" | "detailJson">,
): string[] {
  if (event.eventType !== "request_modified") return [];
  const changes = parseDetail(event.detailJson).changes;
  if (typeof changes !== "object" || changes === null) return [];
  const lines: string[] = [];
  const codAmount = changeOf((changes as Record<string, unknown>).codAmountMinor);
  if (codAmount !== null) {
    lines.push(
      tf("a09.change_cod_amount", { قبل: moneyOrNone(codAmount.from), بعد: moneyOrNone(codAmount.to) }),
    );
  }
  const offeredFare = changeOf((changes as Record<string, unknown>).offeredFareMinor);
  if (offeredFare !== null) {
    lines.push(
      tf("a09.change_offered_fare", { قبل: moneyOrNone(offeredFare.from), بعد: moneyOrNone(offeredFare.to) }),
    );
  }
  const fareMode = changeOf((changes as Record<string, unknown>).codFareMode);
  if (fareMode !== null) {
    lines.push(
      tf("a09.change_fare_mode", { قبل: fareModeOrNone(fareMode.from), بعد: fareModeOrNone(fareMode.to) }),
    );
  }
  return lines;
}

function actorLabel(actorKind: string): string {
  if (actorKind === "driver") return t("a09.events_by_driver");
  if (actorKind === "admin") return t("a09.events_by_admin");
  if (actorKind === "system") return t("a09.events_by_system");
  return t("a09.events_by_owner");
}

/** سجل أحداث الحجز — لا شيء إن لم تكن هناك أحداث. */
export function AdminBookingEvents({
  events,
  names,
}: {
  events: AdminBookingEvent[];
  names: EventActorNames;
}) {
  if (events.length === 0) return null;
  return (
    <section
      className="micro-dl-page"
      aria-label={t("a09.events_title")}
      data-testid="admin-booking-view-events"
    >
      <h2 className="micro-dl-section-title">{t("a09.events_title")}</h2>
      <ol className="micro-dl-plain-list">
        {events.map(event => {
          const changes = adminBookingChangeLines(event);
          const when = formatLocalDateTime(new Date(event.createdAt).toISOString()) ?? "";
          return (
            <li key={event.id} data-testid="admin-booking-view-event">
              <span className="micro-dl-body">{bookingEventLine(event, names)}</span>
              <span className="micro-dl-caption" data-testid="admin-booking-view-event-meta">
                {actorLabel(event.actorKind)}
                {when.length > 0 ? ` · ${when}` : ""}
              </span>
              {changes.map(line => (
                <span key={line} className="micro-dl-body" data-testid="admin-booking-view-event-change">
                  {line}
                </span>
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
