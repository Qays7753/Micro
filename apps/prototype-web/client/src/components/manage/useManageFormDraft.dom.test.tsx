/** @vitest-environment jsdom */
/**
 * أمر أساس القالب 2/1/2027 (البند 4 — الحالة الخاصة «انتهاء الجلسة»):
 * مسودة النموذج في الذاكرة — تُودع عند الفك وتُستعاد مرة واحدة بعد الدخول
 * مجدداً إن كان سبب الفك انتهاء الجلسة؛ والمغادرة العادية لا تستعيد شيئاً.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearFormDrafts, markSessionExpired } from "@/application/manage/formDraft";
import { useManageFormDraft } from "@/components/manage/useManageFormDraft";

beforeEach(() => clearFormDrafts());
afterEach(() => clearFormDrafts());

describe("useManageFormDraft — مسودة النموذج بعد انتهاء الجلسة", () => {
  it("بعد انتهاء الجلسة: ما كُتب في النموذج يُستعاد مرة واحدة عند تركيبه من جديد", () => {
    const first = renderHook(() => useManageFormDraft("op/expense", ["كهرباء", "12.500"], () => undefined));
    first.unmount();
    markSessionExpired();
    const restored: Array<readonly unknown[]> = [];
    const second = renderHook(() =>
      useManageFormDraft("op/expense", ["", ""], values => restored.push(values)),
    );
    expect(restored).toEqual([["كهرباء", "12.500"]]);
    /* مرة واحدة: تركيب ثالث بعد الاستعادة لا يجد مسودة. */
    second.unmount();
    const third = renderHook(() =>
      useManageFormDraft("op/expense", ["", ""], values => restored.push(values)),
    );
    expect(restored).toEqual([["كهرباء", "12.500"]]);
    third.unmount();
  });

  it("المغادرة العادية: لا استعادة — المسودة القديمة تُرمى", () => {
    const first = renderHook(() => useManageFormDraft("op/expense", ["كهرباء", "12.500"], () => undefined));
    first.unmount();
    const restored: Array<readonly unknown[]> = [];
    const second = renderHook(() =>
      useManageFormDraft("op/expense", ["", ""], values => restored.push(values)),
    );
    expect(restored).toEqual([]);
    second.unmount();
  });

  it("نموذج بلا مفتاح مسودة (null) لا يودع شيئاً ولا يستعيد", () => {
    const first = renderHook(() => useManageFormDraft(null, ["a"], () => undefined));
    act(() => {
      first.rerender();
    });
    first.unmount();
    markSessionExpired();
    const restored: Array<readonly unknown[]> = [];
    const second = renderHook(() =>
      useManageFormDraft("op/expense", ["", ""], values => restored.push(values)),
    );
    expect(restored).toEqual([]);
    second.unmount();
  });

  it("آخر قيمة مكتوبة هي ما يُودع، لا قيمة التركيب الأول", () => {
    const first = renderHook(({ text }) => useManageFormDraft("op/expense", [text], () => undefined), {
      initialProps: { text: "1" },
    });
    first.rerender({ text: "2" });
    first.unmount();
    markSessionExpired();
    const restored: Array<readonly unknown[]> = [];
    const second = renderHook(() => useManageFormDraft("op/expense", [""], values => restored.push(values)));
    expect(restored).toEqual([["2"]]);
    second.unmount();
  });
});
