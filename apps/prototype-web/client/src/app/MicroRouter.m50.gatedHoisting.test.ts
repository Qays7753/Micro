/**
 * M-50 (أمر phase3-general — 27/12/2026): حارس الإرساء على مستوى الملف.
 *
 * المشكلة كانت: `component={requireSession(Page)}` داخل رسم `MicroRouter`
 * يصنع مكوّناً جديداً في كل رسم، فتُهدم الشاشة المحمية وتُبنى من جديد —
 * طلبات الرئيسية تُرسل مرتين إلى ثلاث وقد تضيع قيم نموذج مفتوح. الحل:
 * كل مكوّن محمي يُبنى مرة واحدة على مستوى الملف (`const GatedPage =
 * requireSession(Page)`) — والشيء نفسه لأي غلاف آخر يُستدعى داخل الرسم
 * (بوابة المفتاح والإحالة الإدارية القديمة).
 *
 * هذا اختبار معماري ثابت (نمط ownershipBoundaries/routeKnowledgeSync):
 * يقرأ مصدر الموجّه حيًّا ويفشل عند أي انتهاك جديد — بلا تشغيل الصفحات.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(fileURLToPath(new URL("./MicroRouter.tsx", import.meta.url)), "utf8");

/** أسطر الكود فقط — التعليقات ليست انتهاكًا مهما ذكرت من أمثلة. */
function codeLines(source: string): string[] {
  return source
    .split("\n")
    .map(line => line.trim())
    .filter(
      line => line.length > 0 && !line.startsWith("*") && !line.startsWith("//") && !line.startsWith("/*"),
    );
}

describe("M-50: الإرساء على مستوى الملف لمكوّنات الجلسة المحمية", () => {
  it("لا يظهر requireSession( داخل أي JSX (component={requireSession(...)})", () => {
    const offenders = codeLines(SOURCE).filter(
      line => line.includes("component={requireSession(") || /=>\s*requireSession\(/.test(line),
    );
    expect(
      offenders,
      "requireSession( يُستدعى داخل الرسم — انقله إلى ثابت على مستوى الملف (const GatedPage = requireSession(Page)).",
    ).toEqual([]);
  });

  it("لا يُستدعى أي غلاف مكوّنات داخل الرسم (adminLegacyRoute أو DeliveryV2GateLazyWrapped داخل component={...})", () => {
    const offenders = codeLines(SOURCE).filter(
      line =>
        (line.includes("adminLegacyRoute(") || line.includes("DeliveryV2GateLazyWrapped(")) &&
        !line.startsWith("const ") &&
        !line.startsWith("function "),
    );
    expect(offenders, "غلاف يُستدعى داخل الرسم — أرسِه بثابت على مستوى الملف.").toEqual([]);
  });

  it("الثوابت المُرساة موجودة فعلاً (لا ينجح الحارس على ملف بلا إرساء)", () => {
    const hoisted = codeLines(SOURCE).filter(line => line.startsWith("const Gated"));
    /* ش5 (أمر مركز إشعارات واحد 29/12/2026): GatedDeliveryNotificationsRoute
     * غادر مع صيرورة /v2/notifications إحالة بديلة بلا بوابة — فالحد
     * الهيكلي نزل من 75 إلى 74 بتعديل مقصود في نفس الأمر. */
    expect(hoisted.length).toBeGreaterThanOrEqual(74);
    const legacyHoisted = codeLines(SOURCE).filter(line => line.startsWith("const Legacy"));
    expect(legacyHoisted.length).toBeGreaterThanOrEqual(13);
  });
});
