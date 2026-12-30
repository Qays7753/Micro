/**
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت4: النصوص والتوثيق. قرار المالك
 * يلغي عبارة منع رسالة النجاح في `micro-manage-ux-final.md` (قاعدة ما بعد
 * الحفظ) ويبقي باقي السطر، والنصوص الجديدة تُضاف إلى §10 في
 * `micro-manage-spec-final.md` كما هي — وهذا الاختبار يثبت أن الوثيقتين
 * تحملان القرار حرفيًا (فشل قبل التعديل: عبارة المنع القديمة كانت في
 * السطر؛ أما صفّا §10 فأُضيفا في ت2 لأن اختبار الكتالوج يربط الكتالوج
 * بالمواصفة، وهذا الاختبار يثبتهما مع القاعدة).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const UX_PATH = fileURLToPath(
  new URL("../../../../../../docs/manage-v2/micro-manage-ux-final.md", import.meta.url),
);
const SPEC_PATH = fileURLToPath(
  new URL("../../../../../../docs/manage-v2/micro-manage-spec-final.md", import.meta.url),
);
const ux = readFileSync(UX_PATH, "utf8");
const spec = readFileSync(SPEC_PATH, "utf8");

describe("ت4 — نصوص «تم الحفظ» مع «تراجع» وتوثيقها (DOC-068)", () => {
  it("قاعدة ما بعد الحفظ في مواصفة UX تحمل الرسالة و«تراجع» ولا تحمل عبارة المنع القديمة", () => {
    const line = ux.split("\n").find(raw => raw.startsWith("- بعد الحفظ:"));
    expect(line).toBeDefined();
    expect(line).toContain("«تم الحفظ»");
    expect(line).toContain("«تراجع»");
    expect(line).toContain("«تم التسليم»");
    expect(line).toContain("«سُجّل الدفع»");
    expect(line).not.toContain("ما في رسالة نجاح");
    /* وباقي السطر يبقى كما هو: الرجوع للصفحة وتحديث الرقم فوراً. */
    expect(line).toContain("برجع للصفحة اللي فتح منها");
    expect(line).toContain("الرقم المتأثر بيتحدث فوراً");
  });

  it("النصان الجديدان في §10 من المواصفة كما هما في الكتالوج", () => {
    expect(spec).toContain("| a.saved  | تم الحفظ   |");
    expect(spec).toContain("| a.undone | تم التراجع |");
  });
});
