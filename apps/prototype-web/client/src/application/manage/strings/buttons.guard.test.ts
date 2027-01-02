/**
 * أمر أساس القالب (البند 7): لا «تأكيد» زراً رئيسياً في مانج — «حفظ»
 * للتسجيل واسم الفعل للقرار. حارس مصدري: أي صفحة مانج تستعمل a.confirm
 * تُفشله، إلا نوافذ السؤال (إيقاف موعد، أرشفة) حيث «تأكيد» جواب على سؤال
 * لا زر حفظ نموذج.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PAGES = join(import.meta.dirname, "../../../pages/manage");

/** نوافذ سؤال داخل الصفحات — «تأكيد» فيها جواب على سؤال، لا زر حفظ. */
const DIALOG_ALLOWLIST = new Set([
  "PaymentDatesPage.tsx",
  "ProductEditorPage.tsx",
  "SavedComponentsPage.tsx",
]);

function sources(): Array<{ file: string; text: string }> {
  return readdirSync(PAGES)
    .filter(name => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
    .map(file => ({ file, text: readFileSync(join(PAGES, file), "utf8") }));
}

describe("أمر أساس القالب (7) — أزرار مانج", () => {
  it("لا صفحة مانج تجعل «تأكيد» زرها الرئيسي", () => {
    const offenders = sources()
      .filter(({ file, text }) => !DIALOG_ALLOWLIST.has(file) && /t\("a\.confirm"\)/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("النماذج المحوَّلة تستعمل القالب المشترك (سطر الأثر فوق الزر)", () => {
    const converted = [
      "OpTransferPage.tsx",
      "OpCancelSalePage.tsx",
      "OpReturnPage.tsx",
      "OpWriteOffPage.tsx",
      "OpUndoDeliveryPage.tsx",
      "OpCancelOperationPage.tsx",
    ];
    for (const file of converted) {
      const text = readFileSync(join(PAGES, file), "utf8");
      expect(text, file).toContain("ManageFormFrame");
      expect(text, file).toContain("useManageForm");
    }
  });
});
