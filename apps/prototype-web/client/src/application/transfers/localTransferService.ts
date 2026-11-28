/* M6.1 (المرحلة ٦): المظروف المحلي انكمش إلى العائلات الخمس الباقية (قرار D-1/S6)؛ الإصدار 35 يرفض النسخ الأقدم صراحةً — لا ترحيل بيانات. */
/** Slice 5 transfer boundary: parse and validate first; only an explicit confirmation may replace local IndexedDB state. */
import { appIdentity } from "@/application/identity/buildIdentity";
import {
  localExportFormat,
  localExportVersion,
  localSchemaVersion,
  type FormDraftEnvelope,
  type LocalExportFile,
  type LocalStoreSnapshot,
  type PrototypeLocalStore,
  type ReplacementCommandType,
  type RestoreRollbackRecord,
} from "@/storage/local/types";
import { syncSha256Hex } from "@/lib/syncSha256";
import { canonicalSnapshotDigest } from "@/storage/local/snapshotCanonicalization";
import {
  runProtectedReplacement,
  resolvePendingReplacementIntent,
  type ReplacementFailureCode,
  type VerifiedBackupBuilder,
} from "./replacementProtectionProtocol";
import { isDate, isRecord } from "./transferFamilyValidators";
/* S17 (DOC-026 / UNIT-044 — SDF-048): بوابة حدود الموارد تسبق قراءة المحتوى
 * وتحليله — الملف الأكبر من حد التحقق الآمن يُرفض برسالة محددة قبل أي
 * كتابة وقبل JSON.parse نفسه. */
import {
  IMPORT_COUNT_LIMIT_MESSAGE,
  IMPORT_DEPTH_LIMIT_MESSAGE,
  IMPORT_SIZE_LIMIT_MESSAGE,
  importFamilyCountVerdict,
  isWithinImportDepth,
  isWithinImportSizeLimit,
} from "./transferResourceLimits";
import {
  isCurrentPair,
  UNSUPPORTED_EXPORT_VERSION_MESSAGE,
  verifyTransferIntegrity,
} from "./transferEnvelope";
import { exportCountsOf, verifyTransferCounts } from "./transferCounters";
import { verifyTransferArrayFamilies } from "./transferArrayFamilyRoles";
import { migrateTransferSnapshot } from "./transferSnapshotMigrations";
import { validateSnapshot } from "./transferSnapshotValidation";
import {
  findUnknownTopLevelDataKey,
  W2B_UNKNOWN_TOP_LEVEL_DATA_KEY_MESSAGE,
} from "./transferTopLevelDataKeys";
import { STORAGE_ERROR, VALIDATION_ERROR, storageFailure } from "@/application/resultCodes";
import { systemClock, type Clock } from "@/application/time/clock";

/* M6.1 (D-1): ملخص النقل للعائلات الخمس الباقية وحدها. */
export type TransferSummary = {
  profile: boolean;
  ownerProfile: boolean;
  preferences: boolean;
  costEstimates: number;
  commandReceipts: number;
  exportedAt: string;
};
export type TransferPreview = { file: LocalExportFile; summary: TransferSummary };
/* S-2 (R11 W1b / D-10 — R10B-NF-012، قرار المالك OPAQUE_PREPARED_IMPORT):
 * عقد مصدر الاستيراد المُحضّر. `PreparedImport` نوع شفاف (phantom brand):
 * البصمة الرمزية معلنة ambient ولا وجود لها في زمن التشغيل إطلاقًا، والرمز
 * نفسه غير مصدّر فلا يستطيع مستهلك خارجي كتابتها في كائن حرفي. الكائن
 * يبقى `{ file, summary }` كما كان بالضبط؛ الفرق كله في زمن الترجمة:
 * `confirmImport` لا يقبل إلا قيمة خرجت من `prepareImport` — السكّة
 * الوحيدة التي تصبغ القيمة (cast واحد مُوثّق داخلها) — فيفشل تمرير كائن
 * عادي غير مُتحقق منه فشلَ ترجمة، وتُحفظ عقدود التحقق الأحادي والنسخة
 * الاحتياطية قبل الكتابة كما هي بلا أي تمرير تحقق ثانٍ. */
