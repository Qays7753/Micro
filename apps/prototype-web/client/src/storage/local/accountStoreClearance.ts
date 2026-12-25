/**
 * المرحلة 1 (خ2 — أمر المالك 25/12/2026): مسح مخازن الحساب من قاعدة
 * IndexedDB بأسمائها حصراً — لا مسح للقاعدة كاملة أبداً (الأمر الصريح).
 *
 * التصنيف الموثق (يُذكر كاملاً في تقرير الأمر):
 *  - تُمسح (نسخ بيانات حساب محفوظة على الخادم — «الأسماء»): activity-profile
 *    (اسم النشاط — نظيره مساحة العمل على الخادم) وowner-profile (اسم المالك
 *    وبريده — نظيره هوية الشبكة على الخادم).
 *  - لا تُمسح هنا: cost-estimates (أداة «احسب التكلفة» — لا نسخة لها على
 *    الخادم بقرار المالك)، local-preferences وform-drafts وask-history
 *    وlocal-security وrestore-protection وcommand-receipts — مخازن تطبيق
 *    وأدوات لا تنسخ إلى الخادم (غير الواضح منها لا يُمسح ويُذكر في التقرير).
 *
 * المالية والطلبات: لا مخازن محلية لها أصلاً بعد جرد حذف المرحلة ٦ (D-1 —
 * التخزين المحلي لم يعد مصدر بيانات ماليًا) — تُقرأ من الخادم مباشرة ولا
 * نسخة منها على الهاتف. وعامل الخدمة (sw-push.js) لا يحفظ أي بيانات (عرض
 * الإشعارات وحده) — لا رسالة مسح له.
 */
import { connection } from "./indexedDbLifecycle";
import { ownerProfileStore, profileStore } from "./indexedDbStores";

/** المخازن المحلية التي تحمل نسخاً لبيانات حساب محفوظة على الخادم. */
export const SERVER_BACKED_ACCOUNT_STORES: readonly string[] = [profileStore, ownerProfileStore];

export interface AccountStoresClearanceOutcome {
  ok: boolean;
  /** أسماء المخازن التي مُسحت فعلاً (فارغة عند الفشل). */
  cleared: string[];
}

/**
 * مسح مخازن الحساب بأسمائها في معاملة واحدة — باب التخزين الوحيد لهذا
 * الغرض؛ لا يمس أي مخزن آخر ولا قاعدة البيانات نفسها.
 */
export async function clearServerBackedAccountStores(): Promise<AccountStoresClearanceOutcome> {
  try {
    const database = await connection();
    const cleared = await new Promise<string[]>((resolve, reject) => {
      const transaction = database.transaction([...SERVER_BACKED_ACCOUNT_STORES], "readwrite");
      transaction.oncomplete = () => resolve([...SERVER_BACKED_ACCOUNT_STORES]);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
      for (const storeName of SERVER_BACKED_ACCOUNT_STORES) {
        transaction.objectStore(storeName).clear();
      }
    });
    return { ok: true, cleared };
  } catch {
    /* الفشل صادق: لا نتيجة مزيفة — المنادي يعرف أن المسح لم يتم. */
    return { ok: false, cleared: [] };
  }
}
