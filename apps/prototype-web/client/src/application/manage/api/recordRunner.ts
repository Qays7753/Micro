/**
 * منفّذ الحفظ الواحد لـ«اسأل مايكرو» (أمر 31/12/2026، ف7): نوع الكتابة ومفتاحها ومدخلها
 * إلى دالة `writes.ts` نفسها التي تستعملها الشاشات، فلا طريق حفظ ثانٍ.
 *
 * بيت «اسأل» لا يستورد دوال مانج (حارس حدود الوحدات R9)؛ الصفحة تمرّر هذه الدالة إلى
 * `saveDraftWrites`. والنتيجة موحّدة: معرّف العملية للتراجع، ومعرّف البيع لما بعده.
 */
import {
  collectPayment,
  createSale,
  ownerDeposit,
  ownerWithdrawal,
  payDebt,
  payScheduleOccurrences,
  recordExpense,
  recordPrepayment,
  saveDeliveredSale,
  transferBetweenBoxes,
} from "./writes.js";

export type ManageRecordKind =
  | "expense"
  | "credit_purchase"
  | "sale_delivered"
  | "order"
  | "prepayment"
  | "collect"
  | "pay_debt"
  | "pay_schedule"
  | "withdrawal"
  | "deposit"
  | "transfer";

/** `operationId` لـ`cancelOperation`، و`data.saleId` لـ`undoSaleSave`. */
export interface ManageRecordOutcome {
  outcome: "applied" | "replay";
  result: { operationId?: string; data?: { saleId?: string } };
}

type WriteFn = (input: never) => Promise<{
  outcome: "applied" | "replay";
  result: {
    operationId?: string;
    data?: Record<string, unknown>;
    saleId?: string;
    operations?: Array<{ operationId: string }>;
  };
}>;

const WRITE_OF: Record<ManageRecordKind, WriteFn> = {
  expense: recordExpense,
  credit_purchase: recordExpense,
  sale_delivered: saveDeliveredSale,
  order: createSale,
  prepayment: recordPrepayment,
  collect: collectPayment,
  pay_debt: payDebt,
  pay_schedule: payScheduleOccurrences,
  withdrawal: ownerWithdrawal,
  deposit: ownerDeposit,
  transfer: transferBetweenBoxes,
};

/** يحفظ كتابة واحدة بمفتاحها الثابت؛ والمفتاح نفسه مرة ثانية يعيد النتيجة ولا يكرر. */
export async function saveManageRecord(
  kind: ManageRecordKind,
  requestId: string,
  input: Record<string, unknown>,
): Promise<ManageRecordOutcome> {
  const { outcome, result } = await WRITE_OF[kind]({ ...input, requestId } as never);
  const saleId = result.saleId ?? result.data?.saleId;
  const operationId = result.operationId ?? result.operations?.[0]?.operationId;
  return {
    outcome,
    result: {
      ...(operationId === undefined ? {} : { operationId }),
      ...(typeof saleId === "string" ? { data: { saleId } } : {}),
    },
  };
}
