/**
 * أمر «استرجاع المشروع» (1/1/2027): حالة الاسترجاع ومعالجاته — اختيار ملف
 * نسخة بيانات المشروع، فحصه ومعاينته، التأكيد، التقدّم، والنتيجة.
 *
 * ف37 (أمر «أقسام خارج نماذج المال» 2/1/2027): الاسترجاع فوق مشروع فيه
 * بيانات — بترتيب مسمّى بثلاث خطوات وبالمسارات القائمة وحدها: 1) نزّل نسخة
 * من البيانات الحالية (التصدير)، 2) امسح بيانات المشروع (المسح باسم
 * المشروع المكتوب)، 3) استرجع ملف النسخة. كل خطوة تُقال باسمها وحالتها،
 * ولا تبدأ خطوة قبل نجاح سابقتها؛ فإن فشل الاسترجاع بعد المسح قيلت الحقيقة
 * (المسح حدث والاسترجاع لم يكتمل) مع طريق العودة: نسخة البيانات الحالية
 * محفوظة في الذاكرة وفي الملف الذي نُزّل، وزر يعيدها.
 *
 * الأمان عند انقطاع الشبكة: مفتاح التكرار يُصنع مرة واحدة لكل ملف ويُحفظ
 * في الحالة، فإعادة المحاولة ترسل الطلب نفسه فيعيد الخادم نتيجته ولا
 * يسترجع مرتين؛ وإما اكتمل الاسترجاع أو لم يتغير شيء (معاملة واحدة على
 * الخادم). وإن جاء رفض «المشروع غير فارغ» بعد انقطاع، فالاسترجاع اكتمل على
 * الأرجح قبل الانقطاع، فتُقال ذلك بصيغة صادقة لا مؤكدة.
 */
import { useCallback, useState, type ChangeEvent } from "react";
import {
  exportAccountMange,
  isWithinRestoreFileBytes,
  previewProjectRestore,
  resetAccountMange,
  restoreProject,
  restoreErrorMessage,
  restoreRefusalOf,
  type ProjectRestorePreview,
} from "@/application/network";
import { businessDateFromTimestamp } from "@/presentation/formatters";
import { t } from "@/application/profile/strings";

interface PendingRestore {
  preview: ProjectRestorePreview;
  fileText: string;
  idempotencyKey: string;
}

/** نسخة البيانات الحالية التي أُخذت قبل المسح — طريق العودة. */
interface SavedCopy {
  copyFileName: string;
  copyText: string;
}

/** الخطوات المسمّاة للاسترجاع فوق بيانات — بهذا الترتيب. */
export const REPLACE_STEPS = ["copy", "wipe", "restore"] as const;
export type ReplaceStep = (typeof REPLACE_STEPS)[number];

export type ProjectRestoreFlow =
  | { phase: "idle" }
  | { phase: "previewing"; fileName: string }
  | ({ phase: "preview"; fileName: string } & PendingRestore)
  /** ف37: الترتيب الجاري فوق بيانات — الخطوة الحالية وما تم قبلها. */
  | ({ phase: "replacing"; step: ReplaceStep; done: ReplaceStep[] } & PendingRestore & SavedCopy)
  /** ف37: فشل قبل المسح (نسخة أو مسح) — لم يُمسح شيء. */
  | ({ phase: "replaceFailed"; step: "copy" | "wipe"; message: string; confirmName: string } & PendingRestore)
  /** ف37: انقطاع بعد المسح أثناء الاسترجاع — الإعادة ترسل الطلب نفسه. */
  | ({ phase: "replaceInterrupted" } & PendingRestore & SavedCopy)
  /** ف37: المسح حدث والاسترجاع لم يكتمل — الحقيقة وطريق العودة بالنسخة. */
  | ({ phase: "wipedRestoreFailed"; message: string } & PendingRestore & SavedCopy)
  | ({ phase: "restoring" } & PendingRestore)
  | ({ phase: "interrupted" } & PendingRestore)
  | { phase: "done"; preview: ProjectRestorePreview; restoredAt: number }
  /** الملف مرفوض (ليس من Micro، تغيّر، مقطوع…) — يبقى اختيار ملف آخر متاحاً. */
  | { phase: "refused"; message: string }
  /** الاسترجاع رُفض بعد المعاينة (المشروع لم يعد فارغاً مثلاً). */
  | { phase: "failed"; message: string }
  /** بعد انقطاع: طلب الإعادة رُفض لأن المشروع لم يعد فارغاً — اكتمل على الأرجح. */
  | { phase: "uncertain" };

export const RESTORE_INTERRUPTED_MESSAGE = t("pf.restore.interrupted");
export const RESTORE_UNCERTAIN_MESSAGE = t("pf.restore.uncertain");
export const RESTORE_FILE_TOO_LARGE_MESSAGE = t("pf.restore.phone_too_large");

