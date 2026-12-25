/**
 * المرحلة 1 (M-01 — أمر المالك 25/12/2026): منطق جلب الجلسة في مكان واحد.
 *
 * كان الكود مكرراً في NetworkSessionContext.tsx وuseNetworkSession.ts: كل
 * فشل لأي سبب يكتب `authenticated: false` فتبدو أعطال الشبكة والخادم خروجاً.
 * هذا الموديول هو المصدر الوحيد لمنطق الجلب الذي يستهلكه الاثنان:
 *
 * - خطأ شبكة (فشل fetch نفسه) أو رد 5xx: إعادة محاولة مرتين — بعد نصف
 *   ثانية ثم ثانية ونصف.
 * - رد 4xx: جواب خادمي نهائي — لا إعادة محاولة (الأمر: لا تُعد المحاولة
 *   عند 4xx) لكنه ليس «غير مسجل»؛ يُبلَّغ فشلَ تحقق.
 * - الفشل الكامل يُعاد كحالة فشل فقط؛ بقاء آخر جلسة معروفة أو إسقاطها
 *   قرار المنادي — لا تُكتب authenticated:false هنا إلا إذا ردّ الخادم
 *   بذلك فعلاً (وهذا يقع في فرع النجاح ok).
 */

import { useEffect } from "react";
import { ApiError, fetchSession, type NetworkSession } from "@/application/network";
import { observeSessionForAccountTransition } from "@/application/session";

/** مهلتا إعادة المحاولة بعد الفشل الأول (نصف ثانية ثم ثانية ونصف). */
export const SESSION_RETRY_DELAYS_MS: readonly number[] = [500, 1500];

export type SessionRefreshOutcome = { ok: true; session: NetworkSession } | { ok: false };

/** هل الفشل قابق لإعادة المحاولة؟ 5xx وخطأ الشبكة نعم؛ 4xx جواب نهائي لا. */
function isRetryableFailure(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status >= 500;
  }
  /* فشل fetch نفسه (انقطاع/DNS/مهلة) يصل بلا ApiError — قابل لإعادة المحاولة.
   * رفض متعمد من المتن (AbortSignal) لا يحدث هنا (لا إشارة تمرر). */
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

/**
 * جلب الجلسة بمنطق المكان الواحد: محاولة ثم إعادتان عند القابل لإعادة
 * المحاولة. النتيجة إما جلسة الخادم الفعلية (ok — مهما كانت قيمة
 * authenticated فيها) أو فشل تحقق (ok:false) يترك الجلسة السابقة كما هي.
 */
export async function refreshNetworkSession(): Promise<SessionRefreshOutcome> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const session = await fetchSession();
      /* خ3 (المرحلة 1): مراقبة انتقال الحساب في مكان الجلب الموحد نفسه —
       * الدخول بحساب آخر بعد انتهاء جلسة حساب سابق يمسح نسخ بياناته
       * المحفوظة على الخادم من هذا الهاتف أولاً، قبل أن تُعاد الجلسة إلى
       * الواجهة فتكتب صفحات الحساب الجديد بياناته؛ الدخول بالحساب نفسه
       * لا يمسح شيئاً (يكمل)، والانتهاء وحده لا يمسح (ما كُتب يبقى). */
      await observeSessionForAccountTransition(session);
      return { ok: true, session };
    } catch (error) {
      if (!isRetryableFailure(error)) {
        return { ok: false };
      }
      if (attempt >= SESSION_RETRY_DELAYS_MS.length) {
        return { ok: false };
      }
      await delay(SESSION_RETRY_DELAYS_MS[attempt]!);
    }
  }
}

/**
 * M-01 خطوة 4: إعادة الفحص تلقائياً عند عودة الاتصال (online) أو عودة
 * المستخدم إلى التطبيق (visibilitychange) — فقط ما دام الفحص الأخير فاشلاً.
 * خطاف صغير يستهلكه المزوّد القشري والمسار المستقل معاً.
 */
export function useSessionRecheckWhenFailed(failed: boolean, refresh: () => Promise<void> | void): void {
  useEffect(() => {
    if (!failed) return;
    const recheck = () => {
      void refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        recheck();
      }
    };
    window.addEventListener("online", recheck);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", recheck);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [failed, refresh]);
}