declare const preparedImportBrand: unique symbol;
export type PreparedImport = TransferPreview & { readonly [preparedImportBrand]: "minted-by-prepareImport" };
export type TransferResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: "validation_error" | "storage_error" | ReplacementFailureCode; message: string };
/* S02-A (SH-02 — عقد ٠٤٤ §16 والسجل المشترك §14): سياق نية الاستبدال المربوط
 * بالمراجعة — الجيل وبصمة الحالة الحية لحظة عرض المعاينة، وبصمة الحمولة
 * المُراجَعة نفسها؛ تغيّر أي منها قبل التأكيد يعيد المراجعة (stale_context)
 * ولا يستبدل عملًا أحدث أبدًا. `restoreFormDrafts` لمسار استرجاع النسخة
 * السابقة وحده: المسودات المعزولة تُعاد مع اللقطة القديمة داخل الحد. */
export type RestoreIntentContext = {
  commandType: ReplacementCommandType;
  expectedGeneration: number;
  expectedSnapshotDigest: string;
  payloadDigest: string;
  restoreFormDrafts?: readonly FormDraftEnvelope[];
};
/* الأمر المُراجَع المربوط — يُسكّ حصريًا داخل prepareRestore/prepareRollbackRestore
 * (بصمة السكّ نفسها تُنسخ بالبسط فلا حاجة لموضع سكّ جديد): confirmImport لا
 * يقبل سواه، فلا تأكيد بلا ربط مراجعة حي — فشل ترجمة لا فحص زمن تشغيل. */
export type BoundRestoreIntent = PreparedImport & { intent: RestoreIntentContext };
/* EXE-014 (DATA-001 / AUD-NEW-09): نتيجة الاستعادة الكاملة — الملخص نفسه
 * مع نسخة ما قبل الاستبدال القابلة للاسترجاع، مُنشأة بآلية التصدير المتحقق
 * نفسها قبل أي كتابة؛ تعذّرها يمنع التأكيد فلا يُوهم المستخدم بنجاح آمن. */
export type RestoreResult = TransferSummary & { backup: LocalExportFile };
const fail = <T>(message: string): TransferResult<T> => ({ ok: false, code: VALIDATION_ERROR, message });
function summary(file: LocalExportFile): TransferSummary {
  return {
    profile: file.data.profile !== null,
    ownerProfile: file.data.ownerProfile != null,
    preferences: file.data.preferences !== null,
    costEstimates: file.data.costEstimates?.length ?? 0,
    commandReceipts: file.data.commandReceipts?.length ?? 0,
    exportedAt: file.exportedAt,
  };
}

const appVersion = appIdentity;

export class LocalTransferService {
  constructor(
    private readonly store: PrototypeLocalStore,
    private readonly now: Clock = systemClock,
  ) {}

  async createExport(): Promise<TransferResult<LocalExportFile>> {
    const snapshot = await this.store.readSnapshot();
    if (!snapshot.ok) return storageFailure("تعذر قراءة البيانات المحلية للتصدير. لم يُنشأ ملف.");
    /* المجموعة ٥ (عقد ٣٩ — مظروف النسخة ٢٧): بصمة تكامل وعدادات مضمّنة
     * وإصدار تطبيق — كلها اختيارية للقارئ فتبقى الملفات القديمة مقبولة. */
    return {
      ok: true,
      value: {
        format: localExportFormat,
        version: localExportVersion,
        schemaVersion: localSchemaVersion,
        exportedAt: this.now(),
        data: snapshot.value,
        integrity: {
          algorithm: "sha256" as const,
          digest: syncSha256Hex(JSON.stringify(snapshot.value)),
        },
        counts: exportCountsOf(snapshot.value),
        /* المجموعة ٥ (التحصين الكامل): هوية بناء حقيقية من المصدر
         * المشترك (بايئة التشخيص وبيانات التصدير) — لا ثابت إنشائي بعد
         * اليوم؛ والبائع القديم يعثر في الاختبارات والتطوير المحلي. */
        appVersion,
      },
    };
  }