export interface ProjectRestoreController {
  flow: ProjectRestoreFlow;
  chooseFile: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  /** استرجاع ملف إلى مشروع فارغ (بعد المعاينة). */
  confirm: () => Promise<void>;
  /** ف37: الاسترجاع فوق بيانات بالترتيب المسمّى — الاسم المكتوب يؤكّد المسح. */
  replace: (confirmName: string) => Promise<void>;
  /** ف37: بعد انقطاع أو فشل الاسترجاع بعد المسح — إعادة استرجاع ملف النسخة. */
  retryAfterWipe: () => Promise<void>;
  /** ف37: طريق العودة — استرجاع نسخة البيانات الحالية التي أُخذت قبل المسح. */
  restoreSavedCopy: () => Promise<void>;
  retry: () => Promise<void>;
  cancel: () => void;
  dismiss: () => void;
}

function newRestoreKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `restore-${Math.random().toString(36).slice(2)}`;
}

/** اسم ملف نسخة الخادم كما تنزّله الشاشة (الاسم نفسه في زر «نزّل نسخة من مشروعي»). */
export function serverCopyFileName(envelope: Record<string, unknown>): string {
  const exportedAt = typeof envelope["exportedAt"] === "string" ? (envelope["exportedAt"] as string) : null;
  const day =
    (exportedAt !== null ? businessDateFromTimestamp(exportedAt) : null) ??
    businessDateFromTimestamp(new Date().toISOString());
  return `micro-manage-server-${day}.json`;
}

/** تنزيل نسخة الخادم إلى الجهاز — لا ملف فارغ ولا ادعاء قبل نجاح الرد. */
export function downloadServerCopy(envelope: Record<string, unknown>): string {
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = serverCopyFileName(envelope);
  link.click();
  /* S5-11: الإبطال مؤجل — الإبطال الفوري المتزامن قد يجهض التنزيل في WebKit. */
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return link.download;
}

