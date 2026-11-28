/**
 * M6.1 (المرحلة ٦ — جرد الحذف): بيت «طريقة العمل» بعد حذف مجال الوقت الفعلي.
 *
 * طريقة العمل وفضّ تتبّع الوقت حقلا تفضيلات محليان (local-preferences — مخزن
 * تطبيق محفوظ بقرار D-7/IMPACT §3.3)؛ كانا يُخدمان عبر ActualTimeService
 * القديم فأُعيد مكانهما إلى بيت التفضيلات فوق بوابة الدمج الموحدة نفسها
 * (EXE-002: التحديث رقعة لا تسقط حقلًا قائمًا). سلوك القراءة والحفظ حرفيًا
 * كما كان — لا تغيير دلالة.
 */
import type { OperatingWorkMode, PrototypeLocalStore } from "@/storage/local/types";
import { updateLocalPreferences } from "@/application/preferences/updateLocalPreferences";
import { systemClock } from "@/application/time/clock";

export type OperatingModeValue = { workMode: OperatingWorkMode | null; actualTimeTrackingEnabled: boolean };

type OperatingModeResult =
  { ok: true; value: OperatingModeValue } | { ok: false; code: "storage_error"; message: string };

const storageFailure = (message: string): OperatingModeResult => ({
  ok: false,
  code: "storage_error",
  message,
});

const mode = (value: unknown): OperatingWorkMode | null =>
  value === "material_focused" || value === "time_focused" || value === "mixed" ? value : null;

export async function readOperatingMode(
  store: Pick<PrototypeLocalStore, "getPreferences">,
): Promise<OperatingModeResult> {
  const current = await store.getPreferences();
  if (!current.ok) return storageFailure("تعذر قراءة طريقة العمل المحلية.");
  return {
    ok: true,
    value: {
      workMode: mode(current.value?.workMode),
      actualTimeTrackingEnabled: current.value?.actualTimeTrackingEnabled ?? false,
    },
  };
}

export async function saveOperatingMode(
  store: Pick<PrototypeLocalStore, "getPreferences" | "commitPreferencesUpdate">,
  input: OperatingModeValue,
): Promise<OperatingModeResult> {
  /* EXE-002 (AUD-NEW-02): التحديث عبر بوابة merge الموحدة — طريقة العمل لا
   * تُسقط أي حقل قائم (القدرات الموقوفة وغيرها). */
  const saved = await updateLocalPreferences(
    store,
    {
      workMode: input.workMode,
      actualTimeTrackingEnabled: input.actualTimeTrackingEnabled,
    },
    systemClock,
  );
  return saved.ok
    ? {
        ok: true,
        value: {
          workMode: mode(saved.value.workMode),
          actualTimeTrackingEnabled: saved.value.actualTimeTrackingEnabled,
        },
      }
    : storageFailure("تعذر حفظ طريقة العمل محليًا.");
}
