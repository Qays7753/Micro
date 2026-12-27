/** UI preferences are local Prototype data, but never carry financial meaning. */
import {
  persistentStorageCopy,
  readPersistentStorageState,
  type PersistentStorageState,
} from "@/storage/local/persistentStorage";
import type { LocalPreferences, PrototypeLocalStore } from "@/storage/local/types";

/** R3 (بطاقة R3-SC-01/11): عدسة الخدمة — زوج التفضيلات فقط، والكتابة
 * عبر حد الالتزام المحروس (S03 revalidation: لا read-merge-full-write
 * خارج حد الكتابة بعد اليوم). */
export type PreferenceServiceStore = Pick<
  PrototypeLocalStore,
  "getPreferences" | "savePreferences" | "commitPreferencesUpdate"
>;
import { updateLocalPreferences } from "@/application/preferences/updateLocalPreferences";
import {
  STORAGE_ERROR,
  VALIDATION_ERROR,
  storageFailure,
  validationFailure,
} from "@/application/resultCodes";
import { systemClock, type Clock } from "@/application/time/clock";

export type ThemePreference = LocalPreferences["theme"];

/* S03 (UNIT-038 P3.2/UNIT-001 P3.2): تفضيل ما يقدمه المشروع — منتجات أو
 * خدمات أو كلاهما، أو محايد (null) عند عدم الاختيار. مصدر واحد يملكه 038:
 * سؤال البداية في 001 ومحرر الإعدادات يكتبان ويقرآن من هنا حصرًا؛ مستقل
 * تمامًا عن workMode (طريقة مواد/وقت) ولا يعيد تصنيف أي سجل تاريخي. */
export type OfferingPreference = NonNullable<LocalPreferences["offeringPreference"]> | null;
export const OFFERING_PREFERENCE_VALUES: readonly NonNullable<OfferingPreference>[] = [
  "products",
  "services",
  "both",
];
export function isOfferingPreference(value: unknown): value is OfferingPreference {
  return value === null || OFFERING_PREFERENCE_VALUES.includes(value as NonNullable<OfferingPreference>);
}

/* M6.2 (المرحلة ٦ — تقليص القدرات): معرّفات القدرات الأربعة كانت كلها
 * عائلات مانج المالية القديمة (orders/inventory/suppliers/catalog) وحُذفت
 * معها في M6.1 — إعلانها هنا أزيل؛ السجلات الفيزيائية القديمة تحمل المفتاح
 * غير المعلن ويُنقل كما هو ببوابة الدمج (بلا قارئ). */
export type PreferenceResult =
  { ok: true; preference: ThemePreference } | { ok: false; code: "storage_error"; message: string };
export type InstallBannerDismissalResult =
  { ok: true; dismissedAt: string | null } | { ok: false; code: "storage_error"; message: string };
export type BackupReminderResult =
  { ok: true; enabled: boolean } | { ok: false; code: "storage_error"; message: string };
/* S03 (UNIT-038 P3.2): قراءة/حفظ تفضيل ما يقدمه المشروع من المصدر الواحد. */
export type OfferingPreferenceResult =
  { ok: true; offering: OfferingPreference } | { ok: false; code: "storage_error"; message: string };
/* د6 (أمر المالك 27/12/2026 — المرحلة 3 المالية، عبر DOC-055): قراءة/حفظ
 * مفتاح إخفاء المبالغ — عرضي محض على الجهاز، يستهلكه مزوّد
 * MoneyVisibilityContext وحده (العَلم في lib/moneyVisibility). */
export type AmountsHiddenResult =
  { ok: true; hidden: boolean } | { ok: false; code: "storage_error"; message: string };
/* Stage 2 — OPS-002: قراءة/حفظ حدود تنبيه انخفاض المخزون لكل مادة (بالملي).
 * سياسة تنبيه قراءة-فقط لا معنى ماليًا؛ الغياب = لا سياسة = لا تنبيه. */
export type LowStockThresholdsResult =
  | { ok: true; thresholds: ReadonlyMap<string, number> }
  | { ok: false; code: "storage_error"; message: string };
export type LowStockThresholdSaveResult =
  | { ok: true; thresholds: ReadonlyMap<string, number> }
  | { ok: false; code: "validation_error" | "storage_error" | "storage_stale"; message: string };

