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

const number = (raw: Raw): number | null => (typeof raw.value === "number" ? raw.value : null);

/** العدد لا يُقبل إلا من قيمة عدديّة. */
function countUnit(raw: Raw): number | null {
  return raw.unit === "count" ? number(raw) : null;
}

function counted(kind: string, raw: Raw): string | null {
  const count = countUnit(raw);
  return count === null ? null : formatCount(count, kind);
}

function quantityOf(raw: Raw): string | null {
  const count = number(raw);
  if (count === null || (raw.unit !== "milli" && raw.unit !== "count")) return null;
  return raw.unit === "milli" ? formatQuantity(count) : formatInteger(count);
}

/** مواضع الأعداد؛ undefined حين ليس الموضع عدداً. */
function countOf(placeholder: string, raw: Raw): string | null | undefined {
  const kind = /^عدد:(.+)$/u.exec(placeholder)?.[1];
  if (kind !== undefined) return counted(kind, raw);
  const count = countUnit(raw);
  if (placeholder === "عدد" || placeholder === "رقم") return count === null ? null : formatInteger(count);
  if (placeholder === "كمية") return quantityOf(raw);
  return undefined;
}

/** مواضع المال والنسبة والتاريخ والوقت والمدة؛ كل واحد يقبل وحدته فقط. */
const VALUE_TEXT: Record<string, (raw: Raw) => string | null> = {
  مبلغ: raw => (number(raw) !== null && raw.unit === "fils" ? formatMoney(Math.abs(number(raw) ?? 0)) : null),
  نسبة: raw => (number(raw) !== null && raw.unit === "centi" ? formatPercent(number(raw) ?? 0) : null),
  تاريخ: raw =>
    typeof raw.value === "string"
      ? raw.unit === "time"
        ? formatDateOrInstant(raw.value)
        : formatDate(raw.value)
      : null,
  وقت: raw => (typeof raw.value === "string" ? formatTime(raw.value) : null),
  مدة: raw => (number(raw) !== null && raw.unit === "count" ? formatDuration(number(raw) ?? 0) : null),
};

/** ما ليس عدداً ولا قيمة موصوفة: نص لا يكون فارغاً. */
function wordOf(raw: Raw): string | null {
  return typeof raw.value === "string" && raw.value.length > 0 ? raw.value : null;
}

/** قيمة موضع واحد نصاً، أو null إن لم تناسب قيمته موضعه. */
function one(placeholder: string, raw: Raw): string | null {
  const countedText = countOf(placeholder, raw);
  return countedText === undefined ? (VALUE_TEXT[placeholder] ?? wordOf)(raw) : countedText;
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
