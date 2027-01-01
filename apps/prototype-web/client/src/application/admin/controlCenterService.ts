/**
 * مركز التحكم (أمر 2/1/2027 — الوكيل 2): خدمة الصفحة — قراءة القائمة
 * الواحدة من الخادم، والحفظ الآمن الذي يحمل القيمة التي رآها المدير.
 *
 * الصفحة لا تعرف أي إعداد بنفسها: كل ما ترسمه يأتي من رد الخادم (المفتاح
 * والاسم والشرح والنوع والحدود والقيمة والتاريخ)، فإضافة إعداد في القائمة
 * الخادمية تظهر في الصفحة بلا تغيير في العميل.
 */
import { ApiError, apiFetch } from "@/application/network";

export interface ControlHistoryEntry {
  value: unknown;
  before: unknown;
  actorName: string | null;
  at: number;
  reason: string | null;
}

export interface ControlSettingView {
  key: string;
  field: string | null;
  group: string;
  name: string;
  description: string;
  type: "boolean" | "enum" | "number" | "text" | "window";
  default: unknown;
  value: unknown;
  unit: string | null;
  min: number | null;
  max: number | null;
  maxLength: number | null;
  options: Array<{ value: string; label: string }> | null;
  confirmText: string | null;
  confirmValues: string[];
  labels: { true: string; false: string } | null;
  history: ControlHistoryEntry[];
}

export interface ControlCenterResponse {
  groups: Array<{ id: string; name: string }>;
  settings: ControlSettingView[];
}

export async function fetchControlCenter(signal?: AbortSignal): Promise<ControlCenterResponse> {
  return apiFetch<ControlCenterResponse>("/api/admin/settings", { signal });
}

export interface ControlSaveInput {
  key: string;
  field: string | null;
  value: unknown;
  /** القيمة التي رآها المدير حين فتح الإعداد — يرفض الخادم إن تغيّرت. */
  expected: unknown;
  reason: string;
  /** التأكيد الثاني (مطلوب حين يطلبه الإعداد). */
  confirm?: boolean;
}

export async function saveControlSetting(
  input: ControlSaveInput,
): Promise<{ value: unknown; before: unknown }> {
  const query = input.field === null ? "" : `?field=${encodeURIComponent(input.field)}`;
  const body = await apiFetch<{ key: string; value: unknown; before: unknown }>(
    `/api/admin/settings/${encodeURIComponent(input.key)}${query}`,
    {
      method: "PUT",
      body: JSON.stringify({
        value: input.value,
        expected: input.expected,
        reason: input.reason,
        ...(input.confirm === undefined ? {} : { confirm: input.confirm }),
      }),
    },
  );
  return { value: body.value, before: body.before };
}

/** تعارض «غيّرها أحدٌ قبلك»: يعيد القيمة الحالية الجديدة، أو null لغيره. */
export function changedValueOf(cause: unknown): { currentValue: unknown } | null {
  if (!(cause instanceof ApiError) || cause.status !== 409) return null;
  const details = cause.details as { reason?: string; currentValue?: unknown } | undefined;
  if (details?.reason !== "setting_changed") return null;
  return { currentValue: details.currentValue };
}

/** هل يطلب الخادم التأكيد الثاني لهذا الطلب؟ */
export function confirmationRequiredOf(cause: unknown): boolean {
  if (!(cause instanceof ApiError) || cause.status !== 400) return false;
  return (cause.details as { reason?: string } | undefined)?.reason === "confirmation_required";
}

/* ── وقت عمّان: الأردن بتوقيت ثابت UTC+3 بلا توقيت صيفي ─────────────────── */
const AMMAN_OFFSET_MS = 3 * 60 * 60 * 1000;

/** من قيمة حقل datetime-local (بتوقيت عمّان) إلى الملي ثانية منذ الحقبة. */
export function ammanWallTimeToMs(text: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(text.trim());
  if (match === null) return null;
  const [, year, month, day, hour, minute] = match;
  const utc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  return Number.isFinite(utc) ? utc - AMMAN_OFFSET_MS : null;
}

/** من الملي ثانية منذ الحقبة إلى قيمة حقل datetime-local بتوقيت عمّان. */
export function msToAmmanWallTime(ms: number | null): string {
  if (ms === null) return "";
  const local = new Date(ms + AMMAN_OFFSET_MS);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

/** نص مختصر لقيمة الإعداد كما تُعرض للمدير (قبل/بعد والتاريخ). */
export function controlValueText(setting: ControlSettingView, value: unknown): string {
  if (setting.type === "boolean") {
    const labels = setting.labels ?? { true: "مفتوح", false: "مغلق" };
    return value === true ? labels.true : labels.false;
  }
  if (setting.type === "enum") {
    return setting.options?.find(option => option.value === value)?.label ?? String(value);
  }
  if (setting.type === "number") {
    return setting.unit === null ? String(value) : `${String(value)} ${setting.unit}`;
  }
  if (setting.type === "window") {
    const window = value as { startAt: number | null; endAt: number | null } | null;
    if (window === null || (window.startAt === null && window.endAt === null)) return "دائماً";
    const from = window.startAt === null ? "فوراً" : msToAmmanWallTime(window.startAt).replace("T", " ");
    const to = window.endAt === null ? "حتى تُحذف" : msToAmmanWallTime(window.endAt).replace("T", " ");
    return `من ${from} إلى ${to}`;
  }
  const text = value === null || value === undefined ? "" : String(value);
  return text === "" ? "لا يوجد" : text.length > 80 ? `${text.slice(0, 80)}…` : text;
}
