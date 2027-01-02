/**
 * M5.9 (UX P-78 «حذف من المتتبّع» + §5 OP-TRACKER-HIDE، T31): ورقة تأكيد
 * من P-21 — الجملة الحرفية وتأكيدها؛ بلا أي أثر مالي (تحديث حقل مباشر
 * R-17). T56: E-OFFLINE ولا يُحفظ شيء.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { Button, Notice } from "@/components/primitives";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { manageErrorText } from "@/application/manage/presentation";
import { hideSaleFromTracker, isNetworkFailure } from "@/application/manage/api";

export default function OpTrackerHidePage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ saleId: string }>();
  const saleId = routeParams.saleId ?? "";
  const fromPath = params.get("from");

  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const cleanup = void load();
    return () => void cleanup;
  }, [load]);

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/sale/${saleId}`;

  async function onConfirm(): Promise<void> {
    setBusy(true);
    setFormError(null);
    try {
      await hideSaleFromTracker(saleId);
      /* أمر «تم الحفظ» مع «تراجع» (ت2): تعديل المتتبّع «تم الحفظ» وحدها. */
      announceSave({ text: "saved", target: `/manage/sale/${saleId}` });
      navigate(`/manage/sale/${saleId}`);
    } catch (error) {
      setFormError(isNetworkFailure(error) ? t("E-OFFLINE") : manageErrorText(error));
      setBusy(false);
    }
  }

  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{t("a.hide_tracker")}</h1>
      <div className="micro-manage-sheet__body">
        <p className="micro-manage-card__line" data-testid="manage-tracker-hide-sentence">
          {t("d.hide_tracker")}
        </p>
      </div>
      <div className="micro-manage-sheet__save">
        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}
        <Button action="commit" block loading={busy} onClick={() => void onConfirm()}>
          {t("a.hide_tracker")}
        </Button>
        <Button action="quiet" block onClick={() => navigate(backTo())}>
          {t("a.back")}
        </Button>
      </div>
    </div>
  );
}
