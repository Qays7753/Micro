/**
 * أمر «استرجاع المشروع» (1/1/2027): حالة الاسترجاع ومعالجاته — اختيار ملف
 * نسخة بيانات المشروع، فحصه ومعاينته، التأكيد، التقدّم، والنتيجة.
 *
 * الأمان عند انقطاع الشبكة: مفتاح التكرار يُصنع مرة واحدة لكل ملف ويُحفظ
 * في الحالة، فإعادة المحاولة ترسل الطلب نفسه فيعيد الخادم نتيجته ولا
 * يسترجع مرتين؛ وإما اكتمل الاسترجاع أو لم يتغير شيء (معاملة واحدة على
 * الخادم). وإن جاء رفض «المشروع غير فارغ» بعد انقطاع، فالاسترجاع اكتمل على
 * الأرجح قبل الانقطاع، فتُقال ذلك بصيغة صادقة لا مؤكدة.
 */
import { useCallback, useState, type ChangeEvent } from "react";
import {
  isWithinRestoreFileBytes,
  previewProjectRestore,
  restoreProject,
  restoreRefusalMessage,
  restoreRefusalOf,
  type ProjectRestorePreview,
} from "@/application/network";

export type ProjectRestoreFlow =
  | { phase: "idle" }
  | { phase: "previewing"; fileName: string }
  | {
      phase: "preview";
      fileName: string;
      fileText: string;
      idempotencyKey: string;
      preview: ProjectRestorePreview;
    }
  | { phase: "restoring"; preview: ProjectRestorePreview; fileText: string; idempotencyKey: string }
  | { phase: "interrupted"; preview: ProjectRestorePreview; fileText: string; idempotencyKey: string }
  | { phase: "done"; preview: ProjectRestorePreview; restoredAt: number }
  /** الملف مرفوض (ليس من Micro، تغيّر، مقطوع…) — يبقى اختيار ملف آخر متاحاً. */
  | { phase: "refused"; message: string }
  /** الاسترجاع رُفض بعد المعاينة (المشروع لم يعد فارغاً مثلاً). */
  | { phase: "failed"; message: string }
  /** بعد انقطاع: طلب الإعادة رُفض لأن المشروع لم يعد فارغاً — اكتمل على الأرجح. */
  | { phase: "uncertain" };

export const RESTORE_INTERRUPTED_MESSAGE =
  "انقطع الاتصال أثناء الاسترجاع. إما أن مشروعك عاد كاملاً أو لم تتغير بياناته؛ إعادة المحاولة آمنة وتُكمل الاسترجاع إن لم يكن قد اكتمل.";
export const RESTORE_UNCERTAIN_MESSAGE =
  "يبدو أن الاسترجاع اكتمل قبل انقطاع الاتصال، لأن مشروعك لم يعد فارغاً. افتح الشاشة الرئيسية للتحقق من بياناتك.";
export const RESTORE_FILE_TOO_LARGE_MESSAGE =
  "هذا الملف أكبر من الحد المسموح. اختر نسخة أخرى. لم تتغير بياناتك.";

export interface ProjectRestoreController {
  flow: ProjectRestoreFlow;
  chooseFile: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  confirm: () => Promise<void>;
  retry: () => Promise<void>;
  cancel: () => void;
  dismiss: () => void;
}

function newRestoreKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `restore-${Math.random().toString(36).slice(2)}`;
}

interface PendingRestore {
  preview: ProjectRestorePreview;
  fileText: string;
  idempotencyKey: string;
}

export function useProjectRestore(onRestored: () => void): ProjectRestoreController {
  const [flow, setFlow] = useState<ProjectRestoreFlow>({ phase: "idle" });

  const chooseFile = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!isWithinRestoreFileBytes(file.size)) {
      setFlow({ phase: "refused", message: RESTORE_FILE_TOO_LARGE_MESSAGE });
      return;
    }
    setFlow({ phase: "previewing", fileName: file.name });
    try {
      const fileText = await file.text();
      const preview = await previewProjectRestore(fileText);
      setFlow({
        phase: "preview",
        fileName: file.name,
        fileText,
        idempotencyKey: newRestoreKey(),
        preview,
      });
    } catch (error) {
      setFlow({ phase: "refused", message: restoreRefusalMessage(restoreRefusalOf(error) ?? "unknown") });
    }
  }, []);

  /** الطلب الواحد: بمفتاحه نفسه في كل مرة (أول محاولة أو إعادة بعد انقطاع). */
  const send = useCallback(
    async (pending: PendingRestore, isRetry: boolean) => {
      setFlow({ phase: "restoring", ...pending });
      try {
        const result = await restoreProject(pending.fileText, pending.idempotencyKey);
        setFlow({ phase: "done", preview: pending.preview, restoredAt: result.restoredAt });
        onRestored();
        return;
      } catch (error) {
        const reason = restoreRefusalOf(error);
        if (reason === "network") {
          setFlow({ phase: "interrupted", ...pending });
          return;
        }
        if (isRetry && reason === "project_not_empty") {
          setFlow({ phase: "uncertain" });
          return;
        }
        setFlow({ phase: "failed", message: restoreRefusalMessage(reason ?? "unknown") });
      }
    },
    [onRestored],
  );

  const confirm = useCallback(async () => {
    if (flow.phase !== "preview") return;
    await send(
      { preview: flow.preview, fileText: flow.fileText, idempotencyKey: flow.idempotencyKey },
      false,
    );
  }, [flow, send]);

  const retry = useCallback(async () => {
    if (flow.phase !== "interrupted") return;
    await send(
      { preview: flow.preview, fileText: flow.fileText, idempotencyKey: flow.idempotencyKey },
      true,
    );
  }, [flow, send]);

  const cancel = useCallback(() => setFlow({ phase: "idle" }), []);

  return { flow, chooseFile, confirm, retry, cancel, dismiss: cancel };
}
