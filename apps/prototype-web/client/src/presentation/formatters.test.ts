import { describe, expect, it } from "vitest";
import {
  formatArabicPlural,
  formatBreakEvenDisplay,
  formatLocalDate,
  formatLocalDateLong,
  formatLocalDateTime,
  formatMoneyMinor,
  formatMonthLabel,
  formatTimestampTime,
  localDateInAmman,
} from "./formatters";

describe("presentation formatters", () => {
  it("formats positive, negative, and zero JOD minor units with ASCII digits (three decimals — D-013)", () => {
    expect(formatMoneyMinor(1_234_560)).toBe("1,234.560");
    expect(formatMoneyMinor(-12_500)).toBe("-12.500");
    expect(formatMoneyMinor(0)).toBe("0.000");
    expect(/[٠-٩]/.test(formatMoneyMinor(1_234_560))).toBe(false);
  });

  it("uses Arabic plural forms for the boundary counts called out in M-22", () => {
    const forms = {
      zero: "لا طلبات",
      one: "طلب واحد",
      two: "طلبان",
      few: "طلبات",
      many: "طلبًا",
      other: "طلب",
    };
    expect(formatArabicPlural(0, forms)).toBe("لا طلبات");
    expect(formatArabicPlural(1, forms)).toBe("طلب واحد");
    expect(formatArabicPlural(2, forms)).toBe("طلبان");
    expect(formatArabicPlural(3, forms)).toBe("3 طلبات");
    expect(formatArabicPlural(10, forms)).toBe("10 طلبات");
    expect(formatArabicPlural(11, forms)).toBe("11 طلبًا");
    expect(formatArabicPlural(100, forms)).toBe("100 طلب");
  });

  it("formats known local dates without letting RTL reorder the date", () => {
    expect(formatLocalDate("2026-08-24")).toBe("24/08/2026");
    expect(formatLocalDate("2026-02-30")).toBeNull();
    expect(formatLocalDate(null)).toBeNull();
  });

  it("المجموعة ٦ (البند ٥): الطويل رقمي DD/MM/YYYY بمنزلتين — لا أسماء شهور أبدًا", () => {
    expect(formatLocalDateLong("2026-09-05")).toBe("05/09/2026");
    expect(formatLocalDateLong("2026-09-05")).not.toContain("أيلول");
    expect(formatLocalDateLong("2026-02-30")).toBeNull();
    expect(formatLocalDateLong(null)).toBeNull();
  });

  it("keeps a UTC instant on the correct Amman calendar date", () => {
    expect(localDateInAmman("2026-08-23T22:30:00.000Z")).toBe("2026-08-24");
    /* Wave 4.4 — P-4.4-2: عقد العرض الجديد — 12 ساعة بفترة عربية وفاصلة
     * عربية، والمنطقة الزمنية معاملًا صريحًا لاختبارات حتمية (المكوّنات
     * تستدعي بلا معامل فيتبع توقيت الجهاز). */
    expect(formatLocalDateTime("2026-08-23T22:30:00.000Z", "Asia/Amman")).toBe("24/08/2026، 01:30 ص");
  });

  /* 4ج (ديليفري v2 — الجزء 15 «النصوص»/§0.5، 09/12/2026): وقت اليوم من
   * لحظة مسجلة — الجزء الزمني وحده من عقد formatLocalDateTime نفسه
   * (12 ساعة، ص/م، صفر بادئ، أرقام ASCII). */
  it("formats the time-of-day of an instant with Arabic day period and leading zeros", () => {
    expect(formatTimestampTime("2026-08-23T22:30:00.000Z", "Asia/Amman")).toBe("01:30 ص");
    expect(formatTimestampTime("2026-08-23T11:30:00.000Z", "Asia/Amman")).toBe("02:30 م");
    expect(formatTimestampTime("2026-08-23T22:05:00.000Z", "Asia/Amman")).toBe("01:05 ص");
    /* منتصف الليل ومنتصف النهار بنظام 12 ساعة: 12 ص/12 م لا 00/12. */
    expect(formatTimestampTime("2026-08-23T21:00:00.000Z", "Asia/Amman")).toBe("12:00 ص");
    expect(formatTimestampTime("2026-08-23T09:00:00.000Z", "Asia/Amman")).toBe("12:00 م");
  });

  it("time-of-day honest-absence: null for Date-only (not a moment), null/invalid, ASCII digits only", () => {
    expect(formatTimestampTime("2026-08-24")).toBeNull();
    expect(formatTimestampTime(null)).toBeNull();
    expect(formatTimestampTime("")).toBeNull();
    expect(formatTimestampTime("not-a-timestamp")).toBeNull();
    const arabicIndic = /[\u0660-\u0669\u06F0-\u06F9]/;
    expect(arabicIndic.test(formatTimestampTime("2026-08-23T22:30:00.000Z") ?? "")).toBe(false);
  });

  it("المجموعة ٦ (البند ٥): تسمية الشهر رقمية MM/YYYY — لا كلمات شهور", () => {
    expect(formatMonthLabel("2026-08")).toBe("08/2026");
    expect(formatMonthLabel("2026-08")).not.toContain("آب");
    expect(formatMonthLabel("not-a-month")).toBe("not-a-month");
  });

  it("labels break-even with the organized unit instead of generic وحدة", () => {
    expect(formatBreakEvenDisplay(3, "dozen", "دزينة")).toEqual({ number: "3", scale: "دزينة" });
    expect(formatBreakEvenDisplay(3, "piece", " قطعة ")).toEqual({ number: "3", scale: "قطعة" });
  });

  it("labels legacy recorded mix explicitly and never falls back to generic وحدة", () => {
    const display = formatBreakEvenDisplay(3, "legacy:recorded-mix", "قطعة");
    expect(display).toEqual({ number: "3", scale: "من المزيج المسجل" });
    expect(display?.scale).not.toBe("وحدة");
    expect(formatBreakEvenDisplay(3, null, null)?.scale).toBe("من المزيج المسجل");
    expect(formatBreakEvenDisplay(3, null, "دزينة")?.scale).toBe("من المزيج المسجل");
  });

  it("keeps unavailable break-even as null so the UI can show غير متاحة with its reason", () => {
    expect(formatBreakEvenDisplay(null, "piece", "قطعة")).toBeNull();
    expect(formatBreakEvenDisplay(0, "piece", "قطعة")).toBeNull();
  });
});