export class PreferenceService {
  constructor(
    private readonly store: PreferenceServiceStore,
    private readonly now: Clock = systemClock,
  ) {}
  /** P-01 layer 0 read, exposed here so pages never import the storage layer directly. */
  async readBrowserPersistence(): Promise<BrowserPersistenceReading> {
    return readBrowserPersistence();
  }
  async load(): Promise<PreferenceResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, preference: result.value?.theme ?? "system" }
      : storageFailure("تعذر قراءة تفضيل المظهر المحلي.");
  }
  async save(theme: ThemePreference): Promise<PreferenceResult> {
    /* EXE-002: تحديث merge — الحقول القائمة تُنقل كلها ولا يُمسّ غير المظهر. */
    const result = await updateLocalPreferences(this.store, { theme }, this.now);
    return result.ok
      ? { ok: true, preference: result.value.theme }
      : storageFailure("تعذر حفظ تفضيل المظهر المحلي.");
  }
  async readInstallBannerDismissal(): Promise<InstallBannerDismissalResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, dismissedAt: result.value?.installBannerDismissedAt ?? null }
      : storageFailure("تعذر قراءة حالة بطاقة التثبيت.");
  }
  /** P-01 طبقة ١: تسجيل آخر تصدير مُتحقق منه — أساس تذكير النسخ الاحتياطي. */
  async markVerifiedExport(): Promise<PreferenceResult> {
    const exportedAt = this.now();
    /* EXE-002: merge — طابع التحديث يطابق لحظة التصدير كما في السلوك القائم. */
    const result = await updateLocalPreferences(
      this.store,
      { lastVerifiedExportAt: exportedAt },
      () => exportedAt,
    );
    return result.ok
      ? { ok: true, preference: result.value.theme }
      : storageFailure("تعذر حفظ تاريخ النسخة الاحتياطية.");
  }
  /* O-001: تذكير النسخة الدوري اختياري — إطفاؤه يخفي السطر من الرئيسية فقط. */
  async saveBackupReminderEnabled(enabled: boolean): Promise<BackupReminderResult> {
    /* EXE-002: merge — لا يُمسّ غير مفتاح التذكير. */
    const result = await updateLocalPreferences(this.store, { backupReminderEnabled: enabled }, this.now);
    return result.ok
      ? { ok: true, enabled: result.value.backupReminderEnabled ?? true }
      : storageFailure("تعذر حفظ تفضيل تذكير النسخة.");
  }
  async readBackupReminderEnabled(): Promise<BackupReminderResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, enabled: result.value?.backupReminderEnabled ?? true }
      : storageFailure("تعذر قراءة تفضيل تذكير النسخة.");
  }
  async readLastVerifiedExport(): Promise<
    { ok: true; exportedAt: string | null } | { ok: false; code: "storage_error"; message: string }
  > {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, exportedAt: result.value?.lastVerifiedExportAt ?? null }
      : storageFailure("تعذر قراءة تاريخ النسخة الاحتياطية.");
  }
  async saveInstallBannerDismissal(): Promise<InstallBannerDismissalResult> {
    const dismissedAt = this.now();
    /* EXE-002: merge — طابع التحديث يطابق لحظة الإخفاء كما في السلوك القائم. */
    const result = await updateLocalPreferences(
      this.store,
      { installBannerDismissedAt: dismissedAt },
      () => dismissedAt,
    );
    return result.ok
      ? { ok: true, dismissedAt: result.value.installBannerDismissedAt }
      : storageFailure("تعذر حفظ حالة بطاقة التثبيت.");
  }
  /* M6.2 (المرحلة ٦ — تقليص القدرات): قراءة/حفظ القدرات المتوقفة أزيل —
   * مسارات الإنشاء المحروسة بها حُذفت في M6.1 فلم يبقَ للعلم قارئ ولا كاتب. */
  /* ── S03 (UNIT-038 P3.2/UNIT-001 P3.2): تفضيل ما يقدمه المشروع — المصدر
   * الواحد لسؤال البداية في 001 وقسم تفضيلات الاستخدام في 038. الغياب محايد
   * (لا يُفترض منتجات)، والحفظ جزئي عبر بوابة الدمج فلا يُسقط أي حقل آخر. ── */

  async readOfferingPreference(): Promise<OfferingPreferenceResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, offering: result.value?.offeringPreference ?? null }
      : storageFailure("تعذر قراءة تفضيل ما يقدمه مشروعك.");
  }

  /* د6 (27/12/2026): قراءة مفتاح إخفاء المبالغ — الغياب = الإظهار. */
  async readAmountsHidden(): Promise<AmountsHiddenResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, hidden: result.value?.hideAmounts ?? false }
      : storageFailure("تعذر قراءة تفضيل إخفاء المبالغ.");
  }

  /* د6 (27/12/2026): حفظ المفتاح — رقعة عبر بوابة الدمج فلا يُسقط أي حقل آخر. */
  async saveAmountsHidden(hidden: boolean): Promise<AmountsHiddenResult> {
    const result = await updateLocalPreferences(this.store, { hideAmounts: hidden }, this.now);
    return result.ok
      ? { ok: true, hidden: result.value.hideAmounts ?? false }
      : storageFailure("تعذر حفظ تفضيل إخفاء المبالغ.");
  }

  async saveOfferingPreference(offering: OfferingPreference): Promise<OfferingPreferenceResult> {
    /* EXE-002: merge — لا يُمسّ غير حقل تفضيل العرض هذا. */
    const result = await updateLocalPreferences(this.store, { offeringPreference: offering }, this.now);
    return result.ok
      ? { ok: true, offering: result.value.offeringPreference ?? null }
      : storageFailure("تعذر حفظ التفضيل. حاول مرة أخرى.");
  }
  async readLowStockThresholds(): Promise<LowStockThresholdsResult> {
    const result = await this.store.getPreferences();
    return result.ok
      ? { ok: true, thresholds: new Map(Object.entries(result.value?.lowStockThresholdsMilli ?? {})) }
      : storageFailure("تعذر قراءة حدود التنبيه المحلية.");
  }
  async saveLowStockThreshold(
    materialId: string,
    thresholdMilli: number | null,
  ): Promise<LowStockThresholdSaveResult> {
    /* تحقق الحدود نفسها التي يفرضها الدومين على أي كمية معلنة — لا مسار ثانٍ. */
    if (thresholdMilli !== null && (!Number.isSafeInteger(thresholdMilli) || thresholdMilli <= 0))
      return validationFailure("أدخل حدًا موجبًا صحيحًا بوحدة المادة، أو أزل الحد.");
    /* S03 revalidation (§A2): قراءة الخريطة وطابع النسخة في خطوة واحدة ثم
     * الالتزام بفحص CAS على الطابع المقروء — نافذة القراءة-الكتابة داخل
     * هذا الاستدعاء نفسه محروسة: كاتب متزامن على الخريطة نفسها بين قراءتنا
     * والتزامنا يعاد تعارضًا صادقًا (storage_stale) لا سحقًا صامتًا لحدّه.
     * المتصل يعرض الرسالة ويعيد المحاولة بقرار صريح — لا حلقة إعادة هنا. */
    const record = await this.store.getPreferences();
    if (!record.ok) return storageFailure("تعذر قراءة حدود التنبيه المحلية.");
    const current = record.value?.lowStockThresholdsMilli ?? {};
    const next = new Map(Object.entries(current));
    if (thresholdMilli === null) next.delete(materialId);
    else next.set(materialId, thresholdMilli);
    /* بوابة الدمج: لا يُسقط أي كاتب آخر حقولًا قائمة، والطابع المتوقع يحمي
     * الخريطة نفسها من السحق الصامت. */
    const result = await updateLocalPreferences(
      this.store,
      { lowStockThresholdsMilli: Object.fromEntries(next) },
      this.now,
      record.value?.updatedAt ?? null,
    );
    if (!result.ok) {
      return result.code === "storage_stale"
        ? { ok: false, code: "storage_stale", message: result.message }
        : storageFailure("تعذر حفظ حد التنبيه.");
    }
    return { ok: true, thresholds: new Map(Object.entries(result.value.lowStockThresholdsMilli ?? {})) };
  }
}

export type BrowserPersistenceReading = { state: PersistentStorageState; title: string; text: string };

/** P-01 layer 0 read, exposed here so pages never import the storage layer directly. */
export async function readBrowserPersistence(): Promise<BrowserPersistenceReading> {
  const state = await readPersistentStorageState();
  return { state, ...persistentStorageCopy(state) };
}
