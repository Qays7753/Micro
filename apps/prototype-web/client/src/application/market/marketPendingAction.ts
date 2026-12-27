/**
 * الفعل المعلّق بعد الدخول (سوق Micro — الموجة 3، أمر
 * docs/market/orders/wave-3.md الخطوة 4/M-12): الزائر يضغط حفظاً أو تواصلاً
 * (اتصال/واتساب) أو بلاغاً فيرى ورقة الدخول بعنوانها الصحيح؛ يُخزَّن الفعل
 * في الجلسة قبل تحويلة الدخول (signIn بوجهة الرجوع إلى الشاشة نفسها)،
 * وعند عودة الصفحة بجلسة مسجلة يُنفَّذ الفعل نفسه ثم يُمحى. sessionStorage
 * مباشرة بنمط علامة المشاهدات نفسه (marketListingViews.ts — R11-W1A-NF-001):
 * قيمة وحيدة تُمحى بانتهاء الجلسة، بلا تصدير للبيان أبداً.
 */

const STORAGE_KEY = "micro.market.pending-action.v1";

export interface PendingMarketAction {
  listingId: string;
  action: "save" | "contact" | "report";
  channel?: "call" | "whatsapp";
}

export function readPendingAction(): PendingMarketAction | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    if (raw === null || raw === "") return null;
    const parsed = JSON.parse(raw) as PendingMarketAction;
    if (
      typeof parsed?.listingId !== "string" ||
      (parsed.action !== "save" && parsed.action !== "contact" && parsed.action !== "report") ||
      (parsed.action === "contact" && parsed.channel !== "call" && parsed.channel !== "whatsapp")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writePendingAction(action: PendingMarketAction): void {
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(action));
  } catch {
    /* التخزين معطل — بعد الدخول يعود المستخدم للصفحة بلا فعل معلّق. */
  }
}

export function dismissPendingAction(): void {
  try {
    globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  } catch {
    /* التخزين معطل — القيمة تمحى وحدها بانتهاء الجلسة. */
  }
}
