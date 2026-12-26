/**
 * المرحلة 1 (خ2 — أمر المالك 25/12/2026): تنظيف نسخ بيانات الحساب من
 * الهاتف عند الخروج الناجح — الخدمة التطبيقية الوحيدة التي تُستدعى بعده.
 *
 * القاعدة (قرار المالك 25/12/2026): تُمسح نسخ بيانات الحساب المحفوظة على
 * الخادم فقط (طابور خطوات السائق الأربع + «الأسماء» في مخزني المالك
 * والنشاط)، وتبقى محفوظات الأدوات التي لا نسخة لها على الخادم («احسب
 * التكلفة» و«اسأل مايكرو» وما يشبهها) كما هي — ولا تُمسح قاعدة IndexedDB
 * كاملة أبداً بل المخازن بأسمائها. والمخزن غير الواضح لا يُمسح ويُذكر.
 *
 * التحذير قبل الخروج عند وجود خطوات لم تُرسل (نص الأمر حرفياً):
 * «لديك خطوات لم تُرسل. الخروج سيمسحها. هل تريد الخروج؟»
 */
import { clearOutbox, readOutbox } from "@/application/delivery";
/* M-11 (أمر 26/12/2026): مسح آخر اختيار الواجهة النشطة عند الخروج —
 * من الوحدة نفسها داخل بيت الجلسة (لا استيراد عابر). */
import { clearSavedActiveSurface } from "./activeSurface";
import {
  clearServerBackedAccountStores,
  SERVER_BACKED_ACCOUNT_STORES,
} from "@/storage/local/accountStoreClearance";

export const UNSSENT_STEPS_SIGNOUT_WARNING = "لديك خطوات لم تُرسل. الخروج سيمسحها. هل تريد الخروج؟";

/** عدد خطوات السائق الأربع المحفوظة على الهاتف ولم تُرسل بعد. */
export function countUnsentDeliverySteps(): number {
  return readOutbox().length;
}

/**
 * تحذير الأمر قبل الخروج: بلا خطوات غير مرسلة يعود true فوراً (لا سؤال)،
 * وعندها يُسأل المستخدم حرفياً بنص الأمر — الرفض يوقف الخروج.
 */
export function confirmSignoutWithUnsentSteps(): boolean {
  if (countUnsentDeliverySteps() === 0) return true;
  return window.confirm(UNSSENT_STEPS_SIGNOUT_WARNING);
}

export interface SignoutClearanceReport {
  /** المخازن/المسارات التي مُسحت فعلاً. */
  cleared: string[];
  /** ما بقي عمداً (أدوات ومخازن تطبيق) — للتوثيق الصادق في التقرير. */
  kept: readonly string[];
}

/** ما يبقى عمداً بعد الخروج — ثابت للتوثيق والاختبار (خ2: غير الواضح لا يُمسح).
 * الأسماء بأسمائها الحقيقية المسجلة في مصادرها (جرد خ2 الكامل). */
export const SIGNOUT_KEPT_STORES: readonly string[] = [
  /* أدوات لا نسخة لها على الخادم — تبقى بقرار المالك (ولا يسجل «راجع فكرتك»
   * شيئاً أصلاً: حسبة نقية بلا تخزين، و«اسأل مايكرو» في ask-history). */
  "cost-estimates",
  "ask-history",
  /* مخازن تطبيق وإعدادات — ليست بيانات حساب منسوخة من الخادم. */
  "local-preferences",
  "form-drafts",
  "local-security",
  "restore-protection",
  "command-receipts",
  /* مخازن تصفح عامة (بيانات إعلانات عامة لا بيانات الحساب). */
  "micro.market.listing-phone.v1",
  "micro.market.reachability-asked.v1",
  "micro.market.recentSearches",
  "micro.diagnostics.v1",
  /* مسودات وإجراءات مؤقتة على sessionStorage — يمسحها المتصفح نفسه بنهاية
   * الجلسة، ولا نسخة لها على الخادم (خ3: ما كُتب يبقى). */
  "micro.market.editor-draft.v1",
  "micro.market.pending-action.v1",
  /* إعداد إداري للتطبيق (قائمة مختبري التوصيل) — ليس بيانات حساب. */
  "delivery_v2_testers",
];

/**
 * مسح نسخ بيانات الحساب المحفوظة على الخادم من هذا الهاتف — يُستدعى بعد
 * الخروج الناجح (أو قبل بيانات حساب داخل جديد — خ3). أفضل الجهد الصادق:
 * فشل مسح المخازن يُعاد في التقرير بلا ادعاء نجاح.
 */
export async function clearServerBackedAccountDataAfterSignout(): Promise<SignoutClearanceReport> {
  /* طابور خطوات السائق: نسخة محلية من خطوات تنسخ إلى الخادم عند الإرسال. */
  clearOutbox();
  const cleared: string[] = ["micro.delivery.outbox.v1"];
  /* «الأسماء»: مخازن المالك والنشاط — بأسمائها في معاملة واحدة. */
  const stores = await clearServerBackedAccountStores();
  if (stores.ok) {
    cleared.push(...stores.cleared);
  }
  /* M-11 (أمر 26/12/2026): آخر اختيار «الواجهة النشطة» يُمسح عند الخروج —
   * التحقق يصير ضد جلسة الدخول التالي عند أول فتح (داخل حل الواجهة). */
  clearSavedActiveSurface();
  cleared.push("micro.shell.activeSurface.v1");
  return {
    cleared,
    kept: SIGNOUT_KEPT_STORES,
  };
}
