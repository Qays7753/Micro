/**
 * مق2 (أمر المالك 27/12/2026 — «حفظ البند النصي كمنتج»، DOC-055): حساب
 * سعر تعبئة محرر المنتج من زر «احفظه كمنتج» في تفاصيل الطلب، وبناء رابطه.
 *
 * القاعدة حرفياً من نص البند: السعر المعبأ = سعر الوحدة إن وُجد. وإلا،
 * إن كان البيع بنداً واحداً: السعر النهائي ÷ الكمية، فقط إذا قُسم بلا كسر
 * من الفلس. غير ذلك يبقى فارغاً. لا إنشاء تلقائي — المستخدم يراجع ثم
 * يحفظ (R-17)، والبيع القديم لا يتغير: لا سعره ولا ربحه ولا بنوده.
 *
 * عرض خالص من أرقام الخادم (قراءة التفاصيل): لا كتابة ولا حفظ هنا.
 */

/** مدخل حساب سعر التعبئة — البند والطلب كما ترجعهما قراءة تفاصيل الطلب. */
export interface SaveAsProductPrefillInput {
  /** سعر وحدة البند كما أُدخل وقت البيع — المصدر الأول للتعبئة. */
  unitPriceFils: number | null;
  /** عدد بنود الطلب كله — القسمة للبند النصي الوحيد حصراً. */
  linesCount: number;
  /** السعر النهائي للطلب — null قبل تحديده. */
  finalPriceFils: number | null;
  /** كمية البند بالملي (×1000 — R-3). */
  quantityMilli: number;
}

/**
 * سعر تعبئة «سعر البيع للوحدة» بالفلس — null يبقي الحقل فارغاً.
 *
 * بند وحيد بلا سعر وحدة: السعر النهائي ÷ الكمية، والقبول فقط عند قسمة
 * بلا كسر فلس (سعر الوحدة × الكمية يعيد السعر النهائي بالضبط) — أي كسر
 * يعني أن السعر النهائي ليس سعر وحدة مضروباً بكمية صحيحة، فلا يُخمَّن.
 */
export function saveAsProductPrefillPriceFils(input: SaveAsProductPrefillInput): number | null {
  if (input.unitPriceFils !== null) return input.unitPriceFils;
  if (input.linesCount !== 1) return null;
  if (input.finalPriceFils === null) return null;
  if (!Number.isSafeInteger(input.quantityMilli) || input.quantityMilli <= 0) return null;
  /* الكمية بالملي: إجمالي البند بالفلس-ملي = السعر النهائي × 1000، وسعر
   * الوحدة = الإجمالي ÷ الكمية بالملي — قبولاً فقط عند القسمة البلا كسر. */
  const totalMilliFils = input.finalPriceFils * 1000;
  if (!Number.isSafeInteger(totalMilliFils)) return null;
  if (totalMilliFils % input.quantityMilli !== 0) return null;
  return totalMilliFils / input.quantityMilli;
}

/**
 * رابط إنشاء المنتج المعبأ (مق2): الاسم دائماً، وسعر الوحدة بالفلس حين
 * توفر (بلا معامل حين يبقى فارغاً) — قراءة عرض عند الفتح فقط ولا تدخل
 * أي حالة محفوظة (عقد معجم معاملات الوصل EXE-016).
 */
export function saveAsProductEditorLink(name: string, unitPriceFils: number | null): string {
  const params = new URLSearchParams();
  params.set("name", name);
  if (unitPriceFils !== null) params.set("unitPrice", String(unitPriceFils));
  return `/manage/products/new?${params.toString()}`;
}
