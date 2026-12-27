/**
 * #30 (المرحلة 2-ج — أمر المالك 26/12/2026): P-80 «رفض التعديل أو
 * الإلغاء» — مكوّن واحد مشترك، مُستخرج من عرض `refused` في
 * OpCancelOperationPage كما هو بلا شكل جديد: الجملة
 * E-CORRECTION-BREAKS-BALANCES + صف C-10 لكل حركة معتمِدة (من تفاصيل
 * الرفض الخادمية) وكل صف يفتح P-42 لتلك الحركة، و«حسناً» يعيد إلى
 * النموذج بمدخلاته بلا حفظ.
 */
import { Button } from "@/components/primitives";
import { activityKindLabelOf } from "./ActivityRowView";
import { t } from "@/application/manage/strings";
import { formatDateR21 } from "@/application/manage/presentation";
import { ApiError } from "@/application/network";

/** صف حركة معتمِدة (من تفاصيل الرفض الخادمية — معرفات ورموز فقط). */
export interface BlockingOperation {
  operationId: string;
  kind: string;
  effectiveOn: string;
}

/** قائمة الحركات المعتمِدة من رفض E-CORRECTION-BREAKS-BALANCES — null
 * إن لم يحمل الرفض قائمة (رفض بلا تفاصيل يبقى رسالة خطأ وحيدة). */
export function blockingOperationsOf(error: unknown): BlockingOperation[] | null {
  if (error instanceof ApiError) {
    const operations = (error.details as { operations?: BlockingOperation[] } | null)?.operations;
    if (Array.isArray(operations)) return operations;
  }
  return null;
}

/** P-80 — رفض التعديل أو الإلغاء (عرض OpCancelOperationPage نفسه). */
export function CorrectionRefusedView(props: {
  title: string;
  operations: BlockingOperation[];
  testId: string;
  onOk: () => void;
  onOpenOperation: (operationId: string) => void;
}) {
  return (
    <div className="micro-manage-sheet" dir="rtl">
      <h1 className="micro-manage-sheet__title">{props.title}</h1>
      <div className="micro-manage-sheet__body">
        <p className="micro-manage-card__line" data-testid={`${props.testId}-refused`}>
          {t("E-CORRECTION-BREAKS-BALANCES")}
        </p>
        <div className="micro-manage-rows" data-testid={`${props.testId}-blockers`}>
          {props.operations.map(operation => (
            <button
              key={operation.operationId}
              type="button"
              className="micro-manage-picker__row"
              onClick={() => props.onOpenOperation(operation.operationId)}
            >
              <span className="micro-manage-line__desc">{activityKindLabelOf(operation.kind)}</span>
              <span className="micro-manage-line__meta">{formatDateR21(operation.effectiveOn)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="micro-manage-sheet__save">
        <Button action="commit" block onClick={props.onOk}>
          {t("a.ok")}
        </Button>
      </div>
    </div>
  );
}
