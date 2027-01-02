/**
 * مسودة المحرر على الجهاز عند الانقطاع (سوق Micro — الموجة 4، أمر
 * docs/market/orders/wave-4.md الخطوة 2؛ مواصفة S-06 «الحفظ والانقطاع»
 * والكونسبت §20): عند فقد الاتصال تُحفظ حالة المحرر (الخطوة الحالية
 * والحقول المسودة والصور التي لم تُرفع في بلاطاتها) على هذا الجهاز،
 * ويُرفع المحتوى عند عودة الاتصال (ح30) — sessionStorage مباشرة بسابقة
 * موثقة (نمط سجل مشاهدات الجلسة نفسه — الموجة 3): مسودة واحدة لكل جلسة
 * تحرير، تُمسح عند الإغلاق الناجح (نشر أو خروج بحفظ) أو عند فتح محرر
 * إعلان آخر. لا يُصدَّر المفتاح أبداً ولا يُقرأ من خارج المحرر.
 */

const STORAGE_KEY = "micro.market.editor-draft.v1";

/** بيانات الخطوة الأولى (الاسم والهاتف والنوع والموافقة) — أمر «أقسام
 * خارج نماذج المال» 2/1/2027 (ف33): ما كُتب فيها يبقى على الجهاز حتى
 * يكتمل الملف، فإغلاق الخطوة الأولى لا يضيع شيئاً. */
export interface LocalVendorProfileDraft {
  displayName: string;
  vendorType: string | null;
  termsAccepted: boolean;
}

export interface LocalEditorDraft {
  listingId: string | null;
  /* 0 = الخطوة الأولى (بيانات المورد) قبل إنشاء أي مسودة على الخادم. */
  step: 0 | 1 | 2 | 3 | 4;
  fields: Record<string, unknown>;
  pendingPhotoIds: string[];
  savedAt: number;
  profile?: LocalVendorProfileDraft;
}

export function readLocalEditorDraft(): LocalEditorDraft | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return null;
    const parsed = JSON.parse(raw) as LocalEditorDraft;
    /* سوق-63 (أمر باقي السوق): listingId قد يكون null — إعلان جديد كُتب
     * بلا اتصال لم يكن يُقبل فتضيع كتابته؛ null مسموح (string أو null). */
    if (
      typeof parsed.savedAt !== "number" ||
      (parsed.listingId !== null && typeof parsed.listingId !== "string")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalEditorDraft(draft: LocalEditorDraft): void {
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* التخزين معطل — الانقطاع يعيد المستخدم من الخادم (بلا مسودة جهاز). */
  }
}

export function eraseLocalEditorDraft(): void {
  try {
    globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* كما هي. */
  }
}
