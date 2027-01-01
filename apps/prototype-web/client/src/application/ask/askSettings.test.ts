/**
 * ح7 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): نصوص قسم
 * «المساعد الذكي» في الإعدادات حرفياً — عنوان القسم من الأمر، ونصوص
 * الذاكرة من القسم 7 في 1-TEXTS.md.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HISTORY } from "./askHistoryTexts";
import { SETTINGS } from "./askSettingsTexts";

const TEXTS = readFileSync(
  new URL("../../../../../../docs/ask/spec-2026-12-31/1-TEXTS.md", import.meta.url),
  "utf8",
);
const ORDER = readFileSync(
  new URL("../../../../../../docs/system/orders/ask-screen-2026-12-31.md", import.meta.url),
  "utf8",
);

describe("ح7 — نصوص الإعدادات والمحادثات", () => {
  it("عنوان «المساعد الذكي» و«ما يتذكّره المساعد» من الأمر والقسم 7", () => {
    expect(ORDER).toContain("قسم «المساعد الذكي» في الإعدادات");
    for (const [key, text] of [
      ["العنوان في الإعدادات", SETTINGS.memoryTitle],
      ["الشرح", SETTINGS.memoryExplanation],
      ["فارغة", SETTINGS.memoryEmpty],
    ] as const)
      expect(TEXTS, key).toContain(`| ${key} | ${text} |`);
    expect(TEXTS).toContain(`| حذف | ${SETTINGS.deleted} [${SETTINGS.undo}] |`);
  });

  it("«احذف كل المحادثات» و«حدّث الجواب» من الأمر حرفياً", () => {
    expect(SETTINGS.deleteConversations).toBe(HISTORY.deleteAll);
    expect(ORDER).toContain("«احذف كل المحادثات»");
    expect(ORDER).toContain("«حدّث الجواب»");
    expect(HISTORY.refresh).toBe("حدّث الجواب");
  });
});
