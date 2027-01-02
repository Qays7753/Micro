/** @vitest-environment jsdom */
/**
 * أمر أساس قالب النماذج المشترك 2/1/2027 (DOC-085) — مراجعة الـDiff:
 * نتيجة «تحقّق الآن» برفض مؤكد تُعرض بروسومها كما يُعرض رفض الإرسال.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/application/network";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import { useManageForm } from "@/components/manage/useManageForm";

function refused(): ApiError {
  return new ApiError(400, {
    code: "bad_request",
    message: "رفض",
    details: { code: "E-SALE-STATE" },
  });
}

describe("useManageForm — «تحقّق الآن»", () => {
  it("فحص ينتهي برفض مؤكد: الرسالة تظهر ولا يعود الزر إلى نصه بصمت", async () => {
    /* الإرسال: ضاع الرد، ثم الفحص الأول ضاع، ثم فحص «تحقّق الآن» رُفض. */
    const send = vi
      .fn<() => Promise<{ ok: true }>>()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockRejectedValueOnce(new TypeError("network"))
      .mockRejectedValueOnce(new TypeError("network"))
      .mockRejectedValueOnce(refused());
    const onSaved = vi.fn();
    const { result } = renderHook(() =>
      useManageForm<{ ok: true }>({
        kind: "expense",
        input: () => ({ requestId: "r1", amountFils: 1000 }),
        send,
        onSaved,
      }),
    );
    await act(async () => {
      await result.current.submit();
    });
    expect(result.current.saveState.status).toBe("unconfirmed");
    expect(result.current.frame.formError).toBeNull();
    await act(async () => {
      await result.current.check();
    });
    await waitFor(() => expect(result.current.saveState.status).toBe("refused"));
    expect(result.current.frame.formError).toBe(MANAGE_STRINGS_AR["E-SALE-STATE"]);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
