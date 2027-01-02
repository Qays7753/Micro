/**
 * أمر أساس القالب 2/1/2027 (البند 4): سطر «ماذا سيتغير» — من أثر الخادم إلى
 * نصوص معروضة. لا حساب هنا: كل مبلغ نص جاهز من الخادم (بمهيّأ مانج نفسه)
 * يمرّ بدالة إخفاء المبالغ الواحدة، فلا يظهر مبلغ مخفي ولا يختلف رقم عن
 * نتيجة الحفظ. والكلمات من الكتالوج وحده (كلمة واحدة لكل شيء).
 */
import { t, type ManageStringKey } from "../strings/index.js";
import { fill } from "./display.js";
import { visibleMoneyText } from "@/lib/moneyVisibility";
import type { ManageEffect } from "../api/writes.js";

/** حالات أسماء الصندوق في الكتالوج (kind في الخادم ← تسمية العرض). */
function boxName(kind: string): string {
  return kind === "account" ? t("f.account") : t("f.cash");
}

/** حالات الطلب في الخادم ← تسميتها في الكتالوج (كلمة واحدة لكل حالة). */
const STATUS_KEYS: Readonly<Record<string, ManageStringKey>> = {
  scheduled: "st.scheduled",
  overdue: "st.overdue",
  delivered_unpaid: "st.delivered_unpaid",
  completed: "st.completed",
  cancelled: "st.cancelled",
};

function statusName(status: string): string {
  const key = STATUS_KEYS[status];
  return key === undefined ? status : t(key);
}

function amount(text: string | null): string {
  return visibleMoneyText(text ?? "");
}

/** بعد الحفظ (البند 8 — «الرصيد الجديد»): نص الخادم لرصيد كل صندوق لمسه
 *  الفعل، من أثر الحفظ نفسه؛ null حين لم يمس الفعل صندوقاً. */
export function boxesAfterDetail(effect: ManageEffect | null): string | null {
  if (effect === null || effect.boxes.length === 0) return null;
  return join(
    effect.boxes.map(box => fill("s.box_now", { box: boxName(box.kind), amount: amount(box.afterText) })),
  );
}

/** بعد الحفظ (ف9 وف19: «الباقي» أو «لا باقي»): الباقي على الطلب الذي مسسه
 *  الفعل، من أثر الحفظ نفسه؛ null حين لم يذكر الأثر طلباً. */
export function saleRemainingDetail(effect: ManageEffect | null): string | null {
  const sale = effect?.sales[0];
  if (sale === undefined || sale.remaining === undefined) return null;
  return sale.remaining.after === null || sale.remaining.after === 0
    ? t("fx.remaining_none")
    : fill("fx.remaining", { amount: amount(sale.remaining.afterText) });
}

function personName(name: string | null): string {
  return name ?? t("l.no_name");
}

function join(parts: string[]): string {
  return parts.join(`${t("l.sep")} `);
}

/** سطر الأثر: أسطر قصيرة بترتيب ثابت — الصناديق، صافي الربح، الأشخاص،
 *  الطلب. الأثر الخالي سطر واحد صادق. */
export function effectLines(effect: ManageEffect): string[] {
  const boxes = effect.boxes.map(change =>
    fill("fx.box", { box: boxName(change.kind), amount: amount(change.afterText) }),
  );
  const people = effect.people.flatMap(person => {
    const lines: string[] = [];
    if (person.toMe !== undefined) {
      lines.push(
        person.toMe.after === 0
          ? fill("fx.to_me_zero", { name: personName(person.name) })
          : fill("fx.to_me", { name: personName(person.name), amount: amount(person.toMe.afterText) }),
      );
    }
    if (person.byMe !== undefined) {
      lines.push(
        person.byMe.after === 0
          ? fill("fx.by_me_zero", { name: personName(person.name) })
          : fill("fx.by_me", { name: personName(person.name), amount: amount(person.byMe.afterText) }),
      );
    }
    return lines;
  });
  const sales = effect.sales.map(sale => {
    const parts: string[] = [];
    /* حالة الطلب تُذكر حين يغيّرها الفعل فقط: الدفعة المقدمة مثلاً تُغيّر
     * الباقي ولا تُغيّر الحالة، فلا يُقال «الطلب يصبح ،». */
    if (sale.status !== undefined) {
      const status = sale.status.after;
      parts.push(
        sale.status.before === ""
          ? `${t("fx.new_order")}: ${statusName(status)}`
          : fill("fx.sale_status", { status: statusName(status) }),
      );
    }
    if (sale.remaining !== undefined) {
      parts.push(
        sale.remaining.after === null
          ? t("fx.remaining_none")
          : fill("fx.remaining", { amount: amount(sale.remaining.afterText) }),
      );
    }
    return parts.join(`${t("l.sep")} `);
  });
  const lines = [
    ...(boxes.length > 0 ? [join(boxes)] : []),
    ...(effect.netProfit !== undefined
      ? [fill("fx.profit", { amount: amount(effect.netProfit.afterText) })]
      : []),
    ...(people.length > 0 ? [join(people)] : []),
    ...sales,
  ];
  return lines.length > 0 ? lines : [t("fx.empty")];
}

/** أمر البيع والطلبات 2/1/2027 — البند 2: الأثر المختصر لنموذج له زرا حفظ
 *  (البيع): الحقائق نفسها والمبالغ نفسها (نصوص الخادم تمرّ بإخفاء المبالغ)
 *  بصيغة أقصر في سطر واحد، فلا يأخذ لوح الأزرار نصف الشاشة. ترتيب الأجزاء
 *  كترتيب effectLines؛ والباقي الصفري لا يُذكر لأن الحالة (مكتمل) تقوله. */
export function compactEffectLine(effect: ManageEffect): string {
  const parts: string[] = effect.boxes.map(change =>
    fill("fx.c_box", { box: boxName(change.kind), amount: amount(change.afterText) }),
  );
  if (effect.netProfit !== undefined) {
    parts.push(fill("fx.c_profit", { amount: amount(effect.netProfit.afterText) }));
  }
  for (const person of effect.people) {
    const name = personName(person.name);
    if (person.toMe !== undefined) {
      parts.push(
        person.toMe.after === 0
          ? fill("fx.c_to_me_zero", { name })
          : fill("fx.c_to_me", { name, amount: amount(person.toMe.afterText) }),
      );
    }
    if (person.byMe !== undefined) {
      parts.push(
        person.byMe.after === 0
          ? fill("fx.c_by_me_zero", { name })
          : fill("fx.c_by_me", { name, amount: amount(person.byMe.afterText) }),
      );
    }
  }
  for (const sale of effect.sales) {
    if (sale.status !== undefined) parts.push(fill("fx.c_sale", { status: statusName(sale.status.after) }));
    if (sale.remaining !== undefined && sale.remaining.after !== null && sale.remaining.after !== 0) {
      parts.push(fill("fx.c_remaining", { amount: amount(sale.remaining.afterText) }));
    }
  }
  return parts.length > 0 ? join(parts) : t("fx.empty");
}
