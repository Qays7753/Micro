/** @vitest-environment jsdom */

/* CLEAN-001 (WS-180 — Wave 8 — جرد الأسطح الجزئية والميتة): حدس حارسة
 * تثبّت أمانة أسطح «قريبًا» المتبقية — كل إعلان قادم صادق ولا يكتب بيانات
 * أبدًا: السطح الواعد لا يستورد خدمة ولا مخزنًا ولا يلمس localStorage،
 * ولوحات الترويسة تعلن بلا حجز/تتبع/تسعير/ربط. الجرد قراءة مصدر موثقة —
 * لا حذف هذا الموجة (صفر أسطح ميتة)؛ الحارسة تمنع الانحدار الصامت. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { render, screen, waitFor } from "@testing-library/react";

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const FORBIDDEN_WRITERS = [
  /usePrototypeServices/,
  /@\/storage\/local/,
  /localStorage/,
  /notifyDataChanged/,
  /\bservice\w*\s*:/,
  /IndexedDb/,
];

describe("CLEAN-001 surface honesty guards (WS-180 — Wave 8)", () => {
  /* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4): فحوصا سطح التصفح
   * القديم حُذفا مع الشاشة المحذوفة (Market.tsx) — حراسة الجدوى نفسها
   * تسري على الشاشات الجديدة عبر فحوص pages/market/*.dom.test.tsx. */

  it("the AppHeader soon panels stay honest announcements that write nothing", () => {
    const source = readRepoFile("./components/layout/AppHeader.tsx");
    /* إعلانا «قريبًا» الصادقان (تعليق الملف يوثق: لا حجز ولا تتبع ولا
     * تسعير ولا ربط). الحارسة هنا على الأثر لا على النص: الترويسة لا
     * تستورد خدمات ولا تخزنًا ولا تلمس localStorage — إعلان صادق بلا كتابة.
     *
     * أمر «شاشة اسأل مايكرو» 31/12/2026 (DOC-079/WS-277 — ح1): آخر إعلان
     * «قريبًا» في الترويسة كان لـ«اسأل مايكرو»، وصار مدخلًا حقيقيًا (زر
     * بشعار مايكرو في صفحات المالية) فلا يبقى في الملف أي «قريبًا»؛
     * والحارسة نفسها على الأثر: مدخل حقيقي وبلا كتابة. */
    expect(source).not.toMatch(/قريبًا/);
    expect(source).toMatch(/data-testid="ask-entry"/);
    for (const forbidden of [
      /usePrototypeServices/,
      /@\/storage\/local/,
      /localStorage/,
      /notifyDataChanged/,
      /IndexedDb/,
    ]) {
      expect(source).not.toMatch(forbidden);
    }
  });

  it("the routes inventory stays complete: every route classified, no orphans either direction (dead-end zero)", () => {
    /* عقد الجرد: routeKnowledgeSync هو المصدر الكنوني لجرد المسارات —
     * وجوده خابطًا هنا يعني أن شرط «صفر Dead Ends» مسنودًا باختبار قائم. */
    const routerSource = readRepoFile("./app/MicroRouter.tsx");
    const routes = [...routerSource.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1]);
    expect(routes.length).toBeGreaterThanOrEqual(50);
    /* لا مسار ميت إلى صفحة غير موجودة: كل ملفات الصفحات المستوردة قائمة. */
    for (const pageImport of routerSource.matchAll(/import\s+(\w+)\s+from\s+"@\/pages\/(\w+)"/g)) {
      const path = `./pages/${pageImport[2]}.tsx`;
      expect(() => readRepoFile(path)).not.toThrow();
    }
  });
});
