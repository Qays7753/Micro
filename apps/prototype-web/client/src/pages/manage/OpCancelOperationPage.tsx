/**
 * M5.9 (UX P-79 «إلغاء حركة» + §5 OP-CANCEL-OPERATION وP-80 رفض
 * التعديل/الإلغاء): ورقة تأكيد من P-42 — الجملة الحرفية وتأكيدها بحركة
 * عكسية (Q20). عند الرفض (E-CORRECTION-BREAKS-BALANCES) تُعرض نافذة
 * P-80: الجملة + صف لكل حركة معتمِدة (من تفاصيل الرفض الخادمية) وكل
 * صف يفتح P-42 لتلك الحركة. T56: E-OFFLINE ولا يُحفظ شيء.
 *
 * #30 (المرحلة 2-ج): عرض P-80 صار المكوّن المشترك CorrectionRefusedView
 * (مستخرجاً من هذه الصفحة كما هو) — كل نموذج يستلم الرفض يعرضه نفسه.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { manageErrorText } from "@/application/manage/presentation";
import { cancelOperation, isNetworkFailure } from "@/application/manage/api";

export default function OpCancelOperationPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ operationId: string }>();
  const operationId = routeParams.operationId ?? "";
  const fromPath = params.get("from");

  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `cancelop-${Math.random()}`);

  const load = useCallback(async () => {
    /* ورقة تأكيد بلا قراءة بيانات: جاهزة فورًا (الجملة حرفية). */
    void operationId;
  }, [operationId]);
  useEffect(() => {
    void load();
  }, [load]);

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/activity/${operationId}`;

  async function onConfirm(): Promise<void> {
    setBusy(true);
    setFormError(null);
    setRefused(null);
    try {
      await cancelOperation({ requestId: requestId.current, operationId });
      navigate(backTo());
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFormError(t("E-OFFLINE"));
      } else {
        setFormError(manageErrorText(error));
        /* P-80: الحركات المعتمِدة من تفاصيل الرفض الخادمية. */
        const blocked = blockingOperationsOf(error);
        if (blocked !== null) setRefused(blocked);
      }
      setBusy(false);
    }
  }

  /* P-80 — رفض التعديل أو الإلغاء (المكوّن المشترك — نفس العرض). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("a.cancel")}
        operations={refused}
        testId="manage-cancelop"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.cancel")}</h1>
      <div className="micro-manage-sheet__body">
        <p className="micro-manage-card__line" data-testid="manage-cancelop-sentence">
          {t("d.cancel_op")}
        </p>
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block loading={busy} onClick={() => void onConfirm()}>
          {t("a.confirm")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
