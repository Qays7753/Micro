/**
 * G3 (أمر المالك — الدفعة الأخيرة): اختبار واحد يقارن كل رقم منسوخ
 * بالواجهة بقيمته في `src/domain/manage/config.ts` — إذا غيّر أحد الثابتين
 * (النسخة العميلية أو قيمة config) ونسي الآخر فشل هذا الاختبار.
 *
 * البديل المعتمد بأمر المالك (قراءة نصية للطرفين): حارس module-boundaries
 * (R10/§14.3 — صفر استيراد عميل→مانج) يمنع ملفات client/src من استيراد
 * مجال مانج، فلا يمكن لاختبار عميل أن يستورد الطرفين معًا؛ هنا (بجذر
 * المستودع) تُستورد قيم config مباشرة وتُقرأ النسخ العميلية **كنص خام**
 * ويُستخرج الرقم منها بتعبيرات حرفية — بلا استيراد من الطرف الآخر وبلا
 * أي مساس بالحارس.
 *
 * عتبات العمر R-19: **لا قيمة مقابلة لها في config.ts** — ترويسة config.ts
 * نفسها توثّق (بحدود F3) أن مرايا العرض (MANAGE_FILS_PER_JOD وعتبات R-19)
 * مرايا حرفية لا تُقرأ من الملف لأن R10 يمنع العميل من استيراده، وثابتٌ
 * بلا قارئ دوميني كودٌ ميت يرفضه knip؛ سُجّل ذلك بقسم 17 من تقرير التدقيق.
 * عتبات R-19 مثبّتة سلوكيًا بكل صناديقها الحرفية في
 * apps/prototype-web/client/src/application/manage/presentation/managePresentation.unit.test.ts:78
 * (اليوم/يوم/يومين/3–10 أيام/11–13/14–55 أسابيع/≥56 أشهر).
 */
import { describe, expect, it } from "vitest";
import { FILS_PER_JOD, MANAGE_QUANTITY_MILLI_PER_UNIT } from "../../src/domain/manage/config.js";

/* النسخ العميلية الثلاث: مدخل المال (المرآة والمنازل) ومحرر الطلب (خطوة الكمية) —
 * نص خام بنمط قراءة specVersion.test.ts نفسه (import.meta.glob raw). */
const moneyInputSources: Record<string, string> = import.meta.glob(
  "../../apps/prototype-web/client/src/application/manage/presentation/moneyInput.ts",
  { query: "?raw", import: "default", eager: true },
);
const opSaleSources: Record<string, string> = import.meta.glob(
  "../../apps/prototype-web/client/src/pages/manage/OpSalePage.tsx",
  { query: "?raw", import: "default", eager: true },
);
const moneyInput = Object.values(moneyInputSources)[0] ?? "";
const opSalePage = Object.values(opSaleSources)[0] ?? "";

/** استخراج ثابت عدد مصدَّر من نص ملف (بلا استيراد — الطرف الآخر محروس). */
function exportedNumberOf(text: string, name: string): number {
  const match = new RegExp(`export const ${name} = ([0-9_]+);`).exec(text);
  expect(match, `الثابت «${name}» موجود كتعريف مصدَّر`).toBeTruthy();
  return Number(match![1]!.replace(/_/g, ""));
}

/** كل أرقام مجموعة من نص خام (لحرفيات النسخة العميلية). */
function intsOf(text: string, pattern: RegExp): number[] {
  return [...text.matchAll(pattern)].map(match => Number(match[1]));
}

describe("G3 — الأرقام المنسوخة بالواجهة تطابق قيمها في config.ts", () => {
  it("مرآة الفلس (R-1) وخطوة الكمية (R-3) والمنازل الثلاث (مشتقة من R-1) — كل نسخة بقيمتها", () => {
    /* ١. مرآة الفلس العميلية: MANAGE_FILS_PER_JOD (moneyInput.ts) = FILS_PER_JOD (R-1). */
    expect(exportedNumberOf(moneyInput, "MANAGE_FILS_PER_JOD")).toBe(FILS_PER_JOD);

    /* ٢. خطوة الكمية بأزرار ± بمحرر الطلب P-60/P-62: كل حرفيات الخطوة بالملي
     *    (الزيادة والنقصان وعتبتا قفل النقصان عند وحدة واحدة) =
     *    MANAGE_QUANTITY_MILLI_PER_UNIT (R-3). */
    const stepDown = intsOf(opSalePage, /jodInputText\(milli - (\d+)\)/g);
    const stepUp = intsOf(opSalePage, /jodInputText\(milli \+ (\d+)\)/g);
    const stepFloor = intsOf(opSalePage, /milli <= (\d+)\) return;/g);
    const disabledFloor = intsOf(opSalePage, /parseQuantityToMilli\(line\.quantityText\)! <= (\d+)/g);
    expect(stepDown.length, "حرفية خطوة النقصان موجودة").toBeGreaterThanOrEqual(1);
    expect(stepUp.length, "حرفية خطوة الزيادة موجودة").toBeGreaterThanOrEqual(1);
    expect(stepFloor.length, "حرفية عتبة قفل النقصان (الشرط) موجودة").toBeGreaterThanOrEqual(1);
    expect(disabledFloor.length, "حرفية عتبة قفل النقصان (التعطيل) موجودة").toBeGreaterThanOrEqual(1);
    for (const literal of [...stepDown, ...stepUp, ...stepFloor, ...disabledFloor]) {
      expect(literal).toBe(MANAGE_QUANTITY_MILLI_PER_UNIT);
    }

    /* ٣. المنازل الثلاث لمدخلات المال: مشتقة من FILS_PER_JOD نفسه (1000 = ١٠³
     *    → ٣ منازل) — كل حرفيات عدد المنازل بمدخل المال العميلي بهذه القيمة
     *    وحدها: تعبئة الكسر (padStart) وقطعه (slice) ونمط كسر الإدخال «\.\d{1,3}». */
    const decimals = String(FILS_PER_JOD).length - 1;
    expect(decimals).toBe(3);
    const pad = intsOf(moneyInput, /padStart\((\d+), "0"\)/g);
    const slice = intsOf(moneyInput, /slice\(0, (\d+)\)/g);
    const fractionPattern = intsOf(moneyInput, /\\\.\\d\{1,(\d+)\}/g);
    expect(pad.length, "حرفية تعبئة الكسر موجودة").toBeGreaterThanOrEqual(1);
    expect(slice.length, "حرفية قطع الكسر موجودة").toBeGreaterThanOrEqual(1);
    expect(fractionPattern.length, "حرفية نمط كسر الإدخال موجودة").toBeGreaterThanOrEqual(1);
    for (const literal of [...pad, ...slice, ...fractionPattern]) {
      expect(literal).toBe(decimals);
    }
  });
});
