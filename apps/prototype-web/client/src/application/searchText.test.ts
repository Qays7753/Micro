/**
 * أمر «البحث داخل الصفحات» (30/12/2026 — DOC-071) ش1: قاعدة المطابقة
 * الواحدة — اختبار الوحدة للعميل واختبار التوائم مع الخادم.
 *
 * القاعدة (نص الأمر): المطابقة بعد normalizeArabicText للطرفين؛ نص من أكثر
 * من كلمة: كل كلمة يجب أن توجد، بأي ترتيب؛ نص فارغ أو مسافات: كل الصفوف.
 * التعريف مشترك في ملف جذر التطبيق (searchText.ts) والملف القديم
 * (market/marketText.ts) يعيد تصديره — لا نسخة ثالثة من التطبيع.
 *
 * اختبار التوائم: الدالتان في العميل والخادم (worker/domain/marketText.ts)
 * تعيدان النتيجة نفسها على الحالات نفسها — قاعدة واحدة فعلاً في الجهتين.
 */
import { describe, expect, it } from "vitest";
import { matchesSearchText, normalizeArabicText } from "./searchText";
import { normalizeArabicText as marketNormalize } from "./market/marketText";
import {
  matchesSearchText as workerMatches,
  normalizeArabicText as workerNormalize,
} from "../../../worker/domain/marketText";

describe("أمر «البحث داخل الصفحات» ش1 — normalizeArabicText مشترك (لا نسخة ثالثة)", () => {
  it("الملف القديم يعيد تصدير التعريف المشترك نفسه (هوية الدالة)", () => {
    expect(marketNormalize).toBe(normalizeArabicText);
  });

  it("التوأم: تطبيع العميل وتطبيع الخادم متطابقان على الحالات نفسها", () => {
    const cases = ["", "أحمد", "فاطمة", "١٢", "Abdallah Ghosheh", "  خالد\tالعبد  ", "آلة إنتاجى"];
    for (const text of cases) expect(workerNormalize(text)).toBe(normalizeArabicText(text));
  });
});

describe("أمر «البحث داخل الصفحات» ش1 — matchesSearchText (قاعدة المطابقة الواحدة)", () => {
  it("نص فارغ أو مسافات: كل الصفوف", () => {
    expect(matchesSearchText("", ["أحمد"])).toBe(true);
    expect(matchesSearchText("   ", ["أحمد"])).toBe(true);
    expect(matchesSearchText(" ", [])).toBe(true);
    expect(matchesSearchText("", [null, undefined, ""])).toBe(true);
  });

  it("«احمد» يجد «أحمد» و«فاطمه» يجد «فاطمة» — التطبيع للطرفين", () => {
    expect(matchesSearchText("احمد", ["أحمد"])).toBe(true);
    expect(matchesSearchText("فاطمه", ["فاطمة"])).toBe(true);
    expect(matchesSearchText("أحمد", ["احمد"])).toBe(true);
    expect(matchesSearchText("احمد", ["خالد"])).toBe(false);
  });

  it("«١٢» يجد رقماً يحوي 12 بالأرقام العربية أو اللاتينية", () => {
    expect(matchesSearchText("١٢", ["طلب رقم 1012"])).toBe(true);
    expect(matchesSearchText("12", ["1012"])).toBe(true);
    expect(matchesSearchText("١٢", ["1013"])).toBe(false);
  });

  it("كلمتان بأي ترتيب: كل كلمة يجب أن توجد (في أي حقل من الصف)", () => {
    expect(matchesSearchText("خالد طاوله", ["خالد", "طاولة خشب"])).toBe(true);
    expect(matchesSearchText("طاوله خالد", ["خالد", "طاولة خشب"])).toBe(true);
    /* كلمة موجودة وكلمة لا توجد في أي حقل: لا مطابقة. */
    expect(matchesSearchText("خالد كرسي", ["خالد", "طاولة خشب"])).toBe(false);
    /* كل كلمة في حقل مختلف: مطابقة. */
    expect(matchesSearchText("احمد خشب", ["أحمد فاطمة", "طاولة خشب"])).toBe(true);
  });

  it("الحقل الفارغ أو المجهول لا يطابق شيئاً (المجهول ليس صفراً)", () => {
    expect(matchesSearchText("اسم", [null, undefined, ""])).toBe(false);
    expect(matchesSearchText("لا يوجد", [null])).toBe(false);
    /* والاسم اللاتيني غير حساس لحالة الحرف. */
    expect(matchesSearchText("khalda", ["Khalda"])).toBe(true);
  });

  it("التوأم: مطابقة العميل ومطابقة الخادم متطابقان على الحالات نفسها", () => {
    const cases: Array<[string, Array<string | null | undefined>]> = [
      ["", ["أحمد"]],
      ["احمد", ["أحمد", null]],
      ["فاطمه", ["فاطمة", "طاولة"]],
      ["١٢", ["طلب رقم 1012"]],
      ["خالد طاوله", ["خالد", "طاولة خشب"]],
      ["طاوله خالد", ["خالد", "طاولة خشب"]],
      ["خالد كرسي", ["خالد", "طاولة خشب"]],
      ["  ", []],
      ["Abdallah", ["Abdallah Ghosheh Street"]],
      ["لا يوجد", [null]],
    ];
    for (const [query, fields] of cases) {
      expect(workerMatches(query, fields), `worker(${query})`).toBe(matchesSearchText(query, fields));
    }
  });
});
