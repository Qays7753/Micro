/**
 * أ2 (أمر «اسأل مايكرو» 31/12/2026): فترات العقد → فترة الحساب (تاريخان
 * بتوقيت عمّان). «اليوم» و«أمس» و«أيلول» و«من 1 إلى 10» تصل كلها بتاريخين
 * محسوبين على الهاتف؛ «منذ البداية» وحدها بلا تاريخ أول.
 *
 * كل فترة عدا «منذ البداية» تصير فترة نوعها `range` — فقاعدة المقارنة
 * السابقة واحدة (previousRangeOf): منتهية ← بعدد أيامها قبلها، ولم تنتهِ ←
 * بالأيام الممضية. نقي، بلا ساعة ولا كائن Date.
 */
import {
  isValidLocalDate,
  localDatePlusDays,
  localDatePlusMonthsClamped,
} from "../../../../../../src/domain/shared/index.js";
import {
  daysInclusive,
  previousRangeOf,
  rangeOf,
  type PeriodRange,
} from "../../../../../../src/domain/manage/figures/index.js";
import type { AskPeriod } from "../../../../../../src/domain/ask/index.js";
import { HttpError } from "../../../http.js";

/** خطأ الطلب الذي لا معنى له — واضحاً برقم الطلب وسببه، لا رقماً خاطئاً. */
export function badRequest(index: number, reason: string, detail: Record<string, unknown> = {}): never {
  throw new HttpError(400, "bad_request", { request: index, reason, ...detail });
}

/** فترة الحساب لعقد، أو null بلا فترة (وضع اليوم). */
export function askRangeOf(
  period: { kind: string; from: string | null; to: string } | undefined,
  today: string,
  index: number,
): PeriodRange | null {
  if (period === undefined) return null;
  const kind = period.kind;
  const known = ["day", "week", "month", "year", "range", "last_days", "since_start"].includes(kind);
  if (!known) badRequest(index, "unknown_period_kind", { kind });
  if (!isValidLocalDate(period.to)) badRequest(index, "invalid_period", { to: period.to });
  if (kind === "since_start") {
    if (period.from !== null) badRequest(index, "since_start_takes_no_from");
    return { kind: "since_start", from: "0001-01-01", to: today };
  }
  if (period.from === null) badRequest(index, "period_needs_from", { kind });
  const range = rangeOf(period.from!, period.to);
  if (range === null) badRequest(index, "invalid_period", { from: period.from, to: period.to });
  return range;
}

/** فترة المقارنة: السابقة، أو نفسها من السنة الماضية (بالأيام الممضية
 * نفسها إن لم تنتهِ)، أو فترة محددة. null حيث لا معنى للمقارنة. */
export function compareRangeOf(
  compare: string | { kind: string; from: string | null; to: string } | undefined,
  range: PeriodRange | null,
  today: string,
  index: number,
): PeriodRange | null {
  if (compare === undefined || compare === null) return null;
  if (range === null) badRequest(index, "compare_needs_period");
  if (compare === "previous") return previousRangeOf(range, today);
  if (compare === "same_last_year") {
    const from = localDatePlusMonthsClamped(range.from, -12);
    if (from === null) return null;
    const through = range.to < today ? range.to : today;
    const elapsedFrom = shiftedWindowEnd(from, range.from, through);
    return elapsedFrom === null ? null : { kind: "range", from, to: elapsedFrom };
  }
  if (typeof compare === "string") badRequest(index, "unknown_compare", { compare });
  const specific = askRangeOf(compare, today, index);
  if (specific === null || specific.kind === "since_start") return null;
  return specific;
}

/** آخر يوم في نافذة تبدأ بـ`from` وطولها أيام نافذة (start..through) نفسها. */
function shiftedWindowEnd(from: string, start: string, through: string): string | null {
  const length = daysInclusive(start, through);
  return length <= 0 ? null : localDatePlusDays(from, length - 1);
}

/** الفترة كما وصلت تعود في الجواب (تاريخاها بتوقيت عمّان). */
export function askPeriodEcho(period: AskPeriod | undefined): AskPeriod | null {
  return period === undefined ? null : { kind: period.kind, from: period.from, to: period.to };
}
