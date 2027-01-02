/**
 * قيم جواب سؤال البطاقة المكتوب (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح4): ما
 * يقرؤه المحرّك من مبلغ وكمية، ورقم وحيد بألفه من نواة الدقة، والساعة، وما يطابق
 * من أسماء المشروع وأنواع المصروف والصناديق. دوال نقية؛ فُصلت عن نموذج البطاقة
 * التزاماً بجاتم الحجم.
 */
import { readAmounts, type AskOperationDraft } from "@micro-domain/ask/index.js";
import { quantityMilliExact } from "@micro-domain/shared/index.js";
import type { AskQuestionContext } from "./askQuestion";
import { BOX_NAMES, EXPENSE_CATEGORY_KEYS } from "./askTexts";
import type { CardQuestion } from "./askCard";

/** زر «لم يُدفع» في القسم 3 للمصروف، وقيمته (لا مدفوع). */
const EXPENSE_NOT_PAID = "لم أدفع بعد";

/* ---------- القيم ---------- */

/** رقم وحيد مكتوب (10 أو 10.5): وحداته بألفها من نواة الدقة (D-02)؛ null إن لم يكن رقماً صحيح الدقة. */
function plainThousandths(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  return /^\d+(?:\.\d+)?$/u.test(trimmed) ? quantityMilliExact(Number(trimmed)) : null;
}

export function amountOf(text: string): number | null {
  const mention = readAmounts(text).findLast(
    item => item.kind === "amount" && item.fils !== null && !item.ambiguous,
  );
  if (mention?.fils != null) return mention.fils;
  return /^\d+(?:[.,]\d+)?$/u.test(text.trim()) ? plainThousandths(text) : null;
}

export function quantityOf(text: string): number | null {
  const mention = readAmounts(text).findLast(item => item.kind === "quantity" && item.value !== null);
  if (mention?.value != null) return mention.value;
  return /^\d+(?:[.,]\d+)?$/u.test(text.trim()) ? plainThousandths(text) : null;
}

/** الساعة من رقم الساعة («3»، «الساعة 3»، «15») — لا حساب تاريخ. */
export function timeOf(text: string): number | null {
  const hour = /\d+/u.exec(text)?.[0];
  if (!hour) return null;
  const value = Number(hour);
  return value <= 23 ? value * 60 : null;
}

export function categoryOf(text: string, labels: Readonly<Record<string, string>>): string | null {
  return EXPENSE_CATEGORY_KEYS.find(key => labels[key] === text.trim()) ?? null;
}

export function boxOf(label: string): AskOperationDraft["box"] | null {
  if (label === BOX_NAMES.cash || /كاش/u.test(label)) return "cash";
  if (label === BOX_NAMES.account || /حساب/u.test(label)) return "account";
  /* الفهم يقبل الصيغتين: المعتمدة «من مالي الشخصي» وما يكتبه الناس «من مالي الخاص». */
  if (label === "من مالي الشخصي" || /مالي الخاص|مالي الشخصي/u.test(label)) return "personal";
  return null;
}

/** قيمة نص مكتوب لسؤال البطاقة: ما يقرؤه المحرّك من مبلغ وكمية وساعة، وما يطابق من أسماء؛
 * null إن لم يصلح جواباً فيُعامل نصاً جديداً. التواريخ المكتوبة يفهمها المحرّك (طريق التعديل). */
export function typedAnswer(question: CardQuestion, text: string, ctx: AskQuestionContext): string | null {
  const said = text.trim();
  if (said.length === 0) return null;
  switch (question.field) {
    case "amount":
    case "paid": {
      const fils = amountOf(said);
      return fils === null ? null : String(fils);
    }
    case "quantity": {
      const quantity = quantityOf(said);
      return quantity === null ? null : String(quantity);
    }
    case "time": {
      const minutes = timeOf(said);
      return minutes === null ? null : String(minutes);
    }
    case "item":
      return ctx.names.products.find(product => said.includes(product.name))?.name ?? said;
    case "person":
      return ctx.names.people.find(person => said.includes(person.name))?.name ?? said;
    case "category":
      return categoryOf(said, ctx.labels);
    case "box":
    case "to_box": {
      if (/ما (دفعت|دفع|أدفع)|لم أدفع|باقي دين|عالآجل|بالدين/u.test(said)) return EXPENSE_NOT_PAID;
      return boxOf(said) === null ? null : said;
    }
    default:
      return null;
  }
}
