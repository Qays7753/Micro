/**
 * المهمة 8 (10/12/2026) — وحدة نقية لمساعدات ساعة عمّان (worker/clock.ts):
 * البرهان المباشر أن حساب «اليوم» و«غدًا» و«مساء اليوم السابق» بتوقيت جدار
 * عمّان في كود الإنتاج سليم — كل الحدود تُفحص بلحظات ثابتة لا تقرأ الساعة
 * الحقيقية إطلاقًا: 23:59، 00:00، 00:42، 07:29، 07:30، 19:59، 20:00.
 *
 * عمّان = UTC+3 بلا توقيت صيفي (قرار الأردن 2022 — clock.ts توثّق «التقويم
 * بلا DST»)؛ لحظة UTC بساعة H هي H+3 بتوقيت جدار عمّان، ومساعدات Intl في
 * الإنتاج يجب أن توافق ذلك حرفيًا — أي انحراف يظهر هنا فورًا.
 */
import { describe, expect, it } from "vitest";
import { ammanDateString, ammanMinutesOfDay, parseDateOnly, utcDatePlusDays } from "../clock.ts";

/** لحظة UTC (على تقويم ثابت 2027-05-10) تكون ساعتها بتوقيت عمّان H:M. */
function utcForAmmanWall(hour: number, minute: number): number {
  return Date.UTC(2027, 4, 10, hour - 3, minute);
}

describe("مساعدات ساعة عمّان (worker/clock.ts) — نقية بلا أي ساعة حقيقية", () => {
  it("دقائق جدار عمّان عند الحدود السبعة المطلوبة", () => {
    expect(ammanMinutesOfDay(utcForAmmanWall(23, 59))).toBe(23 * 60 + 59);
    expect(ammanMinutesOfDay(utcForAmmanWall(0, 0))).toBe(0);
    expect(ammanMinutesOfDay(utcForAmmanWall(0, 42))).toBe(42);
    expect(ammanMinutesOfDay(utcForAmmanWall(7, 29))).toBe(7 * 60 + 29);
    expect(ammanMinutesOfDay(utcForAmmanWall(7, 30))).toBe(7 * 60 + 30);
    expect(ammanMinutesOfDay(utcForAmmanWall(19, 59))).toBe(19 * 60 + 59);
    expect(ammanMinutesOfDay(utcForAmmanWall(20, 0))).toBe(20 * 60);
  });

  it("حدّ اليوم: 23:59 تبقى في يوم X و00:00 تنقلب إلى X+1 (دقيقة 00:42 أيضًا)", () => {
    // 2027-05-10 23:59 عمّان = 2027-05-10 20:59 UTC.
    expect(ammanDateString(Date.UTC(2027, 4, 10, 20, 59))).toBe("2027-05-10");
    // 2027-05-11 00:00 عمّان = 2027-05-10 21:00 UTC.
    expect(ammanDateString(Date.UTC(2027, 4, 10, 21, 0))).toBe("2027-05-11");
    // 00:42 عمّان (لحظة فشل CI الموثقة run 48411353930) في اليوم التالي.
    expect(ammanDateString(Date.UTC(2027, 4, 10, 21, 42))).toBe("2027-05-11");
  });

  it("«اليوم/غدًا/أمس» بإزاحة أيام نقية عبر حدود الشهر والسنة", () => {
    expect(utcDatePlusDays("2027-05-10", -1)).toBe("2027-05-09");
    expect(utcDatePlusDays("2027-05-01", -1)).toBe("2027-04-30");
    expect(utcDatePlusDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(utcDatePlusDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(utcDatePlusDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(parseDateOnly("2027-05-10")).toBe(Date.UTC(2027, 4, 10));
    expect(parseDateOnly("2027-02-30")).toBeNull();
    expect(parseDateOnly("2027-5-10")).toBeNull();
  });
});
