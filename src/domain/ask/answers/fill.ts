/**
 * ملء مواضع النص المعتمد: «{مبلغ}» مال بالدينار، و«{عدد:طلب}» عدد بصيغته، وتاريخ ووقت
 * ونسبة وكمية، وما عداه نص. موضع لا قيمة له أو لا تناسب وحدته يُرجع null كله،
 * فلا يخرج نص فيه «{» أو «null» أبداً.
 */
import {
  formatDate,
  formatDuration,
  formatDateOrInstant,
  formatCount,
  formatInteger,
  formatMoney,
  formatPercent,
  formatQuantity,
  formatTime,
} from "./format.js";
import type { Raw } from "./sources.js";

export const PLACEHOLDER = /\{([^}]+)\}/gu;

/** مواضع النص وأزراره بالترتيب. */
export function placeholders(line: { text: string; buttons: readonly string[] }): string[] {
  return [line.text, ...line.buttons].flatMap(part =>
    [...part.matchAll(PLACEHOLDER)].map(match => match[1] ?? ""),
  );
}

function one(placeholder: string, raw: Raw): string | null {
  const count = /^عدد:(.+)$/u.exec(placeholder);
  if (count)
    return raw.unit === "count" && typeof raw.value === "number"
      ? formatCount(raw.value, count[1] ?? "")
      : null;
  switch (placeholder) {
    case "مبلغ":
      return raw.unit === "fils" && typeof raw.value === "number" ? formatMoney(Math.abs(raw.value)) : null;
    case "نسبة":
      return raw.unit === "centi" && typeof raw.value === "number" ? formatPercent(raw.value) : null;
    case "كمية":
      return typeof raw.value === "number"
        ? raw.unit === "milli"
          ? formatQuantity(raw.value)
          : raw.unit === "count"
            ? formatInteger(raw.value)
            : null
        : null;
    case "عدد":
    case "رقم":
      return raw.unit === "count" && typeof raw.value === "number" ? formatInteger(raw.value) : null;
    case "تاريخ":
      return typeof raw.value === "string"
        ? raw.unit === "time"
          ? formatDateOrInstant(raw.value)
          : formatDate(raw.value)
        : null;
    case "وقت":
      return typeof raw.value === "string" ? formatTime(raw.value) : null;
    case "مدة":
      return raw.unit === "count" && typeof raw.value === "number" ? formatDuration(raw.value) : null;
    default:
      return typeof raw.value === "string" && raw.value.length > 0 ? raw.value : null;
  }
}

function fill(part: string, slots: readonly Raw[]): string | null {
  let at = 0;
  const filled = part.replace(PLACEHOLDER, (_, name: string) => {
    const text = one(name, slots[at] ?? { value: null, unit: "text" });
    at += 1;
    return text ?? "\u0000";
  });
  return filled.includes("\u0000") ? null : filled;
}

/** يملأ النص وأزراره بالقيم بالترتيب؛ null إن نقصت قيمة أو لم تناسب وحدتها موضعها. */
export function fillLine(
  line: { text: string; buttons: readonly string[] },
  slots: readonly Raw[],
): { text: string; buttons: string[] } | null {
  if (placeholders(line).length !== slots.length) return null;
  const text = fill(line.text, slots);
  if (text === null) return null;
  let at = [...line.text.matchAll(PLACEHOLDER)].length;
  const buttons: string[] = [];
  for (const button of line.buttons) {
    const count = [...button.matchAll(PLACEHOLDER)].length;
    const filled = fill(button, slots.slice(at));
    if (filled === null) return null;
    buttons.push(filled);
    at += count;
  }
  return { text, buttons };
}

/** قيم مواضع سطر بالترتيب: رقمٌ عدداً، ونصٌّ نصاً، والمال والنسب بقيمة خام بوحدتها. */
export type SlotValues = readonly (number | string | Raw)[];

const MISSING: Raw = { value: null, unit: "text" };

export function slot(value: number | string | Raw | undefined): Raw {
  if (typeof value === "number") return { value, unit: "count" };
  if (typeof value === "string") return { value, unit: "text" };
  return value ?? MISSING;
}
