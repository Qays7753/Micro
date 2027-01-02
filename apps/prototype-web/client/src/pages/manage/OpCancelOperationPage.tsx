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
import { ManageFormFrame } from "@/components/manage/ManageFormFrame";
import { useManageForm } from "@/components/manage/useManageForm";
import {
  CorrectionRefusedView,
  blockingOperationsOf,
  type BlockingOperation,
} from "@/components/manage/CorrectionRefusedView";
import { t } from "@/application/manage/strings";
import { announceSave } from "@/application/manage";
import { cancelOperation, manageErrorCode } from "@/application/manage/api";

export default function OpCancelOperationPage() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const routeParams = useParams<{ operationId: string }>();
  const operationId = routeParams.operationId ?? "";
  const fromPath = params.get("from");
  const [customerName, setCustomerName] = useState("");
  const [nameFieldShown, setNameFieldShown] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [refused, setRefused] = useState<BlockingOperation[] | null>(null);
  const requestId = useRef(globalThis.crypto?.randomUUID() ?? `cancelop-${Math.random()}`);

  const backTo = () =>
    fromPath !== null && (fromPath.startsWith("/manage/") || fromPath === "/")
      ? fromPath
      : `/manage/activity/${operationId}`;

  /* أمر أساس القالب (البند 6): الجسم جاهز إلا حين ظهر حقل الاسم ولم
   * يُكتب فيه (س4) — فلا أثر ولا إرسال قبل الاسم. */
  const input = useCallback((): Record<string, unknown> | null => {
    if (nameFieldShown && customerName.trim().length === 0) return null;
    return {
      requestId: requestId.current,
      operationId,
      ...(customerName.trim().length > 0 ? { customerName: customerName.trim() } : {}),
    };
  }, [nameFieldShown, customerName, operationId, requestId]);
  const form = useManageForm({
    kind: "cancel-operation",
    /* الحالة الخاصة «انتهاء الجلسة» (البند 4): ما كُتب هنا يبقى في الذاكرة
     * ويُستعاد بعد الدخول مجدداً إن انتهت الجلسة وهو مكتوب. */
    draft: {
      key: "op/cancel-operation",
      values: [customerName],
      restore: values => {
        setCustomerName(values[0] as typeof customerName);
      },
    },
    input,
    send: body => cancelOperation(body as never),
    /* أمر «تم الحفظ» مع «تراجع» (ت2): إلغاء العملية «تم الحفظ» وحدها. */
    onSaved: () => {
      announceSave({ text: "saved", target: backTo() });
      navigate(backTo());
    },
  });
  useEffect(() => {
    if (form.saveState.status !== "refused") return;
    const error = form.saveState.error;
    if (manageErrorCode(error) === "E-NAME-REQUIRED-FOR-DEBT") {
      /* س4: الإلغاء يعيد ديناً على بيع بلا اسم — الحقل في الشاشة نفسها
       * والرسالة عنده؛ لا شيء حُفظ (الخادم رجع معاملته كلها). */
      setNameFieldShown(true);
      setNameError(t("E-NAME-REQUIRED-FOR-DEBT"));
      return;
    }
    /* P-80: الحركات المعتمِدة من تفاصيل الرفض الخادمية. */
    const blocked = blockingOperationsOf(error);
    if (blocked !== null) setRefused(blocked);
  }, [form.saveState.status, form.saveState.error]);

  /* P-80 — رفض التعديل أو الإلغاء (المكوّن المشترك — نفس العرض). */
  if (refused !== null) {
    return (
      <CorrectionRefusedView
        title={t("a.cancel_operation")}
        operations={refused}
        testId="manage-cancelop"
        onOk={() => setRefused(null)}
        onOpenOperation={id => navigate(`/manage/activity/${id}`)}
      />
    );
  }

  return (
    <ManageFormFrame
      {...form.frame}
      title={t("a.cancel_operation")}
      mainLabel={t("a.cancel_operation")}
      mainDisabled={!form.complete}
      dirty={customerName.length > 0}
      onBack={() => navigate(backTo())}
      testId="manage-cancelop"
    >
      <p className="micro-manage-card__line" data-testid="manage-cancelop-sentence">
        {t("d.cancel_op")}
      </p>
      {/* س4 (29/12/2026): حقل الاسم — يظهر عند رفض الخادم
       * E-NAME-REQUIRED-FOR-DEBT، والحفظ الثاني يرسله مع الإلغاء. */}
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
    </ManageFormFrame>
  );
}
