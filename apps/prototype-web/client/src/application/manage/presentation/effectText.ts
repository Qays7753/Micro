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
    const status = sale.status?.after ?? "";
    parts.push(
      sale.status?.before === ""
        ? `${t("fx.new_order")}: ${statusName(status)}`
        : fill("fx.sale_status", { status: statusName(status) }),
    );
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
