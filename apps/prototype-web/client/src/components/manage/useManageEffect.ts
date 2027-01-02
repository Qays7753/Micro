/**
 * أمر أساس القالب 2/1/2027 (البند 6): طلب سطر الأثر من نموذج — قواعد الطلب
 * كلها هنا مرة واحدة، فلا يستطيع نموذج أن يطلب أثراً على كل ضغطة حرف:
 *  - يُطلب فقط حين تكون الحقول الإلزامية كاملة (الطلب null قبل ذلك)؛
 *  - بعد وقفة قصيرة بلا كتابة (400 مللي ثانية)؛
 *  - جواب قديم يُسقط: إن تغيّر الطلب قبل وصول الجواب فلا يُعرض؛
 *  - الفشل ليس رفضاً: «تعذّر عرض التغيير» والحفظ يعمل؛ والرفض الموصوف من
 *    الخادم هو ما سيرفضه الحفظ نفسه، فيُعرض نصه ليصححه المستخدم.
 *
 * الطلب نوعان: حفظ بطلب واحد (kind + الجسم)، أو سلسلة طلبات (نموذج البيع
 * «حفظ فقط»): أثر السلسلة يُحسب في الخادم مرة واحدة للخطوات كلها.
 */
import { useEffect, useRef, useState } from "react";
import {
  fetchManageEffect,
  fetchManageEffectChain,
  isNetworkFailure,
  type ManageEffect,
  type ManageEffectStep,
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

/** ما يُطلب أثره: طلب واحد، أو سلسلة طلبات بالترتيب الذي ستُرسل به. */
export type ManageEffectRequest =
  | { kind: ManageSaveKind; body: Record<string, unknown> }
  | { steps: ManageEffectStep[] };

export const EFFECT_PAUSE_MS = 400;

const IDLE: ManageEffectState = { status: "idle", effect: null, error: null };

export function useManageEffect(request: ManageEffectRequest | null): ManageEffectState {
  const [state, setState] = useState<ManageEffectState>(IDLE);
  const sequence = useRef(0);
  /* مفتاح الطلب: يتكرر فقط حين يتغير الطلب فعلاً. */
  const key = request === null ? "" : JSON.stringify(request);

  useEffect(() => {
    const current = ++sequence.current;
    if (request === null) {
      setState(IDLE);
      return;
    }
    setState({ status: "loading", effect: null, error: null });
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const effect =
            "steps" in request
              ? await fetchManageEffectChain(request.steps)
              : await fetchManageEffect(request.kind, request.body);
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
  }, [key]);

  return state;
}
