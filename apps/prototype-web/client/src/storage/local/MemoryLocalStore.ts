/** Test adapter only. It mirrors the LocalStore port without making browser APIs part of application tests. */
/* M6.1 (المرحلة ٦ — جرد الحذف): أُزالت عائلات مانج المالية القديمة من هذا الملف؛ الباقي المخازن الثمانية المحفوظة (قرار D-7/IMPACT §3.3) ومساراتها فقط. */
/* S14 (DOC-023 / العقد المشترك §7.1/§14.1 — أمر ba2ce7b4 §5): إيصالات
 * الأوامر — سجل تاريخي للمنسق داخل اللقطة؛ النوع فقط ثابت هنا. */
import type { CommandReceipt } from "@micro-domain/shared/index.js";
/* S10-MR-001 (أمر S11 — القسم ٥): قرار التزام إنشاء حساب التخطيط النقي —
 * مالك واحد للمهايئين (العهدة بالمفتاح والتعارض الصادق داخل الحد). */
import { decideCostEstimateCreate, findCostEstimateByOperationKey } from "./costEstimateCommitGuard";
import type {
  ActivityProfile,
  AskHistoryEntry,
  CostEstimate,
  FormDraftEnvelope,
  LocalPreferences,
  LocalPreferencesPatch,
  LocalSecurityRecord,
  LocalStoreSnapshot,
  OwnerProfile,
  PreferencesCommitOutcome,
  ProfileRenameCommitOutcome,
  PrototypeLocalStore,
  ReplacementGuard,
  ReplacementIntentRecord,
  ReplacementReceiptRecord,
  RestoreProtectionState,
  RestoreRollbackRecord,
  StorageResult,
} from "./types";
import { ASK_HISTORY_MAX_AGE_MS, ASK_HISTORY_MAX_ENTRIES } from "./askHistory";
/* S02-A: البصمة الكنونية لسياج الاستبدال داخل حد الكتابة، والتطبيع الموحد —
 * المحوّل الذاكري خارج كومة الإقلاع (اختبارات/توافق) فالاستيرادان مباشران. */
import { canonicalSnapshotDigest } from "./snapshotCanonicalization";
import { normalizeSnapshotForReplacement } from "./snapshotNormalization";
/* S03 revalidation (§A2): منطق التزامن المحروس المشترك لسجل التفضيلات —
 * المصدر الواحد للمحوّلين (نمط financialEventCorrectionMessages). */
import { decidePreferencesCommit } from "./preferencesCommit";

const clone = <T>(value: T): T => structuredClone(value);

