/**
 * F2 (§14.4 — قواعد التوسع): تثبيت تطابق ثابت إصدار المواصفة بالدومين
 * مع رأس الملف الملزم نفسه — الإصدار يُقرأ حرفيًا من رأس
 * `docs/manage-v2/micro-manage-spec-final.md` عند كل تشغيل، فأي ترقية
 * للملف بلا تحديث الثابت (أو تحديث الثابت بلا ترقية الملف) تُفشل
 * البوابة هنا قبل أن تصل أي وثيقة أو كود آخر.
 */
import { describe, expect, it } from "vitest";
import { MANAGE_SPEC_VERSION } from "../../src/domain/manage/index.js";

const specSources: Record<string, string> = import.meta.glob(
  "../../docs/manage-v2/micro-manage-spec-final.md",
  { query: "?raw", import: "default", eager: true },
);
const specText = Object.values(specSources)[0] ?? "";

describe("§14.4 — ثابت إصدار المواصفة (MANAGE_SPEC_VERSION)", () => {
  it("قيمته الحرفية المسجَّلة بالدومين هي 1.1", () => {
    expect(MANAGE_SPEC_VERSION).toBe("1.1");
  });

  it("يطابق رأس micro-manage-spec-final.md حرفيًا («**Version 1.1 — approved…»)", () => {
    const header = specText.match(/\*\*Version\s+([0-9][0-9.]*)\s+—/);
    expect(header, "سطر الإصدار «**Version … — approved…**» موجود برأس المواصفة").toBeTruthy();
    expect(header?.[1]).toBe(MANAGE_SPEC_VERSION);
  });
});
