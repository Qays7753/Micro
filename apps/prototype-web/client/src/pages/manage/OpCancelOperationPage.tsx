/**
 * M5.9 (UX P-79 «إلغاء حركة» + §5 OP-CANCEL-OPERATION وP-80 رفض
 * التعديل/الإلغاء): ورقة تأكيد من P-42 — الجملة الحرفية وتأكيدها بحركة
 * عكسية (Q20). عند الرفض (E-CORRECTION-BREAKS-BALANCES) تُعرض نافذة
 * P-80: الجملة + صف لكل حركة معتمِدة (من تفاصيل الرفض الخادمية) وكل
 * صف يفتح P-42 لتلك الحركة. T56: E-OFFLINE ولا يُحفظ شيء.
 *
 * #30 (المرحلة 2-ج): عرض P-80 صار المكوّن المشترك CorrectionRefusedView
 * (مستخرجاً من هذه الصفحة كما هو) — كل نموذج يستلم الرفض يعرضه نفسه.
 *
 * س4 (أمر المالك 29/12/2026 — customer-debt-name): رفض الخادم
 * E-NAME-REQUIRED-FOR-DEBT (إلغاء قبض/شطب أعاد ديناً على بيع مسلَّم بلا
 * اسم) → يظهر حقل الاسم في الشاشة نفسها والرسالة عند الحقل؛ والتأكيد
 * الثاني يرسل الإلغاء مع الاسم.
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
import { announceSave } from "@/application/manage";
import { manageErrorText } from "@/application/manage/presentation";
import { cancelOperation, isNetworkFailure, manageErrorCode } from "@/application/manage/api";

export default function OpCancelOperationPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ operationId: string }>();
  const operationId = routeParams.operationId ?? "";
  const fromPath = params.get("from");

  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  /* س4: حقل الاسم يظهر عند رفض الخادم E-NAME-REQUIRED-FOR-DEBT. */
  const [customerName, setCustomerName] = useState("");
  const [nameFieldShown, setNameFieldShown] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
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
    /* س4: الحقل ظهر والاسم فارغ → «أدخل الاسم» عند الحقل بلا إرسال. */
    if (nameFieldShown && customerName.trim().length === 0) {
      setNameError(t("E-NAME-REQUIRED"));
      setFormError(null);
      return;
    }
    setBusy(true);
    setFormError(null);
    setNameError(null);
    setRefused(null);
    try {
      await cancelOperation({
        requestId: requestId.current,
        operationId,
        ...(customerName.trim().length > 0 ? { customerName: customerName.trim() } : {}),
      });
      /* أمر «تم الحفظ» مع «تراجع» (ت2): إلغاء العملية «تم الحفظ» وحدها. */
      announceSave({ text: "saved", target: backTo() });
      navigate(backTo());
    } catch (error) {
      if (isNetworkFailure(error)) {
        setFormError(t("E-OFFLINE"));
      } else if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") {
        /* س4: الإلغاء يعيد ديناً على بيع بلا اسم — الحقل في الشاشة نفسها
         * والرسالة عنده؛ لا شيء حُفظ (الخادم رجع معاملته كلها). */
        setNameFieldShown(true);
        setNameError(t("E-NAME-REQUIRED-FOR-DEBT"));
        setBusy(false);
      } else {
        setFormError(manageErrorText(error));
        /* P-80: الحركات المعتمِدة من تفاصيل الرفض الخادمية. */
        const blocked = blockingOperationsOf(error);
        if (blocked !== null) setRefused(blocked);
        setBusy(false);
      }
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
        {/* س4 (29/12/2026): حقل الاسم — يظهر عند رفض الخادم
         * E-NAME-REQUIRED-FOR-DEBT، والتأكيد الثاني يرسله مع الإلغاء. */}
        {nameFieldShown ? (
          <div className="micro-manage-field">
            <label className="micro-manage-field__label" htmlFor="manage-cancelop-customer">
              {t("f.customer")}
            </label>
            <input
              id="manage-cancelop-customer"
              data-testid="manage-cancelop-customer"
              type="text"
              value={customerName}
              onChange={event => {
                setCustomerName(event.target.value);
                if (nameError !== null) setNameError(null);
              }}
              className="micro-manage-field__input"
            />
            {nameError !== null ? (
              <p className="micro-manage-field__error" role="alert" data-testid="manage-cancelop-name-error">
                {nameError}
              </p>
            ) : null}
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
