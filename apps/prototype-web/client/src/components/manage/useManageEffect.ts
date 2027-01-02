/**
 * أمر أساس القالب 2/1/2027 (البند 6): طلب سطر الأثر من نموذج — قواعد الطلب
 * كلها هنا مرة واحدة، فلا يستطيع نموذج أن يطلب أثراً على كل ضغطة حرف:
 *  - يُطلب فقط حين تكون الحقول الإلزامية كاملة (الجسم null قبل ذلك)؛
 *  - بعد وقفة قصيرة بلا كتابة (400 مللي ثانية)؛
 *  - جواب قديم يُسقط: إن تغيّر الجسم قبل وصول الجواب فلا يُعرض؛
 *  - الفشل ليس رفضاً: «تعذّر عرض التغيير» والحفظ يعمل؛ والرفض الموصوف من
 *    الخادم هو ما سيرفضه الحفظ نفسه، فيُعرض نصه ليصححه المستخدم.
 */
import { useEffect, useRef, useState } from "react";
import {
  fetchManageEffect,
  isNetworkFailure,
  type ManageEffect,
  type ManageSaveKind,
} from "@/application/manage/api";
import { isDefiniteRefusal } from "@/application/manage/saveRunner";

export type ManageEffectStatus = "idle" | "loading" | "ready" | "failed" | "refused";

export interface ManageEffectState {
  status: ManageEffectStatus;
  effect: ManageEffect | null;
  /** خطأ الرفض الموصوف (نصّه من الكتالوج عند العرض). */
  error: unknown;
}

export const EFFECT_PAUSE_MS = 400;

const IDLE: ManageEffectState = { status: "idle", effect: null, error: null };

export function useManageEffect(
  kind: ManageSaveKind,
  body: Record<string, unknown> | null,
): ManageEffectState {
  const [state, setState] = useState<ManageEffectState>(IDLE);
  const sequence = useRef(0);
  /* مفتاح الجسم: الطلب يتكرر فقط حين يتغير الجسم فعلاً. */
  const key = body === null ? "" : JSON.stringify(body);

  useEffect(() => {
    const current = ++sequence.current;
    if (body === null) {
      setState(IDLE);
      return;
    }
    setState({ status: "loading", effect: null, error: null });
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const effect = await fetchManageEffect(kind, body);
          if (sequence.current !== current) return; /* جواب قديم: يُسقط */
          setState({ status: "ready", effect, error: null });
        } catch (error) {
          if (sequence.current !== current) return;
          if (isDefiniteRefusal(error) && !isNetworkFailure(error)) {
            setState({ status: "refused", effect: null, error });
            return;
          }
          setState({ status: "failed", effect: null, error: null });
        }
      })();
    }, EFFECT_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [key, kind]);

  return state;
}
