/**
 * M5.9 (UX P-75 «إلغاء التسليم» + §5 OP-UNDO-DELIVERY): ورقة تأكيد من
 * P-21/P-42 — الجملة الحرفية وتأكيدها. عند الرفض (E-UNDO-DELIVERY-
 * BLOCKED) تُعرض صفوف الحركات المانعة (من تفاصيل رفض الخادم) وكل صف
 * يفتح P-42 لتلك الحركة. T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { activityKindLabelOf } from "@/components/manage/ActivityRowView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { formatDateR21, manageErrorText } from "@/application/manage/presentation";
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

  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<BlockingOperation[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `undo-${Math.random()}`);

  const load = useCallback(async () => {
    /* ورقة تأكيد بلا قراءة بيانات: جاهزة فورًا (الجملة حرفية). */
    void saleId;
    setPhase("ready");
  }, [saleId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (phase === "loading") {
    return (
      <div className="micro-manage-sheet" dir="rtl" aria-busy="true">
        <span className="micro-manage-page__loading" />
      </div>
    );
  }
  if (phase === "error" || phase === "missing") {
    return (
      <div className="micro-manage-sheet" dir="rtl">
        <div className="micro-manage-sheet__body">
          <Notice tone="error" role="alert">
            {phase === "error" ? fatalError : t("e.empty_search")}
          </Notice>
        </div>
        <div className="micro-manage-sheet__save">
          <Button action="secondary" block onClick={() => navigate(backTo())}>
            {t("a.back")}
          </Button>
        </div>
      </div>
    );
  }

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  async function onConfirm(): Promise<void> {
    setBusy(true);
    setFormError(null);
    setBlockers(null);
    try {
      await undoDelivery({ requestId: requestId.current, saleId });
      /* #42 (المرحلة 2-ج): بعد الحفظ ← صفحة الطلب دائماً (P-75) حتى مع
       * from؛ وزر «رجوع» وحده يعود إلى المصدر. */
      /* أمر «تم الحفظ» مع «تراجع» (ت2): تراجع التسليم «تم الحفظ» وحدها. */
      announceSave({ text: "saved", target: `/manage/sale/${saleId}` });
      navigate(`/manage/sale/${saleId}`);
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFormError(t("E-OFFLINE"));
      } else {
        setFormError(manageErrorText(error));
        /* صفوف الحركات المانعة من تفاصيل الرفض الخادمية. */
        if (error instanceof ApiError) {
          const operations = (error.details as { operations?: BlockingOperation[] } | null)?.operations;
          if (Array.isArray(operations)) setBlockers(operations);
        }
      }
      setBusy(false);
    }
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.undo_delivery")}</h1>
      <div className="micro-manage-sheet__body">
        <p className="micro-manage-card__line" data-testid="manage-undo-sentence">
          {t("d.undo_delivery")}
        </p>

        {/* الرفض: الجملة + صفوف الحركات المانعة (كل صف ← P-42). */}
        {blockers !== null ? (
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
        ) : null}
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