describe("المجموعة ٦ (البند ٥) — أرقام إنجليزية وتاريخ رقمي DD/MM/YYYY نظاميًا", () => {
  it("يبطّن اليوم والشهر أحادي المنزلتين — 02/09/2026 لا 2/9/2026", () => {
    expect(formatLocalDate("2026-09-02")).toBe("02/09/2026");
    expect(formatLocalDate("2026-01-01")).toBe("01/01/2026");
    expect(formatLocalDate("2026-10-05")).toBe("05/10/2026");
  });

  it("يقبل الكبيسة فقط حين تكون حقيقية — 29/02/2024 لا 29/02/2026", () => {
    expect(formatLocalDate("2024-02-29")).toBe("29/02/2024");
    expect(formatLocalDate("2000-02-29")).toBe("29/02/2000");
    expect(formatLocalDate("2026-02-29")).toBeNull();
    expect(formatLocalDate("1900-02-29")).toBeNull();
  });

  it("يرفض التواريخ المستحيلة والحدود المعكوسة", () => {
    expect(formatLocalDate("2026-13-01")).toBeNull();
    expect(formatLocalDate("2026-00-10")).toBeNull();
    expect(formatLocalDate("2026-01-00")).toBeNull();
    expect(formatLocalDate("2026-01-32")).toBeNull();
    expect(formatLocalDate("")).toBeNull();
    expect(formatLocalDate("not-a-date")).toBeNull();
  });

  it("حدود السنة كاملة بترتيب يوم/شهر/سنة محفوظ", () => {
    expect(formatLocalDate("2026-12-31")).toBe("31/12/2026");
    expect(formatLocalDate("2027-01-01")).toBe("01/01/2027");
    const rendered = formatLocalDate("2026-06-15") ?? "";
    expect(rendered.indexOf("15")).toBeLessThan(rendered.indexOf("06"));
    expect(rendered.indexOf("06")).toBeLessThan(rendered.indexOf("2026"));
  });

  it("كل مخارج العرض أرقام ASCII لا هندية — مال وتاريخ وسنة وكمية", () => {
    const arabicIndic = /[\u0660-\u0669\u06F0-\u06F9]/;
    expect(arabicIndic.test(formatMoneyMinor(999999))).toBe(false);
    expect(arabicIndic.test(formatLocalDate("2026-09-02") ?? "")).toBe(false);
    expect(arabicIndic.test(formatMonthLabel("2026-09"))).toBe(false);
    expect(arabicIndic.test(formatLocalDateTime("2026-08-23T22:30:00.000Z") ?? "")).toBe(false);
  });

  it("السنة بأربع منازل دائمًا — 31/12/2026 لا 31/12/26", () => {
    const rendered = formatLocalDate("2026-12-31") ?? "";
    expect(rendered.endsWith("2026")).toBe(true);
    expect(rendered.split("/")).toHaveLength(3);
    expect(rendered.split("/").map(part => part.length)).toEqual([2, 2, 4]);
  });
});