  prepareImport(text: string): TransferResult<PreparedImport> {
    /* S17 (DOC-026 / UNIT-044 B3/F — SDF-048): الملف الأكبر من حد التحقق
     * الآمن يُرفض أولًا — قبل JSON.parse وقبل أي كتابة — برسالة محددة،
     * فلا يستنفد الجهاز ولا يستورد جزئيًا. الحد شامل عند الحافة بالضبط. */
    if (!isWithinImportSizeLimit(text)) return fail(IMPORT_SIZE_LIMIT_MESSAGE);
    let candidate: unknown;
    try {
      candidate = JSON.parse(text);
    } catch {
      return fail("الملف ليس ملف نسخة صالحًا. بقيت بيانات هذا الجهاز دون تغيير.");
    }
    if (!isRecord(candidate) || candidate.format !== localExportFormat)
      return fail("هذا ليس ملف تصدير Micro المحلي. بقيت بيانات هذا الجهاز دون تغيير.");
    /* المجموعة ١٠ (المرحلة 10-د): بوابات المظروف والعدادات والترحيل في
     * وحداتها الداخلية — نفس المفاتيح والرسائل وترتيب الرفض، بلا أي تغيير. */
    /* M6.1 (S6/D-11): الزوج الحالي وحده مقبول — كل إصدار آخر (النسخ
     * الاحتياطية الأقدم قبل حذف إدارة مانج القديمة) يُرفض صراحةً بلا
     * ترحيل بيانات؛ الرسالة من بوابة المظروف. */
    if (!isCurrentPair(candidate)) return fail(UNSUPPORTED_EXPORT_VERSION_MESSAGE);
    if (!isDate(candidate.exportedAt) || !isRecord(candidate.data))
      return fail("الملف ناقص أو لا يطابق بنية Micro المطلوبة. بقيت بيانات هذا الجهاز دون تغيير.");
    /* MNG-LOCAL-06 (Post-Group 6 Wave 5 / DOC-041): حدود العمق والعدد بعد
     * التحليل وقبل الترحيل/التحقق — تعشيش عميق يُنهك المكدس العودي، وعائلة
     * منتفخة تُنهك الذاكرة؛ الرفض قبل أي كتابة. */
    if (!isWithinImportDepth(candidate)) return fail(IMPORT_DEPTH_LIMIT_MESSAGE);
    const countVerdict = importFamilyCountVerdict(candidate.data);
    if (!countVerdict.ok) return fail(IMPORT_COUNT_LIMIT_MESSAGE);
    /* R2 (M-03/D2، 2026-10-08): خط التحقق كله (بصمة/ترحيل/تحقق/عدادات)
     * محروس برمي مهيكل — أي رمي غير متوقع (مدقق على ملف مصنوع) يعود
     * رفضًا صادقًا بقالب validation_error بدل رسالة «تعذر قراءة الملف»
     * المضللة من الالتقاط العام في الواجهة. الرسالة الأصلية تُضمَّن
     * للتشخيص لا للفرع التشغيلي (لا مستهلك يتفرع على النص — مثبت
     * بالجرد العدائي R2-MF-01 §7). */
    let migrated: unknown;
    try {
      const integrityError = verifyTransferIntegrity(candidate);
      if (integrityError !== null) return fail(integrityError);
      /* R10-B2/RC-1 (+NF-009): بوابة البنية الخام قبل الترحيل — الموجود من
       * كل عائلة مصفوفية يجب أن يكون مصفوفة، وغيابها على الملف الحالي رفض.
       * قبل هذه البوابة كان الترحيل يسوّي كل قيمة معطوبة إلى [] فيمر الملف
       * المُعاد ختمه (بصمة وعدادات معاد حسابهما) وتُغسل العائلات المحذوفة
       * عند الاستبدال. */
      const rawStructureError = verifyTransferArrayFamilies(candidate.data);
      if (rawStructureError !== null) return fail(rawStructureError);
      migrated = migrateTransferSnapshot(candidate.data);
      if (!validateSnapshot(migrated))
        return fail("الملف ناقص أو لا يطابق بنية Micro المطلوبة. بقيت بيانات هذا الجهاز دون تغيير.");
      const countsError = verifyTransferCounts(candidate, migrated);
      if (countsError !== null) return fail(countsError);
    } catch {
      /* MNG-LOCAL-05 (Post-Group 6 Wave 5 / DOC-041): نص الاستثناء الخام لا
       * يُعرض للمستخدم أبدًا — رسالة ثابتة آمنة بلا أي تفاصيل داخلية؛ قرار
       * القبول/الرفض نفسه لم يتغير (الرفض قبل أي كتابة في الحالتين). */
      return fail("الملف لا يطابق بنية Micro المطلوبة فتعذر التحقق منه. بقيت بيانات هذا الجهاز دون تغيير.");
    }
    /* R11 W2b / OD-KEYS — W2-2 (تفعيل 2026-10-16 بالحمولة المعتمدة حرفيًا):
     * رفض مفاتيح data العلوية المجهولة — الموضع بعد بوابة العدادات حصرًا هو
     * الموضع الوحيد الذي أثبت توصيف W2a أنه لا يعيد ترتيب أي من الرفوضات
     * القائمة. لا صدى لاسم المفتاح؛ والرفض قبل أي كتابة.
     * M6.1: الملف المقبول كله «حالي» بعد اليوم فالبوابة بلا استثناء.
     * الحمولة: رمز validation_error (الثابت الكنوني عبر fail) + النص العربي
     * الدقيق في transferTopLevelDataKeys.ts (ملحق الاعتماد append-only). */
    const unknownDataKey = findUnknownTopLevelDataKey(candidate.data);
    if (unknownDataKey !== null) return fail(W2B_UNKNOWN_TOP_LEVEL_DATA_KEY_MESSAGE);
    const file: LocalExportFile = {
      format: localExportFormat,
      version: localExportVersion,
      schemaVersion: localSchemaVersion,
      exportedAt: candidate.exportedAt,
      data: migrated,
      ...(isRecord(candidate.integrity)
        ? { integrity: { algorithm: "sha256" as const, digest: syncSha256Hex(JSON.stringify(migrated)) } }
        : {}),
      /* العدادات تُعاد من البيانات المُرحَّلة نفسها — مطابقة النوع دومًا
       * وصادقة على الملف الخارج مهما كان مصدر الملف الداخل. */
      ...(isRecord(candidate.counts) ? { counts: exportCountsOf(migrated) } : {}),
      ...(typeof candidate.appVersion === "string" ? { appVersion: candidate.appVersion } : {}),
    };
    /* السكّة الوحيدة للسكّ (S-2): هذا الـcast إلى النوع الموسوم هو نقطة الختم
     * الوحيدة في الإنتاج — ممنوع أي cast آخر إلى النوع نفسه خارج prepareImport
     * (يُحرس باختبار مسح المصدر في preparedImport.provenance.test.ts). */
    return { ok: true, value: { file, summary: summary(file) } as PreparedImport };
  }

