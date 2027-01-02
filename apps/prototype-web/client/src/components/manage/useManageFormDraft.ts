/**
 * أمر أساس القالب 2/1/2027 (البند 4 — «انتهاء الجلسة»): مسودة النموذج في
 * الذاكرة. يودع قيم النموذج حين يُفكَّك، ويستعيدها مرة واحدة إن كان سبب
 * الفك انتهاء الجلسة (بعد الدخول مجدداً). المغادرة العادية لا تستعيد شيئاً.
 * لا تخزين محلي هنا (R10): الذاكرة وحدها ما دام التبويب مفتوحاً.
 */
import { useEffect, useRef } from "react";
import { rememberFormDraft, takeFormDraft } from "@/application/manage/formDraft";

export function useManageFormDraft<T extends readonly unknown[]>(
  route: string,
  values: T,
  restore: (values: T) => void,
): void {
  const valuesRef = useRef<T>(values);
  valuesRef.current = values;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const draft = takeFormDraft(route);
    if (draft !== null) restoreRef.current(draft.values as T);
  }, [route]);
  useEffect(
    () => () => {
      rememberFormDraft(route, valuesRef.current);
    },
    [route],
  );
}
