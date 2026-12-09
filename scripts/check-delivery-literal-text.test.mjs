/**
 * 4ج (الجزء 15 «النصوص» البند الأول — خطة التسليم الجزء 4ج): اختبارات
 * حارس النص الحرفي لأسطح ديليفري v2 `scripts/check-delivery-literal-text.mjs`
 * — حتمية بلا شبكة ولا نوم. العينات تُبنى في مجلدات مؤقتة تحاكي بنية
 * المستودع (صفحات/مكوّنات/تطبيق ديليفري) وتُمسح بعدها — نمط اختبارات
 * حارس مانج نفسه (M1.8 — check-manage-literal-text.test.mjs).
 *
 * يغطي: الاصطياد على نص عربي حرفي (سلسلة وجِسِكس وقطعة قالب نصي) داخل
 * الأسطح الثلاثة، إعفاء الكتالوج strings/ar.ts وحده، استثناء القائمة
 * المغلقة للمحافظات الـ12 في موضع إعلانها الوحيد deliveryDriverV2Service.ts
 * (وبقسوة الخروج عنه: نفس القيم في أي ملف آخر أو أي حرفية عربية أخرى
 * في ملف الإعلان نفسه تفشل)، استثناء فاصلة القوائم «،» الترقيمية وحدها،
 * ملفات الاختبارات والتعليقات خارج الرسم، حدود النطاق (ملف خارج ديليفري
 * لا يُفحص)، وفحص دخاني على المستودع الحي (أخضر على الشجرة الحالية بعد
 * مسح الحرفيات الـ48 في الجزء 15).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { checkDeliveryLiteralText } from "./check-delivery-literal-text.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "micro-delivery-literal-"));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

describe("4ج (الجزء 15 «النصوص»/0.4) — check-delivery-literal-text", () => {
  it("flags an Arabic string literal inside client/src/pages/delivery/**", () => {
    const root = makeTempDir();
    write(root, "apps/prototype-web/client/src/pages/delivery/Now.tsx", 'export const label = "الكمية";\n');
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(
      result.violations.some(
        v => v.rule === "literal-arabic-text" && v.key.includes("pages/delivery/Now.tsx"),
      ),
    ).toBe(true);
  });

  it("flags Arabic JSX text inside client/src/components/delivery/**", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/components/delivery/Card.tsx",
      "export const Card = () => <span>مجموع الطلبات</span>;\n",
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(result.violations.some(v => v.key.includes("components/delivery/Card.tsx"))).toBe(true);
  });

  it("flags Arabic template-literal text inside client/src/application/delivery/** (outside the catalog)", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/application/delivery/someClient.ts",
      "export const msg = `حدث خطأ`;\n",
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(result.violations.some(v => v.key.includes("application/delivery/someClient.ts"))).toBe(true);
  });

  it('flags an Arabic string-literal property accessor (p["التغيير"]-style) on the surfaces', () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/application/delivery/rules.ts",
      'export const v = (p: { [k: string]: unknown }) => String(p["التغيير"] ?? "");\n',
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(
      result.violations.some(
        v => v.key.includes("application/delivery/rules.ts") && v.key.includes("التغيير"),
      ),
    ).toBe(true);
  });

  it("exempts strings/ar.ts — the catalog is the one Arabic source (الجزء 15/0.4)", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/application/delivery/strings/ar.ts",
      'export const DL: Record<string, string> = { "g03.unread": "غير مقروء" };\n',
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("exempts the closed governorate list (ملحق م.2) at its one declaration site — and only there", () => {
    const root = makeTempDir();
    const declaration = [
      "export const DELIVERY_GOVERNORATES = [",
      '  "عمان",',
      '  "إربد",',
      '  "الزرقاء",',
      '  "البلقاء",',
      '  "المفرق",',
      '  "العقبة",',
      '  "جرش",',
      '  "عجلون",',
      '  "مادبا",',
      '  "الكرك",',
      '  "الطفيلة",',
      '  "معان",',
      "] as const;",
      "",
    ].join("\n");
    write(root, "apps/prototype-web/client/src/application/delivery/deliveryDriverV2Service.ts", declaration);
    const clean = checkDeliveryLiteralText(root);
    expect(clean.ok).toBe(true);
    expect(clean.violations).toEqual([]);
  });

  it("flags the governorate values duplicated in any other file — the declaration site is the only source (م.2)", () => {
    const root = makeTempDir();
    write(root, "apps/prototype-web/client/src/pages/delivery/Form.tsx", 'const GOVS = ["عمان", "إربد"];\n');
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(result.violations.length >= 2).toBe(true);
    expect(result.violations.every(v => v.key.includes("pages/delivery/Form.tsx"))).toBe(true);
  });

  it("flags any other Arabic literal inside the declaration file itself — the exemption is exactly the 12 values", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/application/delivery/deliveryDriverV2Service.ts",
      'export const GOVS = ["عمان"];\nexport const label = "أي محافظة";\n',
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(false);
    expect(result.violations.some(v => v.key.includes("أي محافظة"))).toBe(true);
  });

  it("exempts the Arabic list comma «،» alone or with a space — punctuation joins data values, not UI text", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/components/delivery/List.tsx",
      'export const joined = ["a", "b"].join("، ");\nexport const solo = items.join("،");\n',
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("does not flag English developer-facing text, Arabic comments, or test files inside the roots", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/application/delivery/strings/index.ts",
      "/* التعليق العربي ليس حرفية نصية — خارج الرسم بالـAST */\nexport function t(key: string): string {\n  throw new Error(`Unknown delivery string key: ${key}`);\n}\n",
    );
    write(
      root,
      "apps/prototype-web/client/src/pages/delivery/some.dom.test.tsx",
      'const expected = "الكمية";\n',
    );
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("does not scan files outside the delivery surfaces", () => {
    const root = makeTempDir();
    write(
      root,
      "apps/prototype-web/client/src/pages/manage/OtherPage.tsx",
      'export const label = "الكمية";\n',
    );
    write(root, "apps/prototype-web/client/src/application/other/home.ts", 'export const label = "السعر";\n');
    write(root, "src/domain/market.ts", 'export const JORDAN_GOVERNORATES = ["عمان"];\n');
    const result = checkDeliveryLiteralText(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("live repo smoke: green on the current tree (48 literals cleared via the catalog in 4ج)", () => {
    const result = checkDeliveryLiteralText(REPO_ROOT);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.stats.catalogExempt).toBe(true);
    expect(result.stats.scannedFiles).toBeGreaterThan(0);
  });
});
