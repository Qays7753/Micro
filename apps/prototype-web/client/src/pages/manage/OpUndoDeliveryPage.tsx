/**
 * M5.9 (UX P-75 «إلغاء التسليم» + §5 OP-UNDO-DELIVERY): ورقة تأكيد من
 * P-21/P-42 — الجملة الحرفية وتأكيدها. عند الرفض (E-UNDO-DELIVERY-
 * BLOCKED) تُعرض صفوف الحركات المانعة (من تفاصيل رفض الخادم) وكل صف
 * يفتح P-42 لتلك الحركة. T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import { activityKindLabelOf } from "@/components/manage/ActivityRowView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { formatDateR21 } from "@/application/manage/presentation";
import { ApiError } from "@/application/network";
import { isNetworkFailure, undoDelivery } from "@/application/manage/api";

/** صف حركة مانعة (من تفاصيل الرفض الخادمية — معرفات ورموز فقط). */
interface BlockingOperation {
  operationId: string;
  kind: string;
  effectiveOn: string;
}

export default function OpUndoDeliveryPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const fromPath = params.get("from");
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `undo-${Math.random()}`);
  const [blockers, setBlockers] = useState<BlockingOperation[] | null>(null);

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  /* أمر أساس القالب (البند 6): لا حقول — الجسم جاهز دائماً، فالأثر يُطلب
   * مرة واحدة عند الفتح بالجسم نفسه الذي يُرسل. */
  const input = useCallback(
    (): Record<string, unknown> => ({ requestId: requestId.current, saleId }),
    [saleId, requestId],
  );
  const form = useManageForm({
    kind: "undo-delivery",
    input,
    send: body => undoDelivery(body as never),
    /* #42 (المرحلة 2-ج): بعد الحفظ ← صفحة الطلب دائماً (P-75) حتى مع from.
     * أمر «تم الحفظ» مع «تراجع» (ت2): تراجع التسليم «تم الحفظ» وحدها. */
    onSaved: () => {
      announceSave({ text: "saved", target: `/manage/sale/${saleId}` });
      navigate(`/manage/sale/${saleId}`);
    },
  });
  /* صفوف الحركات المانعة من تفاصيل الرفض الخادمية (E-UNDO-DELIVERY-BLOCKED). */
  useEffect(() => {
    if (form.saveState.status !== "refused") {
      setBlockers(null);
      return;
    }
    const error = form.saveState.error;
    if (!(error instanceof ApiError)) return;
    const operations = (error.details as { operations?: BlockingOperation[] } | null)?.operations;
    if (Array.isArray(operations)) setBlockers(operations);
  }, [form.saveState.status, form.saveState.error]);

  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.undo_delivery")}
      mainLabel={t("a.undo_delivery")}
      dirty={false}
      onBack={() => navigate(backTo())}
      testId="manage-undo"
      notice={
        blockers !== null ? (
          <div className="micro-manage-rows" data-testid="manage-undo-blockers">
            {blockers.map(operation => (
              <button
                key={operation.operationId}
                type="button"
                className="micro-manage-picker__row"
                onClick={() => navigate(`/manage/activity/${operation.operationId}`)}
              >
                <span className="micro-manage-line__desc">{activityKindLabelOf(operation.kind)}</span>
                <span className="micro-manage-line__meta">{formatDateR21(operation.effectiveOn)}</span>
              </button>
            ))}
          </div>
        ) : null
      }
    >
      <p className="micro-manage-card__line" data-testid="manage-undo-sentence">
        {t("d.undo_delivery")}
      </p>
    </ManageFormFrame>
  );
}
