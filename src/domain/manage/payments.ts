/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 3
 * (مواصفة MICRO-PAYMENTS-REVIEW-LOGIC-1.1 §2، والأمر §4.2): الدومين النقي
 * لمواعيد الدفع — قاعدة التكرار الشهري PS-1 وتحقق نموذج الموعد.
 *
 * ما هنا (D-5: الدومين نقي بلا قاعدة ولا ساعة ولا نص واجهة):
 *  - PS-1: الشهري يستحق في رقم يوم first_due_on نفسه؛ إن لم يوجد في الشهر
 *    فآخر أيامه، ثم يعود إلى الأصل (31/1، 28/2، 31/3، 30/4 — L6). هذه
 *    دلالة إزاحة الشهور بالتثبيت عند آخر يوم بالضبط (النواة المشتركة
 *    localDatePlusMonthsClamped — تثبّت يوم المرساة لا اليوم المتثبَّت
 *    فيعود 31 بعد 28).
 *  - استحقاقات الموعد: first_due_on ثم خطوات الشهر حتى حدٍّ أعلى (repeat
 *    = none: الأولى وحدها).
 *  - تحقق نموذج الموعد (§2.3): name إجباري، amount > 0، first_due_on
 *    إجباري والمستقبل مسموح، repeat في (none, monthly) افتراضاً none،
 *    category من R-10 بلا sale_delivery افتراضاً «other» (أخرى).
 *
 * ما ليس هنا: لا قيد في الدفتر من موعد أبداً (PS-2 — الموعد تذكير لا
 * قيداً مالياً؛ R-17 تعديل بيانات عادية)، والكتابات في
 * worker/application/manage/paymentSchedules.ts، والقراءة في
 * paymentDatesRead.ts. الإغلاق عند «دفعت» داخل معاملة العملية نفسها
 * (PS-4 — expense.ts).
 *
 * Money is integer fils end to end; dates are YYYY-MM-DD local strings.
 */
import { localDatePlusMonthsClamped, isValidLocalDate } from "../shared/index.js";
import { EXPENSE_CATEGORIES } from "./ledger/index.js";
import type { ExpenseCategory } from "./ledger/index.js";
import { reject, requireName, requirePositiveFils } from "./operations/support.js";

/** §2.3: تكرار الموعد — مرة واحدة أو كل شهر (القرار 6: لا أسبوعي ولا أقساط). */
export type PaymentRepeat = "none" | "monthly";

/** فئات الموعد (R-10 كما يقدمها نموذج المصروف — بلا sale_delivery). */
type PaymentCategory = Exclude<ExpenseCategory, "sale_delivery">;

const PAYMENT_CATEGORIES: readonly PaymentCategory[] = [
  "materials_packaging",
  "utilities",
  "gas",
  "rent",
  /* نق11 (أمر المالك 28/12/2026 — manage-batch-a): نوعا الموعد الجديدان —
   * sale_delivery تبقى ممنوعة هنا كما في القيد 0055. */
  "wages",
  "subscriptions",
  "transport",
  "ads",
  "tools",
  "equipment",
  "other",
];

function isPaymentCategory(value: string): value is PaymentCategory {
  return (PAYMENT_CATEGORIES as readonly string[]).includes(value);
}

/** نموذج الموعد كما يصل من المسار — كل حقل unknown حتى التحقق. */
export interface PaymentScheduleFormInput {
  name?: unknown;
  amountFils?: unknown;
  firstDueOn?: unknown;
  repeat?: unknown;
  category?: unknown;
}

/** النموذج المُتحقَّق: كل حقل مؤكد والافتراضات مطبقة. */
export interface PaymentScheduleForm {
  name: string;
  amountFils: number;
  firstDueOn: string;
  repeat: PaymentRepeat;
  category: PaymentCategory;
}

/** تحقق نموذج الموعد (§2.3): الرفض برموز §11 كما في كل نماذج المجال. */
export function validatePaymentScheduleForm(input: PaymentScheduleFormInput): PaymentScheduleForm {
  const name = requireName(input.name);
  const amountFils = requirePositiveFils(input.amountFils);
  if (typeof input.firstDueOn !== "string" || !isValidLocalDate(input.firstDueOn)) {
    reject("E-AMOUNT");
  }
  const firstDueOn = input.firstDueOn;
  const repeat: PaymentRepeat =
    input.repeat === undefined
      ? "none"
      : input.repeat === "none" || input.repeat === "monthly"
        ? input.repeat
        : reject("E-AMOUNT");
  const category: PaymentCategory =
    input.category === undefined
      ? "other"
      : typeof input.category === "string" && isPaymentCategory(input.category)
        ? input.category
        : reject("E-AMOUNT");
  return { name, amountFils, firstDueOn, repeat, category };
}

/** PS-1: استحقاق الشهر رقم monthsAhead من الموعد — رقم يوم المرساة نفسه،
 * أو آخر يوم في الشهر إن لم يوجد، ثم يعود إلى الأصل (L6: 31/1/2027 ←
 * 28/2 ثم 31/3 ثم 30/4). null للمدخل غير الصالح أو الناتج خارج النطاق. */
export function monthlyDueOn(firstDueOn: string, monthsAhead: number): string | null {
  if (!isValidLocalDate(firstDueOn)) return null;
  return localDatePlusMonthsClamped(firstDueOn, monthsAhead);
}

/** استحقاقات الموعد حتى through شاملًا (بالترتيب): الأولى، ثم خطوات
 * الشهر لrepeat = monthly (repeat = none: الأولى وحدها — وإن كانت بعد
 * through فلا شيء). دالة نقية — «قادم/اليوم/فات موعده» تُحسب من التاريخ
 * ولا تُخزَّن (§2.4). */
export function scheduleDueDatesThrough(
  firstDueOn: string,
  repeat: PaymentRepeat,
  through: string,
): string[] {
  if (!isValidLocalDate(firstDueOn) || !isValidLocalDate(through) || firstDueOn > through) {
    return [];
  }
  const dates = [firstDueOn];
  if (repeat === "monthly") {
    for (let months = 1; ; months += 1) {
      const due = monthlyDueOn(firstDueOn, months);
      if (due === null || due > through) break;
      dates.push(due);
    }
  }
  return dates;
}