export const REPLACE_COPY_FAILED_MESSAGE = t("pf.restore.replace_copy_failed");
export const REPLACE_WIPE_FAILED_MESSAGE = t("pf.restore.replace_wipe_failed");
export const REPLACE_WIPE_UNCERTAIN_MESSAGE = t("pf.restore.replace_wipe_uncertain");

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
      setFlow({ phase: "preview", fileName: file.name, fileText, idempotencyKey: newRestoreKey(), preview });
    } catch (error) {
      setFlow({ phase: "refused", message: restoreErrorMessage(error) });
    }
  }, []);

  /** فحص رفض بعد انقطاع: «المشروع غير فارغ» عند الإعادة معناه أن الاسترجاع
   *  اكتمل على الأرجح قبل الانقطاع. */
  function refusalAfter(error: unknown, isRetry: boolean): "uncertain" | "network" | { message: string } {
    const reason = restoreRefusalOf(error);
    if (reason === "network") return "network";
    if (isRetry && reason === "project_not_empty") return "uncertain";
    return { message: restoreErrorMessage(error) };
  }

  /** الطلب الواحد: بمفتاحه نفسه في كل مرة (أول محاولة أو إعادة بعد انقطاع). */
  const send = useCallback(
    async (pending: PendingRestore, isRetry: boolean) => {
      setFlow({ phase: "restoring", ...pending });
      try {
        const result = await restoreProject(pending.fileText, pending.idempotencyKey);
        setFlow({ phase: "done", preview: pending.preview, restoredAt: result.restoredAt });
        onRestored();
      } catch (error) {
        const refusal = refusalAfter(error, isRetry);
        if (refusal === "uncertain") setFlow({ phase: "uncertain" });
        else if (refusal === "network") setFlow({ phase: "interrupted", ...pending });
        else setFlow({ phase: "failed", message: refusal.message });
      }
    },
    [onRestored],
  );

  /** ف37: الاسترجاع بعد مسح ناجح — أي فشل هنا يُقال مع الحقيقة (المسح حدث). */
  const restoreAfterWipe = useCallback(
    async (pending: PendingRestore, copy: SavedCopy, isRetry: boolean) => {
      setFlow({ phase: "replacing", step: "restore", done: ["copy", "wipe"], ...pending, ...copy });
      try {
        const result = await restoreProject(pending.fileText, pending.idempotencyKey);
        setFlow({ phase: "done", preview: pending.preview, restoredAt: result.restoredAt });
        onRestored();
      } catch (error) {
        const refusal = refusalAfter(error, isRetry);
        if (refusal === "uncertain") setFlow({ phase: "uncertain" });
        else if (refusal === "network") setFlow({ phase: "replaceInterrupted", ...pending, ...copy });
        else setFlow({ phase: "wipedRestoreFailed", message: refusal.message, ...pending, ...copy });
      }
    },
    [onRestored],
  );

  /** ف37: الترتيب فوق بيانات — نسخة ثم مسح ثم استرجاع، كل خطوة باسمها. */
  const replace = useCallback(
    async (confirmName: string) => {
      if (flow.phase !== "preview") return;
      const pending: PendingRestore = {
        preview: flow.preview,
        fileText: flow.fileText,
        idempotencyKey: flow.idempotencyKey,
      };
      /* 1) نسخة من البيانات الحالية — تُنزّل إلى الجهاز وتُحفظ نصاً للعودة. */
      setFlow({ phase: "replacing", step: "copy", done: [], copyFileName: "", copyText: "", ...pending });
      let copy: SavedCopy;
      let exportDigest: string;
      try {
        const exported = await exportAccountMange();
        if (!exported.exists || exported.digest === undefined || exported.envelope === undefined) {
          throw new Error("no_server_data");
        }
        copy = {
          copyFileName: downloadServerCopy(exported.envelope),
          copyText: JSON.stringify(exported.envelope),
        };
        exportDigest = exported.digest;
      } catch {
        setFlow({
          phase: "replaceFailed",
          step: "copy",
          message: REPLACE_COPY_FAILED_MESSAGE,
          confirmName,
          ...pending,
        });
        return;
      }
      /* 2) مسح بيانات المشروع بالاسم المكتوب والهضم — إن فشل النداء يُتحقق
       *    من الحالة بمعاينة جديدة قبل القول إن المسح حدث أم لا. */
      setFlow({ phase: "replacing", step: "wipe", done: ["copy"], ...pending, ...copy });
      let wiped: boolean;
      try {
        await resetAccountMange({ confirmName, exportDigest });
        wiped = true;
      } catch {
        try {
          wiped = (await previewProjectRestore(pending.fileText)).canRestore;
        } catch {
          setFlow({
            phase: "replaceFailed",
            step: "wipe",
            message: REPLACE_WIPE_UNCERTAIN_MESSAGE,
            confirmName,
            ...pending,
          });
          return;
        }
      }
      if (!wiped) {
        setFlow({
          phase: "replaceFailed",
          step: "wipe",
          message: REPLACE_WIPE_FAILED_MESSAGE,
          confirmName,
          ...pending,
        });
        return;
      }
      /* 3) استرجاع ملف النسخة. */
      await restoreAfterWipe(pending, copy, false);
    },
    [flow, restoreAfterWipe],
  );

  const retryAfterWipe = useCallback(async () => {
    if (flow.phase === "replaceInterrupted") {
      await restoreAfterWipe(
        { preview: flow.preview, fileText: flow.fileText, idempotencyKey: flow.idempotencyKey },
        flow,
        true,
      );
      return;
    }
    if (flow.phase === "wipedRestoreFailed") {
      /* رفض حاسم (لا انقطاع): الإعادة بمفتاح جديد للطلب نفسه. */
      await restoreAfterWipe(
        { preview: flow.preview, fileText: flow.fileText, idempotencyKey: newRestoreKey() },
        flow,
        false,
      );
    }
  }, [flow, restoreAfterWipe]);

  /** طريق العودة: نسخة البيانات الحالية (نصها محفوظ في الذاكرة) تُسترجع إلى
   *  المشروع الفارغ بعد معاينتها — وإن لم يعد فارغاً قيل ذلك بصدق. */
  const restoreSavedCopy = useCallback(async () => {
    if (flow.phase !== "wipedRestoreFailed" && flow.phase !== "replaceInterrupted") return;
    const copy: SavedCopy = { copyFileName: flow.copyFileName, copyText: flow.copyText };
    let copyPreview: ProjectRestorePreview;
    try {
      copyPreview = await previewProjectRestore(flow.copyText);
    } catch (error) {
      setFlow({ ...flow, phase: "wipedRestoreFailed", message: restoreErrorMessage(error) });
      return;
    }
    await restoreAfterWipe(
      { preview: copyPreview, fileText: flow.copyText, idempotencyKey: newRestoreKey() },
      copy,
      false,
    );
  }, [flow, restoreAfterWipe]);

  const confirm = useCallback(async () => {
    if (flow.phase !== "preview") return;
    await send(
      { preview: flow.preview, fileText: flow.fileText, idempotencyKey: flow.idempotencyKey },
      false,
    );
  }, [flow, send]);

  const retry = useCallback(async () => {
    if (flow.phase !== "interrupted") return;
    await send({ preview: flow.preview, fileText: flow.fileText, idempotencyKey: flow.idempotencyKey }, true);
  }, [flow, send]);

  const cancel = useCallback(() => setFlow({ phase: "idle" }), []);

  return {
    flow,
    chooseFile,
    confirm,
    replace,
    retryAfterWipe,
    restoreSavedCopy,
    retry,
    cancel,
    dismiss: cancel,
  };
}
