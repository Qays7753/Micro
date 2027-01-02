/**
 * الحفظ الذاتي لمسودة الإعلان (سوق Micro — أمر «أقسام خارج نماذج المال»
 * 2/1/2027، ف33: «المسودة تُحفظ وحدها ولو كانت ناقصة»): بعد كل تغيير وهناك
 * تغيير غير محفوظ وملف المورد مكتمل ولسنا في الخطوة الأولى ولا انقطاع —
 * بعد مهلة قصيرة. وعودة الاتصال بعد انقطاع ترفع ما كُتب وهو مقطوع فوراً.
 * الفشل يُصنَّف ليقول الصفحة ما العمل (ملف المورد ناقص ← الخطوة الأولى)
 * ولا يوقف الحفظ التالي. فصل عن marketEditorState.ts ليبقى حجمه في شريطه.
 */

import { useEffect, useRef } from "react";
import { MarketEditorApiError } from "@/application/market";

/** سبب فشل الحفظ كما تفهمه الصفحة: ملف المورد ناقص أو شروطه قديمة أو
 * المورد مُزال ← الخطوة الأولى؛ انقطاع ← نصه؛ غيره (ومنه 400) ← عام. */
export type EditorSaveFailure = "vendor_profile" | "terms_outdated" | "vendor_removed" | "offline" | "failed";

export function classifySaveFailure(error: unknown): EditorSaveFailure {
  if (error instanceof MarketEditorApiError) {
    if (error.status === 409 && error.code === "vendor_profile_required") return "vendor_profile";
    if (error.status === 409 && error.code === "terms_outdated") return "terms_outdated";
    if (error.status === 409 && error.code === "vendor_removed") return "vendor_removed";
    return "failed";
  }
  return typeof navigator === "undefined" || !navigator.onLine ? "offline" : "failed";
}

export interface EditorAutosaveOptions {
  /** ملف المورد مكتمل — قبله يبقى ما كُتب على الجهاز فقط. */
  enabled: boolean;
  dirty: boolean;
  /** المهلة بعد آخر تغيير (مللي ثانية). */
  delayMs?: number;
  /** تتغير مع كل إدخال فتعيد المهلة. */
  version: unknown;
  /** الحفظ الحقيقي — يرمي عند الفشل. */
  save: () => Promise<void>;
}

/** مهلة قصيرة بعد آخر تغيير — الكتابة المتواصلة لا ترفع طلباً لكل حرف. */
export const EDITOR_AUTOSAVE_DELAY_MS = 700;

export function useMarketEditorAutosave({
  enabled,
  dirty,
  delayMs = EDITOR_AUTOSAVE_DELAY_MS,
  version,
  save,
}: EditorAutosaveOptions) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!enabled || !dirty) return;
    const timer = globalThis.setTimeout(() => {
      saveRef.current().catch(() => undefined);
    }, delayMs);
    return () => globalThis.clearTimeout(timer);
  }, [enabled, dirty, delayMs, version]);

  /* عودة الاتصال بعد انقطاع: ما كُتب وهو مقطوع يُرفع فوراً بلا مهلة. */
  useEffect(() => {
    const goOnline = () => {
      if (enabledRef.current && dirtyRef.current) saveRef.current().catch(() => undefined);
    };
    window.addEventListener("online", goOnline);
    return () => window.removeEventListener("online", goOnline);
  }, []);
}
