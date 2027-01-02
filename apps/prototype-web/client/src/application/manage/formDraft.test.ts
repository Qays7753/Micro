/** @vitest-environment jsdom */
/* أمر أساس القالب 2/1/2027 (البند 4): «انتهاء الجلسة: الدخول ثم العودة إلى
 * المكان نفسه، والمدخلات باقية ما دام التبويب مفتوحاً». */
import { afterEach, describe, expect, it } from "vitest";
import { clearFormDrafts, markSessionExpired, rememberFormDraft, takeFormDraft } from "./formDraft";

afterEach(() => clearFormDrafts());

describe("أمر أساس القالب — البند 4: مسودة النموذج عبر انتهاء الجلسة", () => {
  it("انتهت الجلسة بعد كتابة: المسودة تعود مرة واحدة بعد الدخول", () => {
    rememberFormDraft("/manage/op/expense", ["كهرباء", "12.000"]);
    markSessionExpired();
    expect(takeFormDraft("/manage/op/expense")?.values).toEqual(["كهرباء", "12.000"]);
    /* مرة واحدة: الضغطة الثانية لا تعيد شيئاً. */
    expect(takeFormDraft("/manage/op/expense")).toBeNull();
  });

  it("مغادرة عادية بلا انتهاء جلسة: لا شيء يُستعاد", () => {
    rememberFormDraft("/manage/op/expense", ["كهرباء", "12.000"]);
    expect(takeFormDraft("/manage/op/expense")).toBeNull();
  });

  it("المسودة لكل مسار وحده", () => {
    rememberFormDraft("/manage/op/expense", ["a"]);
    markSessionExpired();
    expect(takeFormDraft("/manage/op/transfer")).toBeNull();
    expect(takeFormDraft("/manage/op/expense")?.values).toEqual(["a"]);
  });
});
