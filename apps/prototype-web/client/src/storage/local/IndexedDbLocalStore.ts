/** Browser persistence adapter. React never imports this module and financial policy lives above it. */
/* M6.1 (المرحلة ٦ — جرد الحذف): أُزالت عائلات مانج المالية القديمة من هذا الملف؛ الباقي المخازن الثمانية المحفوظة (قرار D-7/IMPACT §3.3) ومساراتها فقط. */
/* S14 (DOC-023 / العقد المشترك §7.1/§14.1): إيصالات الأوامر — سجل تاريخي
 * للمنسق. النوع فقط ثابت هنا؛ القراءة الخفيفة عند حد التخزين مباشرة. */
import type { CommandReceipt } from "@micro-domain/shared/index.js";
import {
  localOwnerProfileId,
  localSecurityId,
  type ActivityProfile,
  type AskHistoryEntry,
  type CostEstimate,
  type FormDraftEnvelope,
  type LocalPreferences,
  type LocalPreferencesPatch,
  type LocalSecurityRecord,
  type LocalStoreSnapshot,
  type OwnerProfile,
  type PreferencesCommitOutcome,
  type ProfileRenameCommitOutcome,
  type PrototypeLocalStore,
  type ReplacementGuard,
  type ReplacementIntentRecord,
  type ReplacementReceiptRecord,
  type RestoreProtectionState,
  type RestoreRollbackRecord,
  type StorageResult,
} from "./types";
/* S03 revalidation (§A2): منطق التزامن المحروس المشترك لسجل التفضيلات —
 * المصدر الواحد للمحوّلين (نمط financialEventCorrectionMessages). */
import { decidePreferencesCommit } from "./preferencesCommit";
/* S10-MR-001 (أمر S11 — القسم ٥): قرار التزام إنشاء حساب التخطيط النقي —
 * مالك واحد للمهايئين (العهدة بالمفتاح والتعارض الصادق داخل الحد). */
import { decideCostEstimateCreate, findCostEstimateByOperationKey } from "./costEstimateCommitGuard";
import {
  askHistoryStore,
  commandReceiptStore,
  costEstimateStore,
  formDraftStore,
  ownerProfileStore,
  preferencesStore,
  profileStore,
  securityStore,
} from "./indexedDbStores";
import { ASK_HISTORY_MAX_AGE_MS, ASK_HISTORY_MAX_ENTRIES } from "./askHistory";
import { connection, failure, guardedSuccessListener } from "./indexedDbLifecycle";
import { deleteOne, listAll, readOne, writeOne } from "./indexedDbPrimitives";
import { readIndexedDbSnapshot, replaceIndexedDbSnapshot } from "./indexedDbSnapshot";
/* S02-A (SH-02/SH-03): محرك قاعدة حماية الاستبدال المنفصلة يُحمَّل كسولًا —
 * عمليات الحماية كلها تُستدعى من بروتوكول الاستبدال (شظية النقل الكسولة)
 * فلا reason لدخوله كومة إقلاع المحوّل؛ الاستيراد الكسول داخل الأساليب
 * غير المتزامنة آمن تمامًا (لا معاملة قيد التنفيذ هنا — لكل عملية معاملتها
 * الخاصة في قاعدة الحماية المنفصلة). */
type RestoreProtectionEngine = typeof import("./restoreProtectionStore");
let protectionEngine: Promise<RestoreProtectionEngine> | null = null;
/* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): تقليم سجل
 * اسأل المحلي — حذف ما تجاوز الـ٢١ يومًا عبر فهرس askedAt في معاملة
 * مستقلة قبل كل قراءة/حفظ (حد الاستبقاء يُنفَّذ عند حد التخزين؛ فشل
 * التقليم لا يمنع العملية الأساسية — القراءة تُرشِّح بالنافذة أيضًا). */
