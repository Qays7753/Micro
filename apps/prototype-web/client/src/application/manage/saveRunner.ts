/**
 * أمر أساس القالب 2/1/2027 (البند 2): حقيقة الشبكة عند الحفظ.
 *
 * ثلاث حالات فقط، وكل واحدة صادقة:
 *  - «لم يُرسل»: كان الجهاز بلا اتصال قبل الإرسال، فلم يُرسل شيء قط.
 *    «لم يُحفظ. ما كتبته باقٍ.» — لا يُقال إلا هنا حيث هو مؤكد.
 *  - «ضاع الرد»: تعذّر معرفة ما حدث (انقطاع بعد الإرسال، أو مهلة، أو خطأ
 *    خادم): «نتأكد من الحفظ…» ثم فحص بالطلب نفسه (الرقم نفسه والجسم نفسه
 *    حرفياً) فيعيد الخادم النتيجة الصحيحة: إما أن الطلب الأول لم يصل
 *    فيُحفظ الآن (applied)، أو أنه وصل فأُعيد جوابه كما كان (replay). لا
 *    يمكن أن يُحفظ مرتين: حجز التكرار في الخادم (SRV-03) يضمن ذلك.
 *  - «لم يُعرف بعد»: الفحص نفسه تعذّر: «لم نتأكد بعد. لا تُعد التسجيل.» مع
 *    «تحقّق الآن»، والجسم محفوظ كما أُرسل فلا يتغير ولا يُعاد بناؤه.
 *
 * ما ليس شكاكاً: رفض موصوف من الخادم (4xx برمز) رفض مؤكد لم يُحفظ به شيء.
 * وفيه أيضاً وضع الصيانة (أمر البيع والطلبات 2/1/2027 — البند 1): الخادم
 * يرفض الحفظ بـ503 والرمز maintenance_mode قبل أن يلمس شيئاً، فهو رفض
 * مؤكد يُعرض بنصه الذي أرسله. وكل 5xx آخر مجهول.
 * لا يوجد هنا نص عربي ولا قرار عرض: النماذج تختار النص من الكتالوج حسب
 * الحالة، وهذا الصنف يقول الحقيقة فقط.
 */
import { ApiError } from "@/application/network";

export type SaveRunOutcome<T> =
  | { phase: "saved"; result: T }
  | { phase: "not-sent" }
  | { phase: "refused"; error: unknown }
  | { phase: "unconfirmed" };

/** مهلة الانتظار قبل أن يصبح الجواب مجهولاً (الطلب قد يكون وصل). */
export const SAVE_TIMEOUT_MS = 20_000;

/** رمز وضع الصيانة من مركز التحكم (worker/application/controlCenter/gates.ts). */
const MAINTENANCE_MODE_CODE = "maintenance_mode";

function refusalCodeOf(error: ApiError): string | undefined {
  const details = error.details as { code?: unknown } | null | undefined;
  return details !== null && typeof details === "object" && typeof details.code === "string"
    ? details.code
    : undefined;
}

function isOfflineNow(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** رفض مؤكد: الخادم أجاع برفض موصوف — لم يُحفظ شيء. */
export function isDefiniteRefusal(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status >= 400 && error.status < 500) {
      /* «مفتاح التكرار قيد التنفيذ»: طلب آخر بالرقم نفسه ما زال يعمل في
       * الخادم — النتيجة غير معروفة بعد، وليست رفضاً. */
      const code = refusalCodeOf(error);
      return code !== "idempotency_key_in_progress" && code !== "idempotency_reservation_race";
    }
    /* وضع الصيانة (503 برمز maintenance_mode): الرفض جاء قبل أي معالجة، فلا
     * شيء وُصل ولا حُفظ — رفض مؤكد يُعرض بنصه. وكل 5xx آخر مجهول. */
    return error.status === 503 && error.code === MAINTENANCE_MODE_CODE;
  }
  /* خطأ شبكي (fetch يرمي TypeError عند الانقطاع) أو جواب غير قابل للقراءة
   * بعد حفظ محتمل: مجهول. */
  return false;
}

class SaveTimeout extends Error {
  constructor() {
    super("SaveTimeout");
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = typeof window !== "undefined" ? window.setTimeout : setTimeout;
    const clear = typeof window !== "undefined" ? window.clearTimeout : clearTimeout;
    const id = timer(() => reject(new SaveTimeout()), ms);
    promise.then(
      value => {
        clear(id);
        resolve(value);
      },
      error => {
        clear(id);
        reject(error);
      },
    );
  });
}

/** مشغّل حفظ واحد لكل نموذج: الإرسال والفحص بالجسم نفسه، وضغطة أثناء
 *  الضغطة لا ترسل ثانية. */
export class SaveRunner<T> {
  private pending: (() => Promise<T>) | null = null;
  private inFlight: Promise<SaveRunOutcome<T>> | null = null;
  /** يُخبر حين يبدأ الفحص بالرقم نفسه (لتعرض الشاشة «نتأكد من الحفظ…»). */
  onChecking: (() => void) | null = null;

  /** يرسل الطلب إن كان الجهاز متصلاً، وإلا يقول «لم يُرسل» بلا إرسال. */
  run(send: () => Promise<T>, timeoutMs = SAVE_TIMEOUT_MS): Promise<SaveRunOutcome<T>> {
    if (this.inFlight !== null) return this.inFlight;
    this.inFlight = this.execute(send, timeoutMs).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** «تحقّق الآن»: يعيد إرسال الطلب المعلَّق نفسه (لا شيء إن لم يكن معلَّق). */
  check(timeoutMs = SAVE_TIMEOUT_MS): Promise<SaveRunOutcome<T>> {
    const pending = this.pending;
    if (pending === null) return Promise.resolve({ phase: "not-sent" });
    return this.run(pending, timeoutMs);
  }

  /** هل يوجد حفظ لم يُتأكد من نتيجته؟ (لا يُعد التسجيل قبله.) */
  hasPending(): boolean {
    return this.pending !== null;
  }

  private async execute(send: () => Promise<T>, timeoutMs: number): Promise<SaveRunOutcome<T>> {
    /* بلا اتصال: طلب جديد لم يُرسل قط («لم يُرسل»)؛ أما طلب معلَّق فنتيجته
     * مجهولة ولا يجوز أن يُقال عنه «لم يُحفظ» — يبقى «لم يُعرف بعد». */
    if (isOfflineNow()) return this.pending !== null ? { phase: "unconfirmed" } : { phase: "not-sent" };
    try {
      const result = await withTimeout(send(), timeoutMs);
      this.pending = null;
      return { phase: "saved", result };
    } catch (error) {
      if (isDefiniteRefusal(error)) {
        this.pending = null;
        return { phase: "refused", error };
      }
      /* مجهول: الجسم المحفوظ هو الإرسال نفسه (الدالة التي بنت الجسم)، فالفحص
       * يرسل الرقم نفسه والجسم نفسه حرفياً. */
      this.pending = send;
      if (isOfflineNow()) return { phase: "unconfirmed" };
      this.onChecking?.();
      try {
        const result = await withTimeout(send(), timeoutMs);
        this.pending = null;
        return { phase: "saved", result };
      } catch (checkError) {
        if (isDefiniteRefusal(checkError)) {
          this.pending = null;
          return { phase: "refused", error: checkError };
        }
        return { phase: "unconfirmed" };
      }
    }
  }
}
