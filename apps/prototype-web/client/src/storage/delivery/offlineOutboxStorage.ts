/**
 * G-07 (خطة التسليم 3ج — المواصفة §6/G-07 الاستثناء المعتمد): مهايئ طابور
 * خطوات السائق الأربع دون اتصال. هذا هو الموضع الإنتاجي المسجل الثاني
 * (المسجل الوحيد قبله مهايئ التشخيص) الذي يلمس متصفح `localStorage` —
 * التسجيل في `scripts/check-diagnostics-storage.mjs` (registered-entry)
 * وفي `docs/quality/persistent-entity-touchpoints.json`
 * (localOnlyRecords: micro.delivery.outbox.v1) بنفس-الـPR.
 *
 * العقد (حرفيًا من G-07): الخطوة تُحفظ على الهاتف بوقتها الحقيقي (وقت
 * الضغط — pressedAt)، وتُرسل وحدها عند عودة الاتصال بوقتها الأصلي؛ الطابور
 * مؤقت يُفرغ بالإرسال ولا يدخل أي ملف نقل ولا نسخة بيانات (عزل مقصود لا
 * نقص — بند notExportedReason في السجل). التخزين الغائب يُرجع كعبًا يرمي
 * عند القراءة والكتابة معًا — الخدمة تتعامل معه كطابور غير متاح: الخطوة
 * تفشل صادقة (E-OFFLINE) ولا تُحفظ.
 */

/** خطوة من الخطوات الأربع المعفاة من قاعدة الانقطاق العامة (G-07). */
export type OfflineSheetKind = "pickup" | "deliver" | "fail" | "return";

export interface OutboxEntry {
  id: string;
  bookingId: string;
  sheet: OfflineSheetKind;
  /** وقت الضغط على الهاتف — يُرسل بوقته الأصلي (occurredAt). */
  pressedAt: number;
  /** معطيات الورقة: المبلغ المستلم أو سبب عدم الاستلام أو سبب التعذّر. */
  payload: {
    receivedMinor?: string;
    notReceivedReasonKey?: string;
    reasonKey?: string;
  };
}

/** منفذ التخزين الضيق القابل للحقن — الإنتاج localStorage (هنا وحده)
 * والاختبار كعب. */
export type OfflineOutboxStorage = {
  read(): OutboxEntry[];
  write(entries: OutboxEntry[]): void;
};

export const OUTBOX_STORAGE_KEY = "micro.delivery.outbox.v1";

/** مهايئ متصفح طابور الانقطاع — المدخل المسجل الثاني لتخزين المتصفح. */
export function browserOfflineOutboxStorage(): OfflineOutboxStorage {
  const storage = globalThis.localStorage;
  if (storage === undefined || storage === null) {
    return {
      read: () => {
        throw new Error("offline outbox storage unavailable");
      },
      write: () => {
        throw new Error("offline outbox storage unavailable");
      },
    };
  }
  return {
    read: () => {
      const raw = storage.getItem(OUTBOX_STORAGE_KEY);
      if (raw === null) return [];
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((entry): entry is OutboxEntry => {
          if (entry === null || typeof entry !== "object") return false;
          const candidate = entry as Record<string, unknown>;
          return (
            typeof candidate.id === "string" &&
            typeof candidate.bookingId === "string" &&
            typeof candidate.sheet === "string" &&
            ["pickup", "deliver", "fail", "return"].includes(candidate.sheet) &&
            typeof candidate.pressedAt === "number"
          );
        });
      } catch {
        return [];
      }
    },
    write: (entries: OutboxEntry[]) => {
      storage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(entries));
    },
  };
}