  async confirmImport(preview: BoundRestoreIntent): Promise<TransferResult<RestoreResult>> {
    /* S02-A (SH-03): الاستبدال المحروس — النسخة الرجوع الدائمة المُتحقق منها
     * تُنشأ داخل البروتوكول قبل أي كتابة (لا قيمة في الذاكرة بعد اليوم)،
     * والنية والسياج والجيل والمآل والإيصال كلها داخل الحد نفسه. تعذّر
     * الحماية يمنع التأكيد ولا يُوهم المستخدم بنجاح آمن. */
    const outcome = await runProtectedReplacement(
      this.store,
      this.now,
      {
        commandType: preview.intent.commandType,
        payload: preview.file.data,
        payloadDigest: preview.intent.payloadDigest,
        summaryJson: JSON.stringify(preview.summary),
        binding: {
          kind: "prepared",
          expectedGeneration: preview.intent.expectedGeneration,
          expectedSnapshotDigest: preview.intent.expectedSnapshotDigest,
        },
        ...(preview.intent.restoreFormDrafts !== undefined
          ? { restoreFormDrafts: preview.intent.restoreFormDrafts }
          : {}),
      },
      LocalTransferService.verifiedBackupBuilder(this),
    );
    if (outcome.status === "replayed") {
      /* نفس الأمر والحمولة بعد إيصال ملتزم (أو نية حُسمت التزامًا) — نتيجة
       * الأصل تعاد بلا أثر ثانٍ (SDF-037/042). */
      let originalSummary: TransferSummary;
      try {
        originalSummary = JSON.parse(outcome.summaryJson) as TransferSummary;
      } catch {
        return {
          ok: false,
          code: "storage_error",
          message: "تعذر قراءة نتيجة الأمر الأصلية من سجل الحماية — لم يُكتب شيء؛ أعد المحاولة.",
        };
      }
      return { ok: true, value: { ...originalSummary, backup: outcome.backup } };
    }
    if (outcome.status === "committed") {
      return { ok: true, value: { ...preview.summary, backup: outcome.backup } };
    }
    return { ok: false, code: outcome.code, message: outcome.message };
  }

