/**
 * أمر أساس القالب 2/1/2027 (البند 4): حالة الحفظ الواحدة لكل نموذج مانج —
 * غلاف React فوق SaveRunner (حقيقة الشبكة). يعرض النموذج النص من الكتالوج
 * حسب الحالة، ولا شيء آخر:
 *  - saving: الإرسال جارٍ (الزر مشغول، وضغطة ثانية لا ترسل).
 *  - checking: «نتأكد من الحفظ…» — الرد ضاع والفحص بالطلب نفسه جارٍ.
 *  - not-sent: لم يُرسل الطلب قط — «لم يُحفظ. ما كتبته باقٍ.»
 *  - unconfirmed: لم يُعرف بعد — «لم نتأكد بعد. لا تُعد التسجيل.» و«تحقّق الآن».
 *  - refused: رفض موصوف من الخادم (لم يُحفظ) — الخطأ كما هو ليعرضه النموذج.
 *  - saved: النتيجة بين يدي النموذج لينتقل.
 */
import { useCallback, useRef, useState } from "react";
import { SaveRunner, type SaveRunOutcome } from "@/application/manage/saveRunner";

export type ManageSaveStatus =
  "idle" | "saving" | "checking" | "not-sent" | "unconfirmed" | "refused" | "saved";

export interface ManageSaveState<T> {
  status: ManageSaveStatus;
  /** خطأ الرفض (رمز §11 أو نص) — يعرضه النموذج بجانب خانته. */
  error: unknown;
  /** نتيجة الحفظ الناجحة (يسلّمها النموذج قبل الانتقال). */
  result: T | null;
}

export function useManageSave<T>() {
  const runnerRef = useRef<SaveRunner<T> | null>(null);
  if (runnerRef.current === null) runnerRef.current = new SaveRunner<T>();
  const runner = runnerRef.current;
  const [state, setState] = useState<ManageSaveState<T>>({ status: "idle", error: null, result: null });

  const apply = useCallback((outcome: SaveRunOutcome<T>): ManageSaveState<T> => {
    const next: ManageSaveState<T> =
      outcome.phase === "saved"
        ? { status: "saved", error: null, result: outcome.result }
        : outcome.phase === "refused"
          ? { status: "refused", error: outcome.error, result: null }
          : { status: outcome.phase, error: null, result: null };
    setState(next);
    return next;
  }, []);

  const run = useCallback(
    async (send: () => Promise<T>): Promise<ManageSaveState<T>> => {
      setState({ status: "saving", error: null, result: null });
      runner.onChecking = () => setState({ status: "checking", error: null, result: null });
      return apply(await runner.run(send));
    },
    [apply, runner],
  );

  const check = useCallback(async (): Promise<ManageSaveState<T>> => {
    setState({ status: "checking", error: null, result: null });
    runner.onChecking = () => setState({ status: "checking", error: null, result: null });
    return apply(await runner.check());
  }, [apply, runner]);

  return { ...state, run, check, hasPending: runner.hasPending() };
}

export type ManageSave<T> = ReturnType<typeof useManageSave<T>>;
