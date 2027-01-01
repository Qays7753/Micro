/* M1.3 (حدود النطاق / IMPACT S3 — 2026-11-26) ثم أمر «شاشة اسأل مايكرو»
 * 31/12/2026 (DOC-079/WS-277 — القرار D-044): مسح مصدر سطح «اسأل».
 *
 * القاعدة القديمة كانت: لا إشارة إلى بطاقة المسودة ولا إلى بنّاء الحدث المالي
 * في الصفحة ولا في components/ask. والقاعدة الجديدة (ح4 من الأمر): بطاقة
 * التسجيل موجودة، ولا كتابة مالية إلا من زر «تأكيد»؛ فمسح المصدر يثبت الآن
 * فصل الشكل عن العمل الذي يجعل الاستبدال بمكونات المكتبة ممكناً:
 *  - المكوّات (components/ask/**) بلا شبكة ولا تخزين ولا دوال حفظ: لا fetch
 *    ولا localStorage/sessionStorage ولا @/storage ولا saveManageRecord.
 *  - الصفحة (pages/AskMicro.tsx) جذر تركيب فقط: بلا fetch ولا تخزين مباشر.
 * الدخان السلوكي المقابل (لا كتابة بلا «تأكيد») في الملف الملاصق
 * AskMicro.noFinancialDraft.dom.test.tsx. */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ASK_SCAN_ROOT = fileURLToPath(new URL("./components/ask/", import.meta.url));
const PAGE = "pages/AskMicro.tsx";

function askComponentSources(): { file: string; source: string }[] {
  if (!existsSync(ASK_SCAN_ROOT)) return [];
  const sources: { file: string; source: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (/\.ts|\.tsx$/.test(entry.name) && !/\.test\./.test(entry.name)) {
        sources.push({ file: child, source: readFileSync(child, "utf8") });
      }
    }
  };
  walk(ASK_SCAN_ROOT);
  return sources;
}

describe("فصل الشكل عن العمل في «اسأل مايكرو» (أمر 31/12/2026 ح3/ح4)", () => {
  it("المكونات بلا شبكة ولا تخزين ولا دوال حفظ", () => {
    const sources = askComponentSources();
    expect(sources.length).toBeGreaterThan(0);
    const tokens = [
      "fetch(",
      "localStorage",
      "sessionStorage",
      "@/storage/",
      "saveManageRecord",
      "undoSaleSave",
      "cancelOperation",
      "/api/",
    ];
    const offenders = sources
      .flatMap(({ file, source }) =>
        tokens.filter(token => source.includes(token)).map(token => `${file}: ${token}`),
      )
      .sort();
    expect(offenders).toEqual([]);
  });

  it("الصفحة جذر تركيب: بلا شبكة مباشرة ولا تخزين مباشر (المرور عبر application/ask)", () => {
    const pageSource = readFileSync(fileURLToPath(new URL(`./${PAGE}`, import.meta.url)), "utf8");
    expect(pageSource).toContain('from "@/application/ask"');
    const tokens = ["fetch(", "localStorage", "sessionStorage", "@/storage/"];
    expect(tokens.filter(token => pageSource.includes(token))).toEqual([]);
  });
});