  /* S02-A: تجهيز استعادة مربوط بالمراجعة — المعاينة تُربط بالجيل وبصمة الحالة
   * الحية لحظة عرضها؛ التأكيد لا يقبل إلا أمرًا مربوطًا، وتغيّر البيانات
   * بعده يعيد المراجعة. أي نية قائمة من محاولة منهارة تُحسم هنا أولًا. */
  async prepareRestore(text: string): Promise<TransferResult<BoundRestoreIntent>> {
    const prepared = this.prepareImport(text);
    if (!prepared.ok) return prepared;
    return this.bindRestoreIntent(prepared.value, "restore");
  }

  /* S02-A (عقد ٠٤٤ B4.4): تجهيز استرجاع النسخة السابقة الدائمة — من قاعدة
   * الحماية نفسها لا من حالة واجهة، فيصمد بعد الإغلاق وإعادة التحميل؛
   * معاينته وتأكيده وحماية الحالي الذي سيُستبدل بنفس خدمة الاستعادة. */
  async prepareRollbackRestore(): Promise<TransferResult<BoundRestoreIntent>> {
    const protection = await this.store.readRestoreProtection();
    if (!protection.ok) return storageFailure(protection.message);
    if (protection.value.intent !== null) {
      const resolution = await resolvePendingReplacementIntent(this.store, this.now, protection.value);
      if (resolution.status === "error")
        return { ok: false, code: resolution.code, message: resolution.message };
      if (resolution.status === "unresolved")
        return { ok: false, code: "outcome_unknown", message: resolution.message };
    }
    const afterResolution = await this.store.readRestoreProtection();
    if (!afterResolution.ok) return storageFailure(afterResolution.message);
    const rollback = afterResolution.value.activeRollback;
    if (rollback === null)
      return {
        ok: false,
        code: "validation_error",
        message: "لا توجد نسخة سابقة محفوظة على هذا الجهاز بعد — لا ما يُسترجع.",
      };
    const prepared = this.prepareImport(JSON.stringify(rollback.file));
    if (!prepared.ok) return prepared;
    return this.bindRestoreIntent(prepared.value, "rollback-restore", rollback.drafts);
  }

  private async bindRestoreIntent(
    prepared: PreparedImport,
    commandType: ReplacementCommandType,
    restoreFormDrafts?: readonly FormDraftEnvelope[],
  ): Promise<TransferResult<BoundRestoreIntent>> {
    const live = await this.store.readSnapshot();
    if (!live.ok) return storageFailure(live.message);
    const protection = await this.store.readRestoreProtection();
    if (!protection.ok) return storageFailure(protection.message);
    return {
      ok: true,
      value: {
        ...prepared,
        intent: {
          commandType,
          expectedGeneration: protection.value.generation,
          expectedSnapshotDigest: canonicalSnapshotDigest(live.value),
          payloadDigest: canonicalSnapshotDigest(prepared.file.data),
          ...(restoreFormDrafts !== undefined ? { restoreFormDrafts } : {}),
        },
      },
    };
  }

