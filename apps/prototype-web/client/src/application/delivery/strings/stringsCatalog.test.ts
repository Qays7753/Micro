/**
 * اختبار كتالوج dl.* (خطة التسليم 2أ بند 9) مقابل المواصفة الحرفية
 * (micro-delivery-ux-spec.md): يقرأ نطاقي §6 (G-03/G-04/G-05) و§12–§13
 * (نصوص الإشعارات والنصوص الثابتة) من ملف المواصفة الحي، يستخرج كل نص
 * «مقتبس» فيه، ويثبت أن كل نص مواصفة يقابله نص كتالوج حرفيًا («انسخ، لا
 * تبتكر» — نمط اختبار كتالوج مانج نفسه). ومعه:
 *  - مجموعة مفاتيح keys.ts = مجموعة قيم ar.ts بالضبط (لا ناقص لا زائد).
 *  - كل قيمة غير فارغة والمفاتيح فريدة.
 *  - t(key) ترمي على المجهول، وtf(key, vars) تعوّض {المتغيرات} وترمي على
 *    متغير ناقص (فشل مغلق — لا نص افتراضي ولا سقوط صامت).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DL_STRING_KEYS, DL_STRINGS_AR, t, tf } from "./index";
import type { DeliveryStringKey } from "./keys";

const SPEC_URL = new URL("../../../../../../../docs/delivery/micro-delivery-ux-spec.md", import.meta.url);
const SPEC_PATH = fileURLToPath(SPEC_URL);

/** كل نص «مقتبس» داخل نطاق نصي من المواصفة (الاقتباس بزاوية «...»). */
function extractQuotedSpecText(lines: string[]): string[] {
  const quoted: string[] = [];
  for (const line of lines) {
    if (line.trim().startsWith("#")) continue;
    const pattern = /«([^»]+)»/g;
    let match = pattern.exec(line);
    while (match !== null) {
      quoted.push(match[1]);
      match = pattern.exec(line);
    }
  }
  return quoted;
}

describe("كتالوج dl.* — البنية", () => {
  it("كل قيمة غير فارغة والمفاتيح فريدة", () => {
    const keys = [...DL_STRING_KEYS];
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(DL_STRINGS_AR[key].length).toBeGreaterThan(0);
    }
  });

  it("t() ترمي على المفتاح المجهول (فشل مغلق)", () => {
    expect(() => t("not.a.key" as DeliveryStringKey)).toThrow(/Unknown delivery string key/);
  });

  it("tf() تعوّض المتغيرات وترمي على الناقص", () => {
    expect(tf("notify.o.driver_declined", { السائق: "أبو أحمد", السبب: "بعيد" })).toBe(
      "اعتذر أبو أحمد عن طلبك: بعيد.",
    );
    expect(() => tf("notify.o.driver_declined", { السائق: "أبو أحمد" })).toThrow(
      /Unfilled delivery string variables/,
    );
    // الأرقام تُقبل كقيم
    expect(tf("notify.d.new_requests_batch", { N: 3 })).toBe("لديك 3 طلبات جديدة.");
  });
});

describe("كتالوج dl.* — 13.1 مسؤولية Micro حرفياً (شروط الإطلاق 4ج)", () => {
  /** النص المعتمد 13.1 كاقتباس نطاق (blockquote) في المواصفة نفسها — يُقارن
   * بالمفتاحين اللذين يعرضانه: d02.s8.responsibility (G-02 وخطوة 8 من
   * D-02) وresponsibility.text (نفس النص في سياق G-02). البلوك-كوت يحمل
   * علامات تنسيق ** فتُنزع قبل المقارنة الحرفية — النص الباقي يطابق
   * الكتالوج حرفياً وإلا فشل الاختبار (لا انحراف مستقبلي عن المعتمد). */
  it("نص 13.1 المعتمد يساوي مفتاحي الكتالوج حرفياً (d02.s8.responsibility وresponsibility.text)", () => {
    const spec = readFileSync(SPEC_PATH, "utf8");
    const marker = "## 13.1 مسؤولية Micro";
    const start = spec.indexOf(marker);
    expect(start).toBeGreaterThanOrEqual(0);
    const section = spec.slice(start, spec.indexOf("## 13.2", start));
    const quoteLine = section.split("\n").find(line => line.startsWith("> "));
    expect(quoteLine).toBeDefined();
    const approved = quoteLine!.replace(/^> /, "").replace(/\*\*/g, "").trim();
    expect(approved.length).toBeGreaterThan(100); // الجمل الثلاث كاملة لا مبتورة
    expect(DL_STRINGS_AR["d02.s8.responsibility"]).toBe(approved);
    expect(DL_STRINGS_AR["responsibility.text"]).toBe(approved);
  });
});