export class MemoryLocalStore implements PrototypeLocalStore {
  private profile: ActivityProfile | null = null;
  private ownerProfile: OwnerProfile | null = null;
  private preferences: LocalPreferences | null = null;
  /* S14 (DOC-023 / UNIT-002): إيصالات الأوامر في الذاكرة — تطابق المتصفح
   * اختبارًا وسلوكًا؛ سجل تاريخي داخل اللقطة كإخوته. */
  private commandReceipts = new Map<string, CommandReceipt>();
  private costEstimates = new Map<string, CostEstimate>();
  /* المجموعة ٥ (الاستمرارية): مسودات النماذج وسجل القفل — خارج اللقطة في
   * المتصفح؛ هنا أيضًا لا تدخل readSnapshot/replaceSnapshot فتطابق الاستعادة. */
  private formDrafts = new Map<string, FormDraftEnvelope>();
  /* الملحق §10.2-7-2 (قرار المالك 2026-11-22): سجل اسأل المحلي النصي —
   * حالة الذاكرة المستقلة ككل مخازن المحوّل الذاكري؛ خارج اللقطة والتصدير. */
  private askHistory = new Map<string, AskHistoryEntry>();
  private security: LocalSecurityRecord | null = null;
  /* S02-A (SH-02/SH-03): حالة حماية الاستبدال في الذاكرة — تطابق قاعدة
   * الحماية المنفصلة في المتصفح سلوكًا وعقدًا (قراءة واحدة، وعمليات ذرّية
   * ببنية أحادية الخيط)؛ للتوافق الاختباري للمهايئين لا للاستمرار. */
  private dataGeneration = 0;
  private replacementIntent: ReplacementIntentRecord | null = null;
  private replacementReceipt: ReplacementReceiptRecord | null = null;
  private activeRollback: RestoreRollbackRecord | null = null;
  private pendingRollback: RestoreRollbackRecord | null = null;
  async getProfile(): Promise<StorageResult<ActivityProfile | null>> {
    return { ok: true, value: this.profile ? clone(this.profile) : null };
  }
  async saveProfile(profile: ActivityProfile): Promise<StorageResult<ActivityProfile>> {
    this.profile = clone(profile);
    return { ok: true, value: clone(profile) };
  }
  /* U001-IR-002 (مراجعة مستقلة 2026-10-18): نفس عقد محوّل IndexedDB — إنشاء
   * أول فقط ذرّيًا: الفحص والكتابة في خطوة متزامنة واحدة (لا فجوة تزامن في
   * بنية الذاكرة أحادية الخيط) فلا يطمس استدعاء متزامن أول هوية منشأة. */
  async commitProfileCreate(
    profile: ActivityProfile,
  ): Promise<StorageResult<{ profile: ActivityProfile; reused: boolean }>> {
    const stored = this.profile;
    if (stored) return { ok: true, value: { profile: clone(stored), reused: true } };
    this.profile = clone(profile);
    return { ok: true, value: { profile: clone(profile), reused: false } };
  }
  /* S03 (UNIT-039 B2/عقد §17): نفس عقد محوّل IndexedDB — تعديل الاسم بفحص
   * حي للنسخة في خطوة متزامنة واحدة (لا فجوة تزامن في بنية الذاكرة أحادية
   * الخيط): تطابق updatedAt المتوقع يكتب التسمية الجديدة، واختلافه أو غياب
   * الملف يعيد الحالة الحالية كتعارض بلا كتابة — لا سحق للاسم الأحدث ولا
   * إنشاء من مسار التعديل. */
  async commitProfileRename(
    profile: ActivityProfile,
    expectedUpdatedAt: string,
  ): Promise<StorageResult<ProfileRenameCommitOutcome>> {
    const stored = this.profile;
    if (!stored || stored.updatedAt !== expectedUpdatedAt) {
      return { ok: true, value: { profile: stored ? clone(stored) : null, outcome: "conflict" } };
    }
    this.profile = clone(profile);
    return { ok: true, value: { profile: clone(profile), outcome: "renamed" } };
  }
  async getOwnerProfile(): Promise<StorageResult<OwnerProfile | null>> {
    return { ok: true, value: this.ownerProfile ? clone(this.ownerProfile) : null };
  }
  async saveOwnerProfile(profile: OwnerProfile): Promise<StorageResult<OwnerProfile>> {
    this.ownerProfile = clone(profile);
    return { ok: true, value: clone(profile) };
  }
  async getPreferences(): Promise<StorageResult<LocalPreferences | null>> {
    return { ok: true, value: this.preferences ? clone(this.preferences) : null };
  }
  async savePreferences(preferences: LocalPreferences): Promise<StorageResult<LocalPreferences>> {
    this.preferences = clone(preferences);
    return { ok: true, value: clone(preferences) };
  }
  /* S03 revalidation (§A2): نفس عقد محوّل IndexedDB — القراءة والدمج
   * والكتابة في خطوة متزامنة واحدة (لا فجوة تزامن في بنية الذاكرة أحادية
   * الخيط): الرقعة تُطبَّق فوق السجل الحي داخل الخطوة نفسها فلا يبني أي
   * كاتب سجله من لقطة متقادمة، وفحص CAS الحي (عند تمرير طابع متوقع)
   * يعيد الحالة الحية كتعارض صادق بلا كتابة. المنطق المشترك من
   * preferencesCommit.ts (المصدر الواحد للمحوّلين). */
  async commitPreferencesUpdate(
    patch: LocalPreferencesPatch,
    expectedUpdatedAt: string | null,
    timestamp: string,
  ): Promise<StorageResult<PreferencesCommitOutcome>> {
    const decision = decidePreferencesCommit(
      this.preferences ? clone(this.preferences) : null,
      patch,
      expectedUpdatedAt,
      timestamp,
    );
    if (decision.outcome === "conflict") {
      return { ok: true, value: { outcome: "conflict", live: decision.live ? clone(decision.live) : null } };
    }
    this.preferences = clone(decision.write);
    return { ok: true, value: { outcome: decision.outcome, preferences: clone(decision.write) } };
  }
  async getFormDraft(id: string): Promise<StorageResult<FormDraftEnvelope | null>> {
    const draft = this.formDrafts.get(id);
    return { ok: true, value: draft ? clone(draft) : null };
  }
  async saveFormDraft(draft: FormDraftEnvelope): Promise<StorageResult<FormDraftEnvelope>> {
    this.formDrafts.set(draft.id, clone(draft));
    return { ok: true, value: clone(draft) };
  }
  async deleteFormDraft(id: string): Promise<StorageResult<null>> {
    this.formDrafts.delete(id);
    return { ok: true, value: null };
  }
  /* المجموعة ٥ (التحصين الكامل): تعداد ومسح المسودات العابرة — تُعاد نسخة
   * مستقلة كما في كل قراءة فلا يتسرب كائن حي إلى المستدعي. */
  async listFormDrafts(): Promise<StorageResult<readonly FormDraftEnvelope[]>> {
    /* الأحدث أولًا — مطابقة محوّل IndexedDB حرفيًا (updatedAt تنازليًا). */
    const listed = Array.from(this.formDrafts.values(), draft => clone(draft)).sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt),
    );
    return { ok: true, value: listed };
  }
  async clearFormDrafts(): Promise<StorageResult<null>> {
    this.formDrafts.clear();
    return { ok: true, value: null };
  }
  /* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): سجل اسأل
   * المحلي عند حد التخزين الذاكي — نفس سياسة محوّل IndexedDB حرفيًا:
   * التقليم إلى ٢١ يومًا وحد العناصر على كل قراءة وحفظ، الأحدث أولًا، نسخة
   * مستقلة للمستدعي، ولا يغادر الجهاز أبدًا. */
  private pruneAskHistory(now: number): void {
    const cutoff = now - ASK_HISTORY_MAX_AGE_MS;
    for (const [id, entry] of this.askHistory) {
      if (entry.askedAt <= cutoff) this.askHistory.delete(id);
    }
    if (this.askHistory.size <= ASK_HISTORY_MAX_ENTRIES) return;
    const oldest = Array.from(this.askHistory.values())
      .sort((left, right) => left.askedAt - right.askedAt)
      .slice(0, this.askHistory.size - ASK_HISTORY_MAX_ENTRIES);
    for (const entry of oldest) this.askHistory.delete(entry.id);
  }
  async listAskHistory(now: number, account?: string): Promise<StorageResult<readonly AskHistoryEntry[]>> {
    this.pruneAskHistory(now);
    const listed = Array.from(this.askHistory.values(), entry => clone(entry))
      .filter(entry => entry.askedAt > now - ASK_HISTORY_MAX_AGE_MS)
      /* ح7: بمحادثات حساب واحد حين يُحدَّد؛ والقديم بلا حساب لا يُعرض له. */
      .filter(entry => account === undefined || entry.account === account)
      .sort((left, right) => right.askedAt - left.askedAt)
      .slice(0, ASK_HISTORY_MAX_ENTRIES);
    return { ok: true, value: listed };
  }
  async saveAskHistoryEntry(entry: AskHistoryEntry, now: number): Promise<StorageResult<AskHistoryEntry>> {
    this.askHistory.set(entry.id, clone(entry));
    /* التقليم بعد الحفظ: النافذة وحد العناصر يُنفَّذان على الحالة الجديدة. */
    this.pruneAskHistory(now);
    return { ok: true, value: clone(entry) };
  }
  async deleteAskHistoryEntry(id: string): Promise<StorageResult<null>> {
    this.askHistory.delete(id);
    return { ok: true, value: null };
  }
  async clearAskHistory(account?: string): Promise<StorageResult<null>> {
    for (const [id, entry] of this.askHistory)
      if (account === undefined || entry.account === account) this.askHistory.delete(id);
    return { ok: true, value: null };
  }
  async getLocalSecurity(): Promise<StorageResult<LocalSecurityRecord | null>> {
    return { ok: true, value: this.security ? clone(this.security) : null };
  }
  async saveLocalSecurity(security: LocalSecurityRecord): Promise<StorageResult<LocalSecurityRecord>> {
    this.security = clone(security);
    return { ok: true, value: clone(security) };
  }
  async deleteLocalSecurity(): Promise<StorageResult<null>> {
    this.security = null;
    return { ok: true, value: null };
  }
  /* S02-A (SH-02/SH-03): حماية الاستبدال الدائمة في الذاكرة — نفس عقد قاعدة
   * الحماية المنفصلة: لا نية بلا نسخة رجوع معلقة، ولا ترقية نسخة نشطة إلا
   * مع التزام وصك جيل، ومحاولة فاشلة لا تمس النسخة الجيدة أبدًا. */
  async getDataGeneration(): Promise<StorageResult<number>> {
    return { ok: true, value: this.dataGeneration };
  }
  async readRestoreProtection(): Promise<StorageResult<RestoreProtectionState>> {
    return {
      ok: true,
      value: {
        generation: this.dataGeneration,
        intent: this.replacementIntent ? clone(this.replacementIntent) : null,
        receipt: this.replacementReceipt ? clone(this.replacementReceipt) : null,
        activeRollback: this.activeRollback ? clone(this.activeRollback) : null,
        pendingRollback: this.pendingRollback ? clone(this.pendingRollback) : null,
      },
    };
  }
  async beginReplacementIntent(
    pending: RestoreRollbackRecord,
    intent: ReplacementIntentRecord,
  ): Promise<StorageResult<null>> {
    /* سياج النية الواحدة — نفس شرط القاعدة المنفصلة داخل الحد. */
    if (this.replacementIntent !== null) {
      return {
        ok: false,
        code: "replacement_intent_busy",
        message: "توجد عملية استعادة أخرى جارية. انتظر اكتمالها.",
      };
    }
    this.pendingRollback = clone(pending);
    this.replacementIntent = clone(intent);
    return { ok: true, value: null };
  }
  async commitReplacementIntent(
    generation: number,
    receipt: ReplacementReceiptRecord,
    resolvedAt: string,
  ): Promise<StorageResult<null>> {
    if (this.pendingRollback !== null) {
      this.activeRollback = this.pendingRollback;
      this.pendingRollback = null;
    }
    this.replacementReceipt = { ...clone(receipt), committedAt: resolvedAt };
    this.replacementIntent = null;
    this.dataGeneration = generation;
    return { ok: true, value: null };
  }
  async abortReplacementIntent(): Promise<StorageResult<null>> {
    this.pendingRollback = null;
    this.replacementIntent = null;
    return { ok: true, value: null };
  }
  /** إيصالات الأوامر — الأحدث تسجيلًا أولًا. */
  async listCommandReceipts(): Promise<StorageResult<readonly CommandReceipt[]>> {
    const receipts = Array.from(this.commandReceipts.values()).sort(
      (left, right) => right.recordedAt.localeCompare(left.recordedAt) || left.id.localeCompare(right.id),
    );
    return { ok: true, value: receipts.map(clone) };
  }

  async getCommandReceipt(commandId: string): Promise<StorageResult<CommandReceipt | null>> {
    const existing = this.commandReceipts.get(commandId);
    return { ok: true, value: existing ? clone(existing) : null };
  }
  async readSnapshot(): Promise<StorageResult<LocalStoreSnapshot>> {
    return {
      ok: true,
      value: {
        profile: this.profile ? clone(this.profile) : null,
        ownerProfile: this.ownerProfile ? clone(this.ownerProfile) : null,
        preferences: this.preferences ? clone(this.preferences) : null,
        costEstimates: Array.from(this.costEstimates.values()).map(clone),
        commandReceipts: Array.from(this.commandReceipts.values()).map(clone),
      },
    };
  }
  async replaceSnapshot(
    snapshot: LocalStoreSnapshot,
    guard?: ReplacementGuard,
  ): Promise<StorageResult<LocalStoreSnapshot>> {
    /* S02-A (SH-03): سياج الاستبدال داخل حد الكتابة — البنية أحادية الخيط
     * هنا فالقراءة والمقارنة والكتابة خطوة متزامنة واحدة لا فجوة تزامن؛
     * الذاكرة تطابق عقد IndexedDB (المقارنة قبل أي مسح، والرفض بلا كتابة). */
    if (guard) {
      const current = await this.readSnapshot();
      if (!current.ok) return current;
      if (canonicalSnapshotDigest(current.value) !== guard.expectedSnapshotDigest) {
        return {
          ok: false,
          code: "replacement_context_stale",
          message: "تغيّرت بيانات هذا الجهاز بعد المراجعة، فأُلغيت الاستعادة. راجع النسخة مرة أخرى.",
        };
      }
    }
    const safe = clone(normalizeSnapshotForReplacement(snapshot));
    this.profile = safe.profile;
    this.ownerProfile = safe.ownerProfile ?? null;
    this.preferences = safe.preferences;
    this.costEstimates = new Map((safe.costEstimates ?? []).map(estimate => [estimate.id, estimate]));
    this.commandReceipts = new Map((safe.commandReceipts ?? []).map(receipt => [receipt.id, receipt]));
    /* S02-A (عقد ٠٤٤ §16.5): مسح المسودات العابرة داخل الحد نفسه — الخطوة
     * المتزامنة الواحدة هي الحد الذرّي هنا؛ وإعادة المسودات المعزولة (مسار
     * استرجاع النسخة السابقة وحده) في الخطوة نفسها مع اللقطة القديمة. */
    this.formDrafts = new Map((guard?.restoreFormDrafts ?? []).map(draft => [draft.id, clone(draft)]));
    return { ok: true, value: clone(safe) };
  }
  async listCostEstimates(): Promise<StorageResult<readonly CostEstimate[]>> {
    return {
      ok: true,
      value: Array.from(this.costEstimates.values())
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
        .map(clone),
    };
  }
  async getCostEstimate(id: string): Promise<StorageResult<CostEstimate | null>> {
    const estimate = this.costEstimates.get(id);
    return { ok: true, value: estimate ? clone(estimate) : null };
  }
  async saveCostEstimate(estimate: CostEstimate): Promise<StorageResult<CostEstimate>> {
    this.costEstimates.set(estimate.id, clone(estimate));
    return { ok: true, value: clone(estimate) };
  }
  /* S10-MR-001 (أمر S11 — القسم ٥): التزام إنشاء حساب التخطيط في خطوة
   * متزامنة واحدة (لا فجوة تزامن في بنية الذاكرة أحادية الخيط) — البحث
   * بمفتاح النية والقرار والكتابة معًا عبر نواة القرار المشتركة مع محوّل
   * IndexedDB حرفيًا: نداءان متزامنان بمفتاح النية نفسه لا ينشئان حسابين
   * (الأول يُكتب والثاني يعيد المحفوظ نفسه reused)، ومدخلات مختلفة بمفتاح
   * مقيم تُرفض بـ storage_stale بلا أي كتابة، وبلا مفتاح كتابة مباشرة. */
  async commitCostEstimateCreate(
    estimate: CostEstimate,
  ): Promise<StorageResult<{ estimate: CostEstimate; reused: boolean }>> {
    const liveByOperationKey =
      estimate.createdOperationKey == null
        ? null
        : findCostEstimateByOperationKey(
            Array.from(this.costEstimates.values()),
            estimate.createdOperationKey,
          );
    const decision = decideCostEstimateCreate(liveByOperationKey, estimate);
    if (decision.kind === "reject") return { ok: false, code: decision.code, message: decision.message };
    if (decision.kind === "reuse")
      return { ok: true, value: { estimate: clone(decision.estimate), reused: true } };
    this.costEstimates.set(estimate.id, clone(estimate));
    return { ok: true, value: { estimate: clone(estimate), reused: false } };
  }
  async deleteCostEstimate(id: string): Promise<StorageResult<null>> {
    this.costEstimates.delete(id);
    return { ok: true, value: null };
  }
}
