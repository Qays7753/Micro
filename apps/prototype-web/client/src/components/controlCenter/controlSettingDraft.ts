/**
 * مركز التحكم (البند 1): مسودة القيمة الجديدة لإعداد واحد — من القيمة
 * الحالية إلى ما كتبه المدير، ثم إلى القيمة التي تُرسل إلى الخادم مع سبب
 * الرفض إن كانت غير صالحة. الحدود (الأدنى والأعلى وأقصى طول) تأتي من وصف
 * الإعداد نفسه فلا تتكرر في الشاشة.
 */
import type { ControlSettingView } from "@/application/admin";
import { ammanWallTimeOrNull, ammanWallTimeToEpochMs } from "@/presentation/formatters";

/** مسودة القيمة الجديدة لكل نوع. */
export type Draft =
  | { kind: "boolean" | "enum"; value: string }
  | { kind: "number"; value: string }
  | { kind: "text"; value: string }
  | { kind: "window"; start: string; end: string };

export function draftOf(setting: ControlSettingView): Draft {
  if (setting.type === "boolean")
    return { kind: "boolean", value: setting.value === true ? "true" : "false" };
  if (setting.type === "enum") return { kind: "enum", value: String(setting.value) };
  if (setting.type === "number") return { kind: "number", value: String(setting.value) };
  if (setting.type === "window") {
    const window = (setting.value as { startAt: number | null; endAt: number | null } | null) ?? {
      startAt: null,
      endAt: null,
    };
    return {
      kind: "window",
      /* اللحظة الغائبة (بداية أو نهاية مفتوحة) حقل فارغ لا نص. */
      start: window.startAt === null ? "" : (ammanWallTimeOrNull(window.startAt) ?? ""),
      end: window.endAt === null ? "" : (ammanWallTimeOrNull(window.endAt) ?? ""),
    };
  }
  return { kind: "text", value: String(setting.value ?? "") };
}

/** القيمة كما ستُرسل إلى الخادم، أو null إن كانت المسودة غير صالحة. */
export function draftValue(
  setting: ControlSettingView,
  draft: Draft,
): { value: unknown; invalid: string | null } {
  if (draft.kind === "boolean") return { value: draft.value === "true", invalid: null };
  if (draft.kind === "enum") return { value: draft.value, invalid: null };
  if (draft.kind === "number") {
    const parsed = Number(draft.value);
    if (draft.value.trim() === "" || !Number.isInteger(parsed))
      return { value: null, invalid: "اكتب عدداً صحيحاً." };
    if (setting.min !== null && parsed < setting.min)
      return { value: null, invalid: `أقل قيمة هي ${setting.min}.` };
    if (setting.max !== null && parsed > setting.max)
      return { value: null, invalid: `أعلى قيمة هي ${setting.max}.` };
    return { value: parsed, invalid: null };
  }
  if (draft.kind === "window") {
    const startAt = draft.start.trim() === "" ? null : ammanWallTimeToEpochMs(draft.start);
    const endAt = draft.end.trim() === "" ? null : ammanWallTimeToEpochMs(draft.end);
    if ((draft.start.trim() !== "" && startAt === null) || (draft.end.trim() !== "" && endAt === null)) {
      return { value: null, invalid: "اكتب الوقت بصيغة صحيحة." };
    }
    if (startAt !== null && endAt !== null && startAt >= endAt) {
      return { value: null, invalid: "النهاية يجب أن تكون بعد البداية." };
    }
    return { value: { startAt, endAt }, invalid: null };
  }
  const trimmed = draft.value.trim();
  if (setting.maxLength !== null && trimmed.length > setting.maxLength) {
    return { value: null, invalid: `أقصى طول هو ${setting.maxLength} حرفاً.` };
  }
  return { value: trimmed, invalid: null };
}

/** هل تطلب القيمة الجديدة تأكيداً ثانياً؟ القيم المطلوبة تأتي من الخادم. */
export function needsConfirmation(setting: ControlSettingView, value: unknown): boolean {
  return setting.confirmText !== null && setting.confirmValues.includes(String(value));
}

export const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