describe("كتالوج dl.* — الحرفية من المواصفة", () => {
  it("كل نص مقتبس في §12–§13 يقابله نص كتالوج (أو استثناء موثق)", () => {
    const spec = readFileSync(SPEC_PATH, "utf8");
    const lines = spec.split("\n");
    const start = lines.findIndex(line => line.startsWith("# الجزء 12: نصوص الإشعارات"));
    const end = lines.findIndex(line => line.startsWith("# الجزء 14: سجل القرارات"));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);

    const values = new Set(Object.values(DL_STRINGS_AR));
    // الاستثناءات الموثقة (نصوص §12–§13 المقتبسة التي ليست نصوص كتالوج):
    // أمثلة نثرية توضيحية (صيغة الفعل قبل/بعد في 12.1، وصيغة المبلغ)، وصفوف
    // الجداول متغيرة الخيارات «س / ص» (يخزنها الكتالوج بمتغير {التغيير}
    // أو {الموضوع} تعبئة من الخادم)، وإحالات عابرة على أسماء خطوات/أوراق
    // وحالات، وقيم أمثلة جدول متغيرات 13.4، وإحالات أماكن («اسأل عن»،
    // «مبالغ لديك» = أسماء مواضع في D-06/D-11). كل إضافة كتالوج جديدة
    // تُظهر أي نص من هذه القائمة صار نصًا حقيقيًا فيجب نقله للكتالوج.
    const documented = new Set([
      "أكّد {السائق} الحجز",
      "{السائق} أكّد الحجز",
      "{المبلغ} د",
      "اقترح {السائق} تغيير {السعر / الموعد / السعر والموعد}.",
      "اقترح {المشروع} تغيير {السعر / الموعد}.",
      "استلمت",
      "لم يحضر",
      "وصل الغرض",
      "اعتراض على {لم يحضر / تقييم} في الحجز {رقم_الحجز}",
      "مكتمل",
      "20931",
      "1042",
      "08/12/2026",
      "بكرا",
      "يوم 08/12/2026",
      "بين 10:00 ص و1:00 م",
      "خلال اليوم",
      "أي وقت في اليوم",
      "دينار",
      "3.5 دينار",
      "20931، 20944",
      "اسأل عن",
      "مبالغ لديك",
    ]);
    const notCatalog: string[] = [];
    for (const text of extractQuotedSpecText(lines.slice(start, end))) {
      if (!values.has(text) && !documented.has(text)) notCatalog.push(text);
    }
    expect(notCatalog).toEqual([]);
  });

  it("كل نص شاشة مقتبس في §6 (G-03..G-05) يقابله نص كتالوج أو استثناء موثق", () => {
    const spec = readFileSync(SPEC_PATH, "utf8");
    const lines = spec.split("\n");
    const start = lines.findIndex(line => line.startsWith("## G-03: الإشعارات"));
    const end = lines.findIndex(line => line.startsWith("## G-06: بلّغ الإدارة"));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);

    const values = new Set(Object.values(DL_STRINGS_AR));
    const documented = new Set([
      // عبارات شرح داخلية وأسماء مكونات مكتبة ليست نصوص كتالوج
      "اسم الواجهة",
      "سائق",
      "الإدارة",
      "إدارة التوصيل",
      "الواجهة",
      "المستخدم، والمشروع، والوقت، ونسخة النص",
      "متابعة",
      "لدي مشروع",
      "أدير مشروعي، وأحجز توصيلاً لطلباتي.",
      "أوصّل طلبات لأصحاب المشاريع.",
      "الاثنان",
      "لدي مشروع، وأعمل سائقاً أيضاً.",
      "✓",
    ]);
    const notCatalog: string[] = [];
    for (const text of extractQuotedSpecText(lines.slice(start, end))) {
      if (!values.has(text) && !documented.has(text)) notCatalog.push(text);
    }
    expect(notCatalog).toEqual([]);
  });
});
