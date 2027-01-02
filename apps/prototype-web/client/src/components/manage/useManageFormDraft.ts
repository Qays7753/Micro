/**
 * أمر أساس القالب 2/1/2027 (البند 4 — «انتهاء الجلسة»): مسودة النموذج في
 * الذاكرة. يودع قيم النموذج حين يُفكَّك، ويستعيدها مرة واحدة إن كان سبب
 * الفك انتهاء الجلسة (بعد الدخول مجدداً). المغادرة العادية لا تستعيد شيئاً.
 * لا تخزين محلي هنا (R10): الذاكرة وحدها ما دام التبويب مفتوحاً.
 */
import { useEffect, useRef } from "react";
import { rememberFormDraft, takeFormDraft } from "@/application/manage";

export function useManageFormDraft<T extends readonly unknown[]>(
  route: string | null,
  values: T,
  restore: (values: T) => void,
): void {
  const valuesRef = useRef<T>(values);
  valuesRef.current = values;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  /* route === null: النموذج لا يودع مسودة (لم يُسلّم قيمه) — الخطاف يبقى
   * مستدعى دائماً فترتيب الخطافات ثابت. */
  const key = route ?? "";
  const active = route !== null;
  const restored = useRef(false);
  useEffect(() => {
    if (!active || restored.current) return;
    restored.current = true;
    const draft = takeFormDraft(key);
    if (draft !== null) restoreRef.current(draft.values as T);
  }, [active, key]);
  useEffect(
    () => () => {
      if (active) rememberFormDraft(key, valuesRef.current);
    },
    [active, key],
  );
}

export interface ManageFormDraftSpec {
  /** مفتاح مستقل لكل نموذج (نموذج واحد مفتوح في وقت واحد). */
  key: string;
  values: readonly unknown[];
  restore: (values: readonly unknown[]) => void;
}

/** دالة استعادة جاهزة من مصفوفة المُعيِّنات بالترتيب نفسه كالقيم — تُستعمل مع
 * useManageFormDraft/useManageForm بخيار draft فيصف النموذج قيمه في سطر. */
export function restoreWith(
  setters: ReadonlyArray<(value: never) => void>,
): (values: readonly unknown[]) => void {
  return values => {
    setters.forEach((set, index) => {
      const value = values[index];
      if (value !== undefined) set(value as never);
    });
  };
}

/** مواصفة المسودة من أزواج (القيمة، مُعيِّنها) بالترتيب — سطر واحد لكل
 *  نموذج بدل قائمتين متوازيتين. */
export function draftOf(
  key: string,
  pairs: ReadonlyArray<readonly [unknown, (value: never) => void]>,
): ManageFormDraftSpec {
  return {
    key,
    values: pairs.map(([value]) => value),
    restore: restoreWith(pairs.map(([, set]) => set)),
  };
}