async function purgeAskHistoryExpired(now: number): Promise<void> {
  const database = await connection();
  await new Promise<void>(resolve => {
    const transaction = database.transaction(askHistoryStore, "readwrite");
    const index = transaction.objectStore(askHistoryStore).index("askedAt");
    const range = IDBKeyRange.upperBound(now - ASK_HISTORY_MAX_AGE_MS, true);
    const request = index.openCursor(range);
    /* R9-GA-F7: مستمع النجاح محروس — أي فشل في حذف المنتهي يُبتلع بصدق
     * (القراءة تُرشِّح بالنافذة أيضًا فلا يُعاد أبدًا ما تجاوز الـ٢١ يومًا). */
    request.onsuccess = () => {
      try {
        const cursor = request.result;
        if (cursor === null) return;
        cursor.delete();
        cursor.continue();
      } catch {
        /* الفشل هنا لا يفسد العملية الأساسية — الحد يُطبَّق مرة أخرى
         * عند القراءة/الحفظ التاليين داخل نافذة التصفية. */
      }
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
    transaction.onabort = () => resolve();
  });
}
function loadProtectionEngine(): Promise<RestoreProtectionEngine> {
  protectionEngine ??= import("./restoreProtectionStore");
  return protectionEngine;
}
/* R9-GA-F7 (استمرار R9 — تحصين مسارات الكتابة داخل مستمعات النجاح): كل طلب
 * كتابة (put/add/delete) يُرتَّب داخل مستمع onsuccess كان يعتمد نجاحه على
 * معالجة المحرك لاستثناء يرميه المستمع نفسه (DataCloneError مثلًا): المواصفة
 * (IndexedDB 3.0 §5.9) تُحبِط المعاملة عند رمي المستمع لكن بحمولة AbortError
 * بديلة تفقد الخطأ الأصلي، وأي محرك لا يحترم الراية القديمة يترك المعاملة
 * تكتمل فيُنجَح وعدٌ لقيمة لم تُكتب. التحصين الموحّد في كل مستمع كتابة أدناه:
 * مغلف guardedSuccessListener يلتقط أي رمي متزامن من جسم المستمع قبل وصوله
 * إلى المحرك ويسلّمه إلى failFromListener المحلي الذي يثبّت النتيجة المعلقة
 * بالخطأ الأصلي أولًا ثم يُحبِط المعاملة إحباطًا محرسًا (فإما onabort يسلّم
 * الفشل الأصلي، وإما المعاملة انتهت فعلًا فيُسلَّم الفشل مباشرة) — نفس نمط
 * معالجات onerror القائمة ونمط R9-GA-F1 في replaceIndexedDbSnapshot؛ لا
 * تغيير في ترتيب الطلبات ولا في بصمة أي معاملة ولا في أكواد/رسائل الفشل. */

/* المجموعة ١٠ (المرحلة 10-ب): دورة الحياة والترحيلات والبدائيات فُكّكت إلى
 * وحدات داخلية خلف الواجهة نفسها — أسماء المخازن وسجلاتها ورقم المخطط 35
 * وبصمة كل معاملة كما هي؛ منافس الاختبار تُعاد تصديرها من هنا بلا تغيير. */
export { __cachedConnectionForTesting, __openDatabaseForTesting } from "./indexedDbLifecycle";

export class IndexedDbLocalStore implements PrototypeLocalStore {
  getProfile() {
    return readOne<ActivityProfile>(profileStore, "local-profile");
  }
  saveProfile(profile: ActivityProfile) {
    return writeOne(profileStore, profile);
  }
  /* U001-IR-002 (مراجعة مستقلة 2026-10-18): إنشاء ملف الهوية داخل معاملة
   * واحدة — القراءة والكتابة معًا (نفس عقد commitScheduleCreate وبنيته)
   * فلا تُنشئ نافذتان متزامنتان هويتين ولا تطمس الثانية الأولى: الحاضر
   * يُعاد كما هو بلا كتابة، والغياب يُنشأ مرة واحدة بمفتاح المصدر الثابت. */
  async commitProfileCreate(
    profile: ActivityProfile,
  ): Promise<StorageResult<{ profile: ActivityProfile; reused: boolean }>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction([profileStore], "readwrite");
        const profiles = transaction.objectStore(profileStore);
        let pending: StorageResult<{ profile: ActivityProfile; reused: boolean }> | null = null;
        const finish = (result: StorageResult<{ profile: ActivityProfile; reused: boolean }>) => {
          resolve(result);
        };
        const failFromListener = (error: unknown) => {
          pending = failure(error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        const storedRequest = profiles.get("local-profile");
        storedRequest.onerror = () => {
          pending = failure(storedRequest.error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        storedRequest.onsuccess = guardedSuccessListener(failFromListener, () => {
          const stored = storedRequest.result as ActivityProfile | undefined;
          if (stored) {
            pending = { ok: true, value: { profile: stored, reused: true } };
            try {
              transaction.abort();
            } catch {
              if (pending) finish(pending);
            }
            return;
          }
          profiles.put(profile);
        });
        transaction.onerror = () => {
          if (!pending) pending = failure(transaction.error, database);
        };
        transaction.onabort = () => finish(pending ?? failure(transaction.error, database));
        transaction.oncomplete = () => finish({ ok: true, value: { profile, reused: false } });
      });
    } catch (error) {
      return failure(error);
    }
  }
  /* S03 (UNIT-039 B2/عقد §17): تعديل اسم الهوية داخل معاملة واحدة بفحص حي
   * للنسخة — القراءة والمقارنة والكتابة معًا (نفس بنية commitProfileCreate
   * والمستمعات المحروسة): تطابق updatedAt المتوقع يضع التسمية الجديدة بنفس
   * المعرف وcreatedAt، واختلافه (نافذة أخرى سبقت) أو غياب الملف يُحبط
   * المعاملة ويعيد الحالة الحالية كتعارض صادق — لا lost update ولا كتابة
   * فوق اسم أحدث ولا إنشاء ملف من مسار التعديل. */
  async commitProfileRename(
    profile: ActivityProfile,
    expectedUpdatedAt: string,
  ): Promise<StorageResult<ProfileRenameCommitOutcome>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction([profileStore], "readwrite");
        const profiles = transaction.objectStore(profileStore);
        type RenameOutcome = StorageResult<ProfileRenameCommitOutcome>;
        let pending: RenameOutcome | null = null;
        const finish = (result: RenameOutcome) => {
          resolve(result);
        };
        const failFromListener = (error: unknown) => {
          pending = failure(error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        const storedRequest = profiles.get("local-profile");
        storedRequest.onerror = () => {
          pending = failure(storedRequest.error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        storedRequest.onsuccess = guardedSuccessListener(failFromListener, () => {
          const stored = storedRequest.result as ActivityProfile | undefined;
          if (!stored || stored.updatedAt !== expectedUpdatedAt) {
            pending = { ok: true, value: { profile: stored ?? null, outcome: "conflict" } };
            try {
              transaction.abort();
            } catch {
              if (pending) finish(pending);
            }
            return;
          }
          profiles.put(profile);
        });
        transaction.onerror = () => {
          if (!pending) pending = failure(transaction.error, database);
        };
        transaction.onabort = () => finish(pending ?? failure(transaction.error, database));
        transaction.oncomplete = () => finish({ ok: true, value: { profile, outcome: "renamed" } });
      });
    } catch (error) {
      return failure(error);
    }
  }
  getOwnerProfile() {
    return readOne<OwnerProfile>(ownerProfileStore, localOwnerProfileId);
  }
  saveOwnerProfile(profile: OwnerProfile) {
    return writeOne(ownerProfileStore, profile);
  }
  getPreferences() {
    return readOne<LocalPreferences>(preferencesStore, "local-preferences");
  }
  savePreferences(preferences: LocalPreferences) {
    return writeOne(preferencesStore, preferences);
  }
  /* S03 revalidation (00-S03-REVALIDATION-S04-EXECUTION-PROMPT-2026-10-28 §A2):
   * كتابة التفضيلات داخل معاملة واحدة — القراءة الحية والدمج والكتابة
   * معًا (نفس بنية commitProfileRename والمستمعات المحروسة): الرقعة
   * تُطبَّق فوق السجل الحي داخل المعاملة نفسها فلا يبني أي كاتب سجله من
   * لقطة متقادمة (العيب المُثبت: read-merge-full-write خارج الحد كان يسمح
   * لكاتب متزامن بسحق تحديث كاتب آخر بصمت). فحص CAS الحي عند تمرير طابع
   * متوقع: الغياب أو الاختلاف يُحبط المعاملة ويعيد الحالة الحية كتعارض
   * صادق بلا كتابة. المنطق المشترك من preferencesCommit.ts — المصدر
   * الواحد للمحوّلين فتتحقق المطابقة بالبناء. */
  async commitPreferencesUpdate(
    patch: LocalPreferencesPatch,
    expectedUpdatedAt: string | null,
    timestamp: string,
  ): Promise<StorageResult<PreferencesCommitOutcome>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction([preferencesStore], "readwrite");
        const preferences = transaction.objectStore(preferencesStore);
        type CommitOutcome = StorageResult<PreferencesCommitOutcome>;
        let pending: CommitOutcome | null = null;
        /* السجل المكتوب عند النجاح — يُلتقط من القرار داخل مستمع القراءة
         * ويُعاد عند اكتمال المعاملة (storedRequest.result يظل نتيجة
         * القراءة القديمة لا المكتوب). */
        let written: { outcome: "updated" | "created"; preferences: LocalPreferences } | null = null;
        const finish = (result: CommitOutcome) => {
          resolve(result);
        };
        const failFromListener = (error: unknown) => {
          pending = failure(error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        const storedRequest = preferences.get("local-preferences");
        storedRequest.onerror = () => {
          pending = failure(storedRequest.error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        storedRequest.onsuccess = guardedSuccessListener(failFromListener, () => {
          const stored = storedRequest.result as LocalPreferences | undefined;
          const decision = decidePreferencesCommit(stored ?? null, patch, expectedUpdatedAt, timestamp);
          if (decision.outcome === "conflict") {
            pending = { ok: true, value: { outcome: "conflict", live: decision.live ?? null } };
            try {
              transaction.abort();
            } catch {
              if (pending) finish(pending);
            }
            return;
          }
          written = { outcome: decision.outcome, preferences: decision.write };
          preferences.put(decision.write);
        });
        transaction.onerror = () => {
          if (!pending) pending = failure(transaction.error, database);
        };
        transaction.onabort = () => finish(pending ?? failure(transaction.error, database));
        transaction.oncomplete = () =>
          finish(written ? { ok: true, value: written } : failure(transaction.error, database));
      });
    } catch (error) {
      return failure(error);
    }
  }
  /* المجموعة ٥: مسودات النماذج وسجل القفل — عمليات سجل واحد كالتفضيلات؛
   * لا مس لهما داخل readSnapshot/replaceSnapshot فتبقى عند الاستعادة. */
  getFormDraft(id: string) {
    return readOne<FormDraftEnvelope>(formDraftStore, id);
  }
  saveFormDraft(draft: FormDraftEnvelope) {
    return writeOne(formDraftStore, draft);
  }
  deleteFormDraft(id: string) {
    return deleteOne(formDraftStore, id);
  }
  /* المجموعة ٥ (التحصين الكامل): تعداد المسودات العابرة (الأحدث أولًا) ومسحها
   * كاملًا في معاملة واحدة ذرّية — سياسة إعادة التعيين المعلنة. */
  listFormDrafts() {
    return listAll<FormDraftEnvelope>(formDraftStore, (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt),
    );
  }
  async clearFormDrafts(): Promise<StorageResult<null>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction(formDraftStore, "readwrite");
        const request = transaction.objectStore(formDraftStore).clear();
        request.onerror = () => resolve(failure(request.error, database));
        transaction.onabort = () => resolve(failure(transaction.error, database));
        transaction.oncomplete = () => {
          resolve({ ok: true, value: null });
        };
      });
    } catch (error) {
      return failure(error);
    }
  }
  /* الملحق §10.2-7-2 (قرار المالك 2026-11-22 — DOC-041/WS-251): سجل اسأل
   * المحلي النصي عند حد التخزين — القراءة والحفظ يقلمان معًا: كل عملية تحذف
   * ما تجاوز الـ٢١ يومًا عبر فهرس askedAt (فهرس الترقية 41→42) ثم تُرجع/تحفظ
   * أحدث حدود العناصر؛ اللحظة تُمرَّر صريحة (لا ساعة محيطية هنا)، والمخزن
   * خارج اللقطة والتصدير كما المسودات — لا يغادر الجهاز أبدًا. */
  async listAskHistory(now: number, account?: string): Promise<StorageResult<readonly AskHistoryEntry[]>> {
    try {
      await purgeAskHistoryExpired(now);
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction(askHistoryStore, "readonly");
        const request = transaction.objectStore(askHistoryStore).getAll();
        request.onerror = () => resolve(failure(request.error, database));
        request.onsuccess = () => {
          const entries = (request.result as AskHistoryEntry[])
            .filter(entry => entry.askedAt > now - ASK_HISTORY_MAX_AGE_MS)
            /* ح7: بمحادثات حساب واحد حين يُحدَّد؛ والقديم بلا حساب لا يُعرض له. */
            .filter(entry => account === undefined || entry.account === account)
            .sort((left, right) => right.askedAt - left.askedAt)
            .slice(0, ASK_HISTORY_MAX_ENTRIES);
          resolve({ ok: true, value: entries });
        };
      });
    } catch (error) {
      return failure(error);
    }
  }
  async saveAskHistoryEntry(entry: AskHistoryEntry, now: number): Promise<StorageResult<AskHistoryEntry>> {
    try {
      await purgeAskHistoryExpired(now);
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction(askHistoryStore, "readwrite");
        const store = transaction.objectStore(askHistoryStore);
        const request = store.put(entry);
        request.onerror = () => resolve(failure(request.error, database));
        /* حد العناصر بعد الحفظ: احتفظ بأحدث MAX_ENTRIES فقط — الحد المعلن
         * للجهاز يُنفَّذ عند حد الكتابة نفسه (الطلبات تنفَّذ بترتيب إصدارها
         * داخل المعاملة فالإحصاء يرى المحفوظ الجديد). */
        const enumerated = store.getAll();
        /* R9-GA-F7: مستمع النجاح محروس — حذف الأقدم من حد العناصر داخل
         * المعاملة نفسها؛ أي فشل لا يفسد الحفظ الأساسي. */
        enumerated.onsuccess = () => {
          try {
            const retained = (enumerated.result as AskHistoryEntry[])
              .sort((left, right) => right.askedAt - left.askedAt)
              .slice(ASK_HISTORY_MAX_ENTRIES);
            for (const expired of retained) store.delete(expired.id);
          } catch {
            /* الحد يُطبَّق مرة أخرى عند الحفظ التالي داخل المعاملة الجديدة. */
          }
        };
        transaction.onabort = () => resolve(failure(transaction.error, database));
        transaction.oncomplete = () => {
          resolve({ ok: true, value: entry });
        };
      });
    } catch (error) {
      return failure(error);
    }
  }
  /** ح7 (أمر «شاشة اسأل مايكرو» 31/12/2026): حذف محادثة واحدة بمعرّفها، وحذف
   * كل محادثات حساب (بلا حساب = الكل) — بلا مخزن ولا فهرس جديد فلا ترقية نسخة. */
  async deleteAskHistoryEntry(id: string): Promise<StorageResult<null>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction(askHistoryStore, "readwrite");
        const request = transaction.objectStore(askHistoryStore).delete(id);
        request.onerror = () => resolve(failure(request.error, database));
        transaction.oncomplete = () => resolve({ ok: true, value: null });
      });
    } catch (error) {
      return failure(error);
    }
  }
  async clearAskHistory(account?: string): Promise<StorageResult<null>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction(askHistoryStore, "readwrite");
        const store = transaction.objectStore(askHistoryStore);
        const enumerated = store.getAll();
        enumerated.onerror = () => resolve(failure(enumerated.error, database));
        /* R9-GA-F7: مستمع النجاح محروس — الحذف داخل المعاملة نفسها، وأي فشل
         * لا يفسد العملية (يعاد عند الحذف التالي). */
        enumerated.onsuccess = () => {
          try {
            for (const entry of enumerated.result as AskHistoryEntry[])
              if (account === undefined || entry.account === account) store.delete(entry.id);
          } catch {
            /* الفشل هنا لا يفسد المعاملة. */
          }
        };
        transaction.oncomplete = () => resolve({ ok: true, value: null });
      });
    } catch (error) {
      return failure(error);
    }
  }
  getLocalSecurity() {
    return readOne<LocalSecurityRecord>(securityStore, localSecurityId);
  }
  saveLocalSecurity(security: LocalSecurityRecord) {
    return writeOne(securityStore, security);
  }
  deleteLocalSecurity() {
    return deleteOne(securityStore, localSecurityId);
  }
  /* S14 (DOC-023 / UNIT-002): قراءة إيصالات الأوامر — الأحدث تسجيلًا أولًا
   * (نفس ترتيب قراءة الحد الكسول السابق حرفيًا). */
  listCommandReceipts() {
    return listAll<CommandReceipt>(
      commandReceiptStore,
      (left, right) => right.recordedAt.localeCompare(left.recordedAt) || left.id.localeCompare(right.id),
    );
  }
  getCommandReceipt(commandId: string) {
    return readOne<CommandReceipt>(commandReceiptStore, commandId);
  }
  listCostEstimates() {
    return listAll<CostEstimate>(
      costEstimateStore,
      (left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id),
    );
  }
  getCostEstimate(id: string) {
    return readOne<CostEstimate>(costEstimateStore, id);
  }
  saveCostEstimate(estimate: CostEstimate) {
    return writeOne(costEstimateStore, estimate);
  }
  /* S10-MR-001 (أمر S11 — القسم ٥): التزام إنشاء حساب التخطيط داخل معاملة
   * readwrite واحدة على مخزن التقديرات — البحث بمفتاح النية والقرار
   * والكتابة داخل الحد نفسه (نمط commitProfileCreate/commitCounterpartyWrite
   * بقراءة getAll كاملة بدل فهرس: لمخزن التقديرات فهرس updatedAt وحده ولا
   * فهرس operationKey، ولا ترقية مخطط لهذا الإصلاح): النداء المتزامن
   * الثاني بمفتاح النية نفسه يجد سجل الأول داخل المعاملة فيعيده كما هو
   * (reused) بلا كتابة، ومدخلات مختلفة بمفتاح مقيم تُحبَط المعاملة
   * بـ storage_stale بلا أي كتابة — لا حسابان بمفتاح نية واحد أبدًا. */
  async commitCostEstimateCreate(
    estimate: CostEstimate,
  ): Promise<StorageResult<{ estimate: CostEstimate; reused: boolean }>> {
    try {
      const database = await connection();
      return await new Promise(resolve => {
        const transaction = database.transaction([costEstimateStore], "readwrite");
        const store = transaction.objectStore(costEstimateStore);
        let pending: StorageResult<{ estimate: CostEstimate; reused: boolean }> | null = null;
        const finish = (result: StorageResult<{ estimate: CostEstimate; reused: boolean }>) => {
          resolve(result);
        };
        const failFromListener = (error: unknown) => {
          pending = failure(error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        const readRequest = store.getAll();
        readRequest.onerror = () => {
          pending = failure(readRequest.error, database);
          try {
            transaction.abort();
          } catch {
            if (pending) finish(pending);
          }
        };
        readRequest.onsuccess = guardedSuccessListener(failFromListener, () => {
          const liveByOperationKey =
            estimate.createdOperationKey == null
              ? null
              : findCostEstimateByOperationKey(
                  (readRequest.result as CostEstimate[]) ?? [],
                  estimate.createdOperationKey,
                );
          const decision = decideCostEstimateCreate(liveByOperationKey, estimate);
          if (decision.kind === "reject") {
            pending = { ok: false, code: decision.code, message: decision.message };
            try {
              transaction.abort();
            } catch {
              if (pending) finish(pending);
            }
            return;
          }
          if (decision.kind === "reuse") {
            pending = { ok: true, value: { estimate: decision.estimate, reused: true } };
            try {
              transaction.abort();
            } catch {
              if (pending) finish(pending);
            }
            return;
          }
          store.put(estimate);
        });
        transaction.onerror = () => {
          if (!pending) pending = failure(transaction.error, database);
        };
        transaction.onabort = () => finish(pending ?? failure(transaction.error, database));
        transaction.oncomplete = () => finish({ ok: true, value: { estimate, reused: false } });
      });
    } catch (error) {
      return failure(error);
    }
  }
  deleteCostEstimate(id: string) {
    return deleteOne(costEstimateStore, id);
  }
  async readSnapshot(): Promise<StorageResult<LocalStoreSnapshot>> {
    return readIndexedDbSnapshot();
  }
  /* S02-A (SH-03): الاستبدال المحروس — السياج والمسودات داخل الحد (indexedDbSnapshot). */
  async replaceSnapshot(
    snapshot: LocalStoreSnapshot,
    guard?: ReplacementGuard,
  ): Promise<StorageResult<LocalStoreSnapshot>> {
    return replaceIndexedDbSnapshot(snapshot, guard);
  }
  /* S02-A (SH-02/SH-03): حماية الاستبدال الدائمة — تفويض إلى قاعدة الحماية
   * المنفصلة (restoreProtectionStore) خارج قاعدة البيانات المستبدلة. */
  async getDataGeneration(): Promise<StorageResult<number>> {
    const engine = await loadProtectionEngine();
    return engine.readDataGeneration();
  }
  async readRestoreProtection(): Promise<StorageResult<RestoreProtectionState>> {
    const engine = await loadProtectionEngine();
    return engine.readRestoreProtectionState();
  }
  async beginReplacementIntent(
    pending: RestoreRollbackRecord,
    intent: ReplacementIntentRecord,
  ): Promise<StorageResult<null>> {
    const engine = await loadProtectionEngine();
    return engine.beginReplacementIntent(pending, intent);
  }
  async commitReplacementIntent(
    generation: number,
    receipt: ReplacementReceiptRecord,
    resolvedAt: string,
  ): Promise<StorageResult<null>> {
    const engine = await loadProtectionEngine();
    return engine.commitReplacementIntent(generation, receipt, resolvedAt);
  }
  async abortReplacementIntent(): Promise<StorageResult<null>> {
    const engine = await loadProtectionEngine();
    return engine.abortReplacementIntent();
  }
}