  /* S02-A: حالة حماية الاستبدال للواجهة — النسخة السابقة الدائمة (تُقرأ من
   * القاعدة فتصمد بعد إعادة التحميل) وأي نية غير محسومة تُعرض بصدق. */
  async readRestoreStatus(): Promise<
    TransferResult<{ generation: number; rollbackCreatedAt: string | null; unresolvedIntent: boolean }>
  > {
    let protection = await this.store.readRestoreProtection();
    if (!protection.ok) return storageFailure(protection.message);
    if (protection.value.intent !== null) {
      const resolution = await resolvePendingReplacementIntent(this.store, this.now, protection.value);
      if (resolution.status === "error")
        return { ok: false, code: resolution.code, message: resolution.message };
      protection = await this.store.readRestoreProtection();
      if (!protection.ok) return storageFailure(protection.message);
    }
    return {
      ok: true,
      value: {
        generation: protection.value.generation,
        rollbackCreatedAt: protection.value.activeRollback?.createdAt ?? null,
        unresolvedIntent: protection.value.intent !== null,
      },
    };
  }

  /* S02-A: النسخة السابقة الدائمة نفسها (ملف + مسودات معزولة) — للتنزيل
   * اليدوي من الواجهة؛ قراءة خالصة بلا أي أثر. */
  async readActiveRollback(): Promise<TransferResult<RestoreRollbackRecord | null>> {
    const protection = await this.store.readRestoreProtection();
    if (!protection.ok) return storageFailure(protection.message);
    return { ok: true, value: protection.value.activeRollback };
  }

  /** نسخة مُتحقق منها (P-01): يُعاد تحليل الملف دورة كاملة قبل إعلان جهوزيته. */
  async createVerifiedExport(): Promise<TransferResult<{ file: LocalExportFile; summary: TransferSummary }>> {
    const created = await this.createExport();
    if (!created.ok) return created;
    const serialized = JSON.stringify(created.value, null, 2);
    const roundTrip = this.prepareImport(serialized);
    if (!roundTrip.ok)
      return {
        ok: false,
        code: VALIDATION_ERROR,
        message:
          "أنشئ الملف لكن التحقق منه فشل؛ لا تعتمد عليه نسخة احتياطية. أنشئ نسخة جديدة قبل أي خطوة مدمّرة.",
      };
    return { ok: true, value: { file: roundTrip.value.file, summary: roundTrip.value.summary } };
  }

  /** لقطة فارغة معلنة — تُستخدم حصرًا من بوابة «ابدأ من جديد» بعد نسخة مُتحقق منها. */
  static emptySnapshot(): LocalStoreSnapshot {
    return {
      profile: null,
      ownerProfile: null,
      preferences: null,
      /* M6.1 (D-1): اللقطة الفارغة للعائلات الخمس الباقية — لا اختراع تاريخ. */
      costEstimates: [],
      commandReceipts: [],
    };
  }

  /** «ابدأ من جديد»: استبدال ذرّي محروس بلقطة فارغة — النسخة الرجوع الدائمة
   * والنية والسياج والجيل كلها داخل حد البروتوكول نفسه؛ لا يمس أي بيانات
   * قبل نجاح المعاملة، ومسودات النماذج تُمسح في الحد ذاته لا بعده. */
  async resetAll(): Promise<TransferResult<null>> {
    const empty = LocalTransferService.emptySnapshot();
    const outcome = await runProtectedReplacement(
      this.store,
      this.now,
      {
        commandType: "reset",
        payload: empty,
        payloadDigest: canonicalSnapshotDigest(empty),
        summaryJson: JSON.stringify({ commandType: "reset" }),
        binding: { kind: "at-call" },
      },
      LocalTransferService.verifiedBackupBuilder(this),
    );
    if (outcome.status === "blocked") {
      /* رسالة التصفير الصادقة الخاصة به — المآل نفسه من البروتوكول. */
      const message =
        outcome.code === "storage_error"
          ? "تعذر بدء مشروع جديد؛ بياناتك الحالية كما هي دون تغيير."
          : outcome.message;
      return { ok: false, code: outcome.code, message };
    }
    return { ok: true, value: null };
  }

  /* S02-A: باني النسخة الرجوع المُتحقق منها — التحقق الدائري الكامل من أدوات
   * الخدمة نفسها؛ يُمرَّر للبروتوكول (وللإدخال الافتتاحي من جذر التركيب). */
  static verifiedBackupBuilder(service: LocalTransferService): VerifiedBackupBuilder {
    return async () => {
      const verified = await service.createVerifiedExport();
      if (!verified.ok) return { ok: false, code: verified.code, message: verified.message };
      return { ok: true, file: verified.value.file };
    };
  }
}
