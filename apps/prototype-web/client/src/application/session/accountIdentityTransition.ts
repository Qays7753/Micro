/**
 * المرحلة 1 (خ3 — أمر المالك 25/12/2026): انتقال الحساب عند الدخول بعد
 * انتهاء جلسة كتابة. يكمل M-01 (الخطوة 5: لا يضيع نموذج مفتوح — للانقطاع
 * المؤقت) وينطبق عليه قرار خ2: ما يُمسح عند الدخول بحساب آخر هو نسخ بيانات
 * الحساب المحفوظة على الخادم وحدها، لا محفوظات الأدوات.
 *
 * المشكلة كما في الأمر: انتهاء الجلسة (لا الخروج) أثناء الكتابة كان سيدع
 * نسخ بيانات الحساب السابق على الهاتف، فإذا دخل حساب آخر بعدها ظهرت له
 * بيانات من ليس حسابه. والدخول نفسه تنقّل صفحة كامل (startGoogleSignIn
 * يوجّه المتصفح) فتموت حالة الذاكرة عند التحولة — لذلك لا يكفي مقارنة في
 * الذاكرة: علامة آخر حساب داخل على هذا الهاتف تُقرأ عند كل جلب جلسة
 * ناجح (localStorage مباشرة بسابقة موثقة في حارس التخزين — نمط مهايئ
 * الطابور نفسه R11-W1A-NF-001)، وتُنسى عند الخروج الناجح مع مسح خ2 فلا
 * يبقى على الهاتف بعد الخروج بريد ولا شيء منه.
 *
 * القواعد الحرفية للأمر:
 *  - انتهاء الجلسة أثناء الكتابة: ما كُتب يبقى — لا مسح عند authenticated:false
 *    أبداً؛ المسح يقع عند الدخول بحساب آخر فقط.
 *  - دخل بالحساب نفسه فيكمل، ولا يُحفظ شيء تلقائياً — العلامة لا تكتب أي
 *    محتوى، فقط بريد الحساب الحالي لغرض المقارنة.
 *  - دخل بحساب آخر فيُمسح ما قبله أولاً (على قواعد خ2) قبل أن تصل بيانات
 *    الحساب الجديد إلى صفحاته — لذلك تُراقب العلامة داخل الجلب الموحد
 *    (networkSessionFetch) قبل إعادة الجلسة إلى الواجهة.
 */
import { clearServerBackedAccountDataAfterSignout } from "./accountSignoutClearance";

/** علامة آخر حساب داخل — مفتاح واحد بقيمة بريد الحساب، لا شيء غيره. */
const LAST_SIGNED_IN_KEY = "micro.session.last-identity.v1";

function readLastSignedInAccount(): string | null {
  try {
    return globalThis.localStorage?.getItem(LAST_SIGNED_IN_KEY) ?? null;
  } catch {
    /* تخزين معطل — لا نعرف الحساب السابق فلا نمسح على جهل (خ2: غير الواضح لا يُمسح). */
    return null;
  }
}

function writeLastSignedInAccount(email: string): void {
  try {
    globalThis.localStorage?.setItem(LAST_SIGNED_IN_KEY, email);
  } catch {
    /* تعذّر التسجيل — انتقال الحساب القادم لا يُعرف؛ لا مسح على جهل. */
  }
}

/** نسيان علامة آخر حساب داخل — تُستدعى مع مسح خ2 عند الخروج الناجح
 * (وسحب جلسة هذا الجهاز والجلسات كلها) فلا يبقى بريد على الهاتف بعده. */
export function forgetLastSignedInAccount(): void {
  try {
    globalThis.localStorage?.removeItem(LAST_SIGNED_IN_KEY);
  } catch {
    /* كما هي — أفضل جهد. */
  }
}

/** جلسة قابلة للملاحظة: يكفي authenticated وidentity.email (بنية NetworkSession
 * نفسها تُمرر كما هي — مطابقة بنيوية بلا استيراد عكسي بين البيتين). */
export interface ObservableSessionIdentity {
  authenticated: boolean;
  identity?: { email: string } | null;
}

/** نتيجة الملاحظة — للتوثيق الصادق والاختبار. */
export interface AccountIdentityTransition {
  /** دخل حساب آخر بعد جلسة حساب سابق (انتهاءً لا خروجاً) — نُسخ بياناته
   * المحفوظة على الخادم مُسحت أولاً على قواعد خ2. */
  clearedPreviousAccount: boolean;
  /** الحساب السابق كما كانت تعرفه العلامة (بريده)، أو null. */
  previousAccount: string | null;
  /** الحساب الداخل الآن (بريده)، أو null عند غير الموثق. */
  currentAccount: string | null;
}

/**
 * ملاحظة انتقال الحساب عند كل جلب جلسة ناجح — المكان الوحيد الذي يقرر
 * المسح. لا ترمي أبداً: فشل العلامة أو المسح يُهمل بصمت فلا يعطّل الجلسة.
 */
export async function observeSessionForAccountTransition(
  session: ObservableSessionIdentity,
): Promise<AccountIdentityTransition> {
  const currentAccount =
    session.authenticated === true &&
    typeof session.identity?.email === "string" &&
    session.identity.email !== ""
      ? session.identity.email
      : null;
  const previousAccount = readLastSignedInAccount();
  let clearedPreviousAccount = false;
  if (currentAccount !== null && previousAccount !== null && previousAccount !== currentAccount) {
    /* خ3: دخول بحساب آخر — تُمسح نسخ بيانات الحساب السابق المحفوظة على
     * الخادم من هذا الهاتف أولاً (طابور الخطوات ومخزنا «الأسماء» — على
     * قواعد خ2 حرفياً) قبل أن تكتب صفحات الحساب الجديد بياناته. */
    await clearServerBackedAccountDataAfterSignout().catch(() => undefined);
    clearedPreviousAccount = true;
  }
  if (currentAccount !== null) {
    writeLastSignedInAccount(currentAccount);
  }
  return { clearedPreviousAccount, previousAccount, currentAccount };
}
