/**
 * وقت «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026): بداية اليوم
 * بتوقيت عمّان للعدّادين اليوميين للمستخدم، وبداية يوم UTC لعدّاد الحساب
 * (حصة Cloudflare تعود 00:00 UTC = 3:00 صباحاً في عمّان).
 *
 * الحساب عبر Intl كما في worker/clock.ts (لا إزاحة يدوية ولا Date.UTC لبداية
 * اليوم المحلي) — عمّان بلا توقيت صيفي منذ 2022، لكن الحساب لا يعتمد على
 * ذلك.
 */

const ammanClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Amman",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** بداية اليوم الحالي في عمّان (مُلي ثانية) للّحظة المعطاة. */
export function ammanDayStartMs(now: number): number {
  const parts = ammanClock.formatToParts(new Date(now));
  const read = (type: string): number => Number(parts.find(part => part.type === type)?.value ?? "0");
  const secondsSinceMidnight = (read("hour") * 60 + read("minute")) * 60 + read("second");
  return now - secondsSinceMidnight * 1000 - (((now % 1000) + 1000) % 1000);
}

/** بداية يوم UTC الحالي (مُلي ثانية) — نافذة حصة الحساب كله. */
export function utcDayStartMs(now: number): number {
  return Math.floor(now / 86_400_000) * 86_400_000;
}
