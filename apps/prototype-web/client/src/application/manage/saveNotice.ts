/**
 * أمر «تم الحفظ» مع «تراجع» 30/12/2026 — ت2: مخزن رسالة نجاح الحفظ في
 * الذاكرة وحدها. النموذج يسلّم نتيجة الحفظ قبل الانتقال (announceSave)،
 * والرسالة تظهر في الصفحة التي يرجع إليها المستخدم (مكوّن القشرة).
 *
 * العقد (نص الأمر):
 *  - النص «تم الحفظ»، ولتسليم «تم التسليم»، ولمصروف أو سداد مربوط بموعد
 *    دفع «سُجّل الدفع» — نص المفتاح هنا والنص العربي في الكتالوج وحده.
 *  - تبقى 5 ثوانٍ ثم تختفي؛ حفظ جديد يستبدلها؛ وتُمسح عند الخروج من الحساب.
 *  - لا تُحفظ في الهاتف ولا تظهر بعد إعادة التحميل: حالة الوحدة فقط، بلا
 *    أي تخزين (localStorage/IndexedDB) — لا تلمسها من هنا أبداً.
 *  - «تراجع»: ضغطة واحدة بمعرّف طلب ثابت (يولَّد مرة عند الرسالة ويعاد
 *    استعماله عند المحاولة بعد الفشل)، والزر يتعطل أثناء التنفيذ ولا
 *    تختفي الرسالة قبل الجواب (المؤقّت يُوقف عند البدء ويُعاد عند الجواب).
 *  - بلا رسالة: الحفظ من داخل المطابقة (silent) والرجوع إلى شاشة المراجعة
 *    (لها رسالتها الخاصة — مصدر الحقيقة isReviewReturnPath) فلا رسالتان.
 *  - مدخلات replay تُعامل كالنجاح العادي: النموذج يسلّمها كما يسلّم applied.
 */
import { isReviewReturnPath } from "./returnFlow/formReturn";

/** نص الرسالة — المفتاح يُحلّ إلى العربي في مكوّن القشرة via الكتالوج. */
export type SaveNoticeText = "saved" | "delivered" | "payment";

/** ما يعكسه «تراجع»: عمليات مفردة (ت1) أو بيع/طلب كامل بمعرّفات حفظه (ت3). */
export type SaveNoticeUndo =
  | { type: "operations"; operationIds: string[]; undoneText?: string }
  | { type: "sale"; saleId: string; requestIds: string[]; operationIds?: string[]; undoneText?: string };

export type SaveNoticePhase = "idle" | "undoing" | "undone" | "failed";

/** أمر أساس القالب 2/1/2027 (البند 8): الخطوة التالية بعد الحفظ — خطوة
 *  واحدة سماها مرجع الرحلات وهي موجودة اليوم، وتقود إلى المكان الذي
 *  تُنجز فيه. لا خطوة مسمّاة لا وجود لها. */
export interface SaveNoticeNext {
  readonly label: string;
  readonly to: string;
}

export interface SaveNoticeState {
  readonly text: SaveNoticeText;
  readonly undo: SaveNoticeUndo | null;
  /** معرّف طلب «تراجع» الثابت — يولَّد مرة مع الرسالة. */
  readonly requestId: string;
  readonly phase: SaveNoticePhase;
  /** نص خطأ الخادم أو الانقطاع عند فشل «تراجع» — والعملية باقية. */
  readonly error: string | null;
  /** ماذا تغيّر بالأرقام بعد الحفظ (الرصيد الجديد، الباقي…) — نص الخادم. */
  readonly detail: string | null;
  /** الخطوة التالية الواحدة، أو null حيث لا تُسمّى خطوة موجودة. */
  readonly next: SaveNoticeNext | null;
}

/** خمس ثوانٍ ثم تختفي (نص الأمر). */
export const SAVE_NOTICE_MS = 5000;

let state: SaveNoticeState | null = null;
let timer: number | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function scheduleClear(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    state = null;
    emit();
  }, SAVE_NOTICE_MS);
}

function stopClear(): void {
  if (timer === null) return;
  window.clearTimeout(timer);
  timer = null;
}

/** الرسالة الحالية (null: لا شيء) — للقراءة والاشتراك في مكوّن القشرة. */
export function readSaveNotice(): SaveNoticeState | null {
  return state;
}

export function subscribeSaveNotice(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** يعلن نتيجة حفظ ناجحة قبل الانتقال — إلا إذا كان الحفظ من داخل
 *  المطابقة أو وجهة الرجوع شاشة المراجعة (فلها رسالتها ولا تظهر رسالتان). */
export function announceSave(input: {
  text: SaveNoticeText;
  undo?: SaveNoticeUndo;
  target?: string;
  silent?: boolean;
  detail?: string;
  next?: SaveNoticeNext;
}): void {
  if (input.silent === true) return;
  if (input.target !== undefined && isReviewReturnPath(input.target)) return;
  state = {
    text: input.text,
    undo: input.undo ?? null,
    requestId: globalThis.crypto?.randomUUID() ?? `save-undo-${Math.random()}`,
    phase: "idle",
    error: null,
    detail: input.detail ?? null,
    next: input.next ?? null,
  };
  scheduleClear();
  emit();
}

/** يمسح الرسالة (الخروج من الحساب) — ويوقف مؤقّتها. */
export function clearSaveNotice(): void {
  stopClear();
  if (state === null) return;
  state = null;
  emit();
}

/** يبدأ «تراجع» بالمعرّف الثابت: يوقف المؤقّت (لا تختفي الرسالة قبل الجواب)
 *  ويعطّل الزر. يعيد false إن لا رسالة أو لا تراجع أو التنفيذ جارٍ. */
export function beginSaveNoticeUndo(requestId: string): boolean {
  if (state === null || state.undo === null || state.requestId !== requestId) return false;
  if (state.phase === "undoing") return false;
  stopClear();
  state = { ...state, phase: "undoing", error: null };
  emit();
  return true;
}

/** جواب «تراجع» بالمعرّف نفسه: النجاح يعرض «تم التراجع» (والقشرة تعيد قراءة
 *  الصفحة الظاهرة)، والفشل يعرض رسالة السيرفر أو الانقطاع ويبقي إمكان
 *  المحاولة بالمعرّف نفسه؛ والمؤقّت يعمل من جديد خمس ثوانٍ. */
export function resolveSaveNoticeUndo(
  requestId: string,
  outcome: { ok: true } | { ok: false; error: string },
): void {
  if (state === null || state.requestId !== requestId) return;
  state = outcome.ok
    ? { ...state, phase: "undone", error: null }
    : { ...state, phase: "failed", error: outcome.error };
  scheduleClear();
  emit();
}
