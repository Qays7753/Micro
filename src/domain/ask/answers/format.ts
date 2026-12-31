/**
 * عرض القيم في نص الجواب: مال بالدينار بثلاث منازل، وأعداد بصيغتها العربية،
 * وتواريخ وأوقات كما في شاشات مايكرو (يوم/شهر/سنة أرقاماً، والوقت 12 ساعة بص/م).
 * عرض صرف فقط: لا حساب ولا تقريب هنا. النصوص الفصحى المجمّعة لا تُعاد صياغتها.
 */
import type { AskValue } from "../contract.js";

type PluralForms = { one: string; two: string; few: string; many: string; other: string };

/** صيغ الجمع العربية: طلب واحد، طلبان، 3 طلبات، 11 طلباً. */
const PLURALS: Record<string, PluralForms> = {
  طلب: { one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلباً", other: "طلب" },
  حركة: { one: "حركة واحدة", two: "حركتان", few: "حركات", many: "حركةً", other: "حركة" },
  زبون: { one: "زبون واحد", two: "زبونان", few: "زبائن", many: "زبوناً", other: "زبون" },
  دفعة: { one: "دفعة واحدة", two: "دفعتان", few: "دفعات", many: "دفعةً", other: "دفعة" },
  منتج: { one: "منتج واحد", two: "منتجان", few: "منتجات", many: "منتجاً", other: "منتج" },
  شهر: { one: "شهر واحد", two: "شهران", few: "أشهر", many: "شهراً", other: "شهر" },
  أمر: { one: "أمر واحد", two: "أمران", few: "أمور", many: "أمراً", other: "أمر" },
  جهة: { one: "جهة واحدة", two: "جهتان", few: "جهات", many: "جهةً", other: "جهة" },
  يوم: { one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" },
  عملية: { one: "عملية واحدة", two: "عمليتان", few: "عمليات", many: "عمليةً", other: "عملية" },
};

/** العدد مع صيغته: 0 يُكتب رقماً مع جمع الكثرة («0 طلبات» لا يُستعمل؛ يُعاد null ليختار الجواب حالة أخرى). */
export function formatCount(count: number, kind: string): string | null {
  const forms = PLURALS[kind];
  if (!forms || !Number.isInteger(count) || count < 0) return null;
  if (count === 0) return `لا ${forms.few}`;
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  const lastTwo = count % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return `${count} ${forms.few}`;
  if (lastTwo >= 11 && lastTwo <= 99) return `${count} ${forms.many}`;
  return `${count} ${forms.other}`;
}

/** عدد صحيح بلا صيغة. */
export function formatInteger(value: number): string | null {
  return Number.isInteger(value) ? thousands(Math.abs(value)) : null;
}

function thousands(whole: number): string {
  const digits = String(whole);
  const head = digits.length % 3;
  const groups = (head > 0 ? [digits.slice(0, head)] : []).concat(digits.slice(head).match(/.{3}/gu) ?? []);
  return groups.join(",");
}

/** المال من الفلس: 1250500 ← «1,250.500». سالباً بإشارته. */
export function formatMoney(fils: number): string | null {
  if (!Number.isInteger(fils)) return null;
  const abs = Math.abs(fils);
  const whole = (abs - (abs % 1000)) / 1000;
  const fraction = String(abs % 1000).padStart(3, "0");
  return `${fils < 0 ? "-" : ""}${thousands(whole)}.${fraction}`;
}

/** النسبة من جزء من مئة (3000 = 30%)؛ والكسر يُكتب إن وجد. */
export function formatPercent(centi: number): string | null {
  if (!Number.isInteger(centi)) return null;
  const whole = (centi - (centi % 100)) / 100;
  const rest = centi % 100;
  const sign = centi < 0 ? "-" : "";
  return rest === 0 ? `${sign}${whole}%` : `${sign}${whole}.${String(rest).padStart(2, "0")}%`;
}

/** الكمية بالألف: 1500 ← «1.5»، و2000 ← «2». */
export function formatQuantity(milli: number): string | null {
  if (!Number.isInteger(milli)) return null;
  const abs = Math.abs(milli);
  const whole = (abs - (abs % 1000)) / 1000;
  const fraction = String(abs % 1000)
    .padStart(3, "0")
    .replace(/0+$/u, "");
  const sign = milli < 0 ? "-" : "";
  return fraction.length === 0 ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

/** قيمة بوحدة العقد. */
export function formatValue(value: AskValue): string | null {
  switch (value.unit) {
    case "fils":
      return formatMoney(value.amount);
    case "count":
      return formatInteger(value.amount);
    case "milli":
      return formatQuantity(value.amount);
    case "centi":
      return formatPercent(value.amount);
  }
}

/** تاريخ YYYY-MM-DD ← «DD/MM/YYYY». */
export function formatDate(date: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

const AMMAN_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Amman",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

/** الجزء الزمني من لحظة (UTC) بتوقيت عمّان: «03:30 م». */
function instantParts(instant: string): { date: string; time: string } | null {
  if (Number.isNaN(Date.parse(instant))) return null;
  const parts = AMMAN_TIME.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? "";
  const period = part("dayPeriod").toUpperCase() === "PM" ? "م" : "ص";
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date(instant));
  return { date, time: `${part("hour").padStart(2, "0")}:${part("minute")} ${period}` };
}

/** الوقت من «HH:MM» أو من لحظة، 12 ساعة بص/م. */
export function formatTime(value: string): string | null {
  const clock = /^(\d{2}):(\d{2})$/u.exec(value);
  if (clock) {
    const hour = Number(clock[1]);
    if (hour > 23 || Number(clock[2]) > 59) return null;
    const period = hour < 12 ? "ص" : "م";
    return `${String(hour % 12 === 0 ? 12 : hour % 12).padStart(2, "0")}:${clock[2]} ${period}`;
  }
  return instantParts(value)?.time ?? null;
}

/** التاريخ من «YYYY-MM-DD» أو من لحظة (بتاريخ عمّان). */
export function formatDateOrInstant(value: string): string | null {
  return (
    formatDate(value) ?? (instantParts(value)?.date ? formatDate(instantParts(value)?.date ?? "") : null)
  );
}

/** مدة بالأيام: ما يكتمل منها شهوراً يُكتب شهوراً، وما دون الشهر أياماً. */
export function formatDuration(days: number): string | null {
  if (!Number.isInteger(days) || days < 0) return null;
  const months = (days - (days % 30)) / 30;
  return months >= 1 ? formatCount(months, "شهر") : formatCount(days, "يوم");
}

/** قائمة عربية: «أ، ب، ج». */
export function formatList(items: readonly string[]): string {
  if (items.length <= 2) return items.join(" و");
  return `${items.slice(0, -1).join("، ")} و${items[items.length - 1] ?? ""}`;
}
