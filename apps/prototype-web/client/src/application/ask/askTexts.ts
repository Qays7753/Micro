/**
 * نصوص «اسأل مايكرو» التي ليست في 1-TEXTS.md ولا في الأمر — كل واحد بمصدره،
 * وتُجمع أسئلة المالك عنها في التقرير. ما له نص معتمد لا يُكتب هنا أبداً:
 * الجمل كلها من المحرّك (`composeAnswer` وأخواته).
 */

/** اسم زر «كيف حُسب؟» (نص الأمر ح2 حرفياً). */
export const HOW_COMPUTED = "كيف حُسب؟";

/** زر القسم 2: «المبالغ مخفية. [أظهر المبالغ]». */
export const SHOW_AMOUNTS = "أظهر المبالغ";

/** نص الفشل حين تتعذر الأرقام بخطأ ليس انقطاع اتصال (نص موجود في العميل: apiClient). */
export const FIGURES_FAILED = "تعذر الوصول إلى الخدمة الآن. أعد المحاولة.";

/** اسم العملية حين لا عنوان لها ولا شخص: نوعها بكلمة من معجم مايكرو، لا بمفتاحها. */
const OPERATION_KIND_NAMES: Readonly<Record<string, string>> = {
  "OP-SALE": "بيع",
  "OP-EXPENSE": "مصروف",
  "OP-COLLECT": "تحصيل",
  "OP-PAY": "سداد",
  "OP-OWNER-DEPOSIT": "إيداع",
  "OP-OWNER-WITHDRAWAL": "سحب شخصي",
  "OP-TRANSFER": "تحويل",
  "OP-PREPAYMENT": "دفعة مقدمة",
  "OP-SETUP": "رصيد افتتاحي",
  "OP-ADD-BOX": "إضافة صندوق",
  "OP-CORRECT": "تصحيح",
  "OP-CANCEL-OPERATION": "إلغاء عملية",
  "OP-RETURN": "مرتجع",
  "OP-WRITE-OFF": "شطب",
  "OP-PRICE-CORRECTION": "تصحيح سعر",
  "OP-RECONCILE": "مطابقة",
};

export function operationKindName(kind: string): string | null {
  return OPERATION_KIND_NAMES[kind] ?? null;
}

/** أنواع المصروف في مايكرو بترتيبها — مرآة `EXPENSE_CATEGORIES` في النواة؛ أسماؤها
 * من كتالوج مانج في الصفحة (العميل لا يستورد مجال مانج: R10). */
export const EXPENSE_CATEGORY_KEYS: readonly string[] = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  "wages",
  "subscriptions",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
  "sale_delivery",
];

/** اسم الصندوق كما في النصوص المعتمدة (أزرار القسم 3: [نقد] [الحساب]) — كلمة
 * واحدة لكل شيء (مرجع الرحلات 2/1/2027): «نقد» لا «الكاش». فهم الكلام المكتوب
 * لا يتغير: من يكتب «كاش» يُفهم (askCardAnswers). */
export const BOX_NAMES: Readonly<Record<string, string>> = { cash: "نقد", account: "الحساب" };

/** اسم الصندوق داخل جملة (بأل التعريف): «رصيد النقد سيصبح سالباً». */
export const BOX_NAMES_IN_TEXT: Readonly<Record<string, string>> = { cash: "النقد", account: "الحساب" };

/** أزرار معتمدة تفتح صفحة في مايكرو (النص ← المسار). */
export const BUTTON_PAGES: Readonly<Record<string, string>> = {
  "أضف الرصيد": "/manage/balances/add-prior",
  أكملها: "/manage/products",
  المنتجات: "/manage/products",
  "طابق الرصيد": "/manage/reconcile",
  "أضف موعداً": "/manage/payment-dates",
  "افتح المواعيد": "/manage/payment-dates",
  "افتح البيع": "/manage/op/sale",
  "افتح المصروف": "/manage/op/expense",
  "افتح الطلبات": "/manage/tracker",
  "افتح المطابقة": "/manage/reconcile",
  "افتح المنتجات": "/manage/products",
  "افتح السجل": "/manage/activity",
  "افتح التحويل": "/manage/op/transfer",
  "سجّل أول عملية": "/manage/op/sale",
};
