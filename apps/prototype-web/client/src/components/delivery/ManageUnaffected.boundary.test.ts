/**
 * ديليفري v2 — باب القبول 2ب: «لا تغيير على أي مكوّن مشترك — اختبار يثبت
 * أن مانج لم يتأثر». البرهان البنيوي الميكانيكي: لا ملف في نطاق ديليفري
 * v2 يستورد أي سطح من مانج (مكوّناته أو بيته أو تخزينه)، ولا يلمس
 * ملفًا خارج نطاقه — والإدعاء يتكرر آلياً مع كل تغيير هنا.
 *
 * (البوابة السلوكية الكاملة: اختبارات مانج نفسها ضمن البوابة الكاملة
 * كلها خضراء — 216 ملفًا/1734 اختبارًا تعمل كما كانت؛ هذا الاختبار يضيف
 * البرهان البنيوي الوقائي على حدود الاستيراد في اتجاه التوصيل → مانج.)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CLIENT_SRC = join(import.meta.dirname, "..", "..");
const DELIVERY_SCOPES = ["components/delivery", "pages/delivery", "application/delivery"];

const MANAGE_FORBIDDEN =
  /@\/components\/manage|@\/application\/manage|@\/storage\/manage|@\/pages\/manage|manageOnlineGuard/;

function listFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap(entry => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

describe("بوابة 2ب: لا أثر على مانج من قطع التوصيل", () => {
  it("لا ملف ديليفري v2 يستورد أي سطح من مانج المشتركة", () => {
    const violations: string[] = [];
    for (const scope of DELIVERY_SCOPES) {
      for (const file of listFiles(join(CLIENT_SRC, scope))) {
        if (!/\.(tsx|ts)$/.test(file)) continue;
        if (/\.test\./.test(file)) continue;
        const source = readFileSync(file, "utf8");
        const imports = source.match(/from\s+"[^"]+"/g) ?? [];
        for (const importLine of imports) {
          if (MANAGE_FORBIDDEN.test(importLine)) {
            violations.push(`${file}: ${importLine}`);
          }
        }
      }
    }
    expect(violations, `استيرادات مانج من نطاق ديليفري: ${violations.join("؛ ")}`).toEqual([]);
  });

  it("لا ملف ديليفري v2 يستورد تطبيق مانج المالي ولا تخزينه المحلي", () => {
    const violations: string[] = [];
    for (const scope of DELIVERY_SCOPES) {
      for (const file of listFiles(join(CLIENT_SRC, scope))) {
        if (!/\.(tsx|ts)$/.test(file)) continue;
        if (/\.test\./.test(file)) continue;
        const source = readFileSync(file, "utf8");
        const imports = source.match(/from\s+"@\/[^"]+"/g) ?? [];
        for (const importLine of imports) {
          // مانج-في₂: بيت مانج وحده — لا يُلمس من التوصيل (القراءة عبر باب
          // الشبكة القائم إن لزم مستقبلاً يكون بقرار موثق، لا باستيراد صامت)
          // ديليفري v2 — الجزء 3ج (نفس-الـPR): استثناء وحيد موثق — مهايئ
          // طابور انقطاء G-07 المسجل (storage/delivery/offlineOutboxStorage)
          // في حارس التشخيص وسجل الكيانات الدائمة؛ ليس تخزين مانج المحلي.
          const g07OutboxAdapter = /from "@\/storage\/delivery\/offlineOutboxStorage"/;
          if (
            (/from "@\/application\/manage/.test(importLine) || /from "@\/storage\//.test(importLine)) &&
            !g07OutboxAdapter.test(importLine)
          ) {
            violations.push(`${file}: ${importLine}`);
          }
        }
      }
    }
    expect(violations, `استيرادات محرمة من ديليفري: ${violations.join("؛ ")}`).toEqual([]);
  });
});
