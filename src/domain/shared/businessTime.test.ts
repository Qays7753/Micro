/**
 * مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282، البند 4): الوقت المكتوب
 * بتوقيت عمّان داخل نواة وقت الأعمال — نافذة رسالة المستخدمين تُدخل
 * `YYYY-MM-DDTHH:mm` من حقل الهاتف. ما يُثبت:
 *  - التحويل يقرأ إزاحة عمّان من Intl لا يفترضها: 14:30 بعمّان = 11:30Z.
 *  - الذهاب والعودة متطابقان لأي لحظة صالحة.
 *  - اليوم غير الموجود (30 فبراير) والساعة المستحيلة (24:00) والصيغة
 *    الغريبة كلها null — لا قيمة مفترضة ولا دوران صامت إلى شهر آخر.
 */
import { describe, expect, it } from "vitest";
import { ammanWallTimeOrNull, ammanWallTimeToEpochMs } from "./businessTime.js";

describe("وقت عمّان المكتوب — مركز التحكم (البند 4)", () => {
  it("14:30 بعمّان هي 11:30 بالتوقيت العالمي (عمّان UTC+3 بلا توقيت صيفي)", () => {
    expect(ammanWallTimeToEpochMs("2027-01-02T14:30")).toBe(Date.parse("2027-01-02T11:30:00.000Z"));
    expect(ammanWallTimeToEpochMs("2027-01-02T00:05")).toBe(Date.parse("2027-01-01T21:05:00.000Z"));
  });

  it("العودة من اللحظة إلى النص تعطي الصيغة نفسها", () => {
    expect(ammanWallTimeOrNull(Date.parse("2027-01-02T11:30:00.000Z"))).toBe("2027-01-02T14:30");
    /* الإزاحة تُقرأ لا تُفترض: عمّان كانت UTC+2 عام 1970 (ثم صارت +3) —
     * اللحظة نفسها تُعرض بساعتين لا بثلاث، كما يقول تقويم المنطقة. */
    expect(ammanWallTimeOrNull(0)).toBe("1970-01-01T02:00");
    expect(ammanWallTimeOrNull(ammanWallTimeToEpochMs("2027-06-15T23:59")!)).toBe("2027-06-15T23:59");
  });

  it("غير الصالح يعود null بلا افتراض ولا دوران", () => {
    expect(ammanWallTimeToEpochMs("2027-02-30T10:00")).toBeNull();
    expect(ammanWallTimeToEpochMs("2027-01-02T24:00")).toBeNull();
    expect(ammanWallTimeToEpochMs("2027-01-02T14:60")).toBeNull();
    expect(ammanWallTimeToEpochMs("2027-13-01T10:00")).toBeNull();
    expect(ammanWallTimeToEpochMs("02/01/2027 14:30")).toBeNull();
    expect(ammanWallTimeToEpochMs("")).toBeNull();
    expect(ammanWallTimeOrNull(Number.NaN)).toBeNull();
    expect(ammanWallTimeOrNull(1.5)).toBeNull();
  });
});
