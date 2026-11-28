/** IndexedDB snapshot engine: the readSnapshot/replaceSnapshot transaction
 * orchestration, extracted verbatim from the adapter (Group 10, Phase 10-B,
 * aggregate-internals slice). This is the storage side of every export/import
 * round-trip: one multi-store readonly transaction for the read, one multi-store
 * readwrite transaction with explicit store clears for the replace. Store order,
 * normalization of optional snapshot fields, and failure mapping are unchanged.
 *
 * S02-A (SH-03 — عقد ٠٤٤ §16.4/§16.5): الاستبدال صار محروسًا داخل حد الكتابة
 * نفسه: (١) مخزن مسودات النماذج (form-drafts) يدخل معاملة الاستبدال فتُمسح
 * المسودات العابرة في الحد الذرّي نفسه مع اللقطة — لا مسح منفصل بعده يمكن
 * أن يفشل وحده؛ (٢) سياج البصمة: عند وجود guard تُقرأ كل المخازن داخل
 * المعاملة نفسها وتُقارن بصمة الحالة الحية بالبصمة المرجوة قبل أي مسح —
 * اختلافها يعني كاتبًا آخر سبق المعاملة فتُحبط المعاملة كاملة بلا أي
 * كتابة (replacement_context_stale)؛ هذا ضمان مخزني داخل الحد لا تعطيل
 * أزرار في الواجهة؛ (٣) قائمة restoreFormDrafts (مسار استرجاع النسخة
 * السابقة وحده) تعيد المسودات المعزولة مع اللقطة القديمة في الحد نفسه.
 */
/* S14 (DOC-023 / UNIT-002): سجلا المنسق داخل اللقطة — تاريخ حقيقي ودليل
 * استرداد؛ لا دفتر مال موازٍ ولا أحداث مالية ثانية. */
import type { CommandReceipt } from "@micro-domain/shared/index.js";
import {
  localOwnerProfileId,
  type ActivityProfile,
  type CostEstimate,
  type LocalPreferences,
  type LocalStoreSnapshot,
  type OwnerProfile,
  type ReplacementGuard,
  type StorageResult,
} from "./types";
import { connection, failure } from "./indexedDbLifecycle";
import {
  commandReceiptStore,
  costEstimateStore,
  formDraftStore,
  ownerProfileStore,
  preferencesStore,
  profileStore,
} from "./indexedDbStores";
import { normalizeSnapshotForReplacement } from "./snapshotNormalization";

/** مخازن اللقطة الخمسة بترتيب ثابت — مصدر واحد لقراءة اللقطة ومعاملة
 * الاستبدال كي لا يفترق الترتيب بين المسارين أبدًا. */
const SNAPSHOT_STORES = [
  profileStore,
  ownerProfileStore,
  preferencesStore,
  costEstimateStore,
  /* S14 (DOC-023 / UNIT-002): عائلتا المنسق داخل معاملة اللقطة — القراءة
   * والاستبدال معًا (القائمة مشتقة أدناه إلى REPLACEMENT_STORES). */
  commandReceiptStore,
] as const;

/** S02-A: معاملات الاستبدال تشمل مخزن المسودات العابرة في الحد نفسه —
 * قفل الكتابة يشمله فلا تكتب نافذة أخرى مسودة فوق استبدال جارٍ. */
const REPLACEMENT_STORES = [...SNAPSHOT_STORES, formDraftStore] as const;

/** إصدار طلبات قراءة اللقطة على معاملة قائمة — الطلب نفسه المستخدم في
 * readSnapshot وفي سياج الاستبدال داخل المعاملة فلا انحراف شكل بين
 * القراءتين أبدًا (البصمة تُقارن فوق الشكل نفسه بالضبط). */
function issueSnapshotReadRequests(transaction: IDBTransaction) {
  return {
    profile: transaction.objectStore(profileStore).get("local-profile"),
    ownerProfile: transaction.objectStore(ownerProfileStore).get(localOwnerProfileId),
    preferences: transaction.objectStore(preferencesStore).get("local-preferences"),
    costEstimates: transaction.objectStore(costEstimateStore).getAll(),
    /* S14 (DOC-023 / UNIT-002): عائلتا المنسق جزء من اللقطة — الملخص تاريخ
     * حقيقي بأبعاده وتغطيته، والإيصال دليل استرداد لا يعيد تنفيذ أثرًا عند
     * الاستعادة. */
    commandReceipts: transaction.objectStore(commandReceiptStore).getAll(),
  };
}

function snapshotFromRequests(requests: ReturnType<typeof issueSnapshotReadRequests>): LocalStoreSnapshot {
  return {
    profile: (requests.profile.result as ActivityProfile | undefined) ?? null,
    ownerProfile: (requests.ownerProfile.result as OwnerProfile | undefined) ?? null,
    preferences: (requests.preferences.result as LocalPreferences | undefined) ?? null,
    costEstimates: requests.costEstimates.result as CostEstimate[],
    commandReceipts: requests.commandReceipts.result as CommandReceipt[],
  };
}

export async function readIndexedDbSnapshot(): Promise<StorageResult<LocalStoreSnapshot>> {
  try {
    const database = await connection();
    return await new Promise(resolve => {
      const transaction = database.transaction(SNAPSHOT_STORES, "readonly");
      const requests = issueSnapshotReadRequests(transaction);
      transaction.onerror = () => resolve(failure(transaction.error, database));
      transaction.onabort = () => resolve(failure(transaction.error, database));
      transaction.oncomplete = () => {
        resolve({ ok: true, value: snapshotFromRequests(requests) });
      };
    });
  } catch (error) {
    return failure(error);
  }
}

/** سياج الاستبدال داخل المعاملة: كل طلبات القراءة تُصدر تزامنيًا عند بدء
 * المعاملة، وكل رد يخفض العداد؛ عند اكتمال الأخير تُحسب بصمة الحالة الحية
 * وتُقارن بالمرجوة — فالكتابات تُصدر من داخل رد الطلب نفسه (سلسلة تزامنية
 * واحدة) فلا تلتزم المعاملة قبل الحسم، والإحباط يدرج كل شيء في التراجع.
 * onFenceRejected يُستدعى قبل الإحباط ليميز المُنفّذ الخارجي رفض السياج عن
 * فشل تخزيني عادي في رسالة الكود الصادقة. */
function fenceThenWrite(
  transaction: IDBTransaction,
  requests: ReturnType<typeof issueSnapshotReadRequests>,
  guard: ReplacementGuard,
  issueWrites: () => void,
  onFenceRejected: () => void,
): void {
  const keys = Object.keys(requests) as Array<keyof typeof requests>;
  let remaining = keys.length;
  let rejected = false;
  for (const key of keys) {
    requests[key].onsuccess = () => {
      if (rejected) return;
      remaining -= 1;
      if (remaining > 0) return;
      const current = snapshotFromRequests(requests);
      /* S02-A: دالة البصمة تصل عبر السياج من البروتوكول (الشظية الكسولة) —
       * لا استيراد ثابت هنا فتبقى كومة الإقلاع نظيفة. */
      if (guard.digestOf(current) === guard.expectedSnapshotDigest) {
        issueWrites();
      } else {
        rejected = true;
        onFenceRejected();
        try {
          transaction.abort();
        } catch {
          /* المعاملة انتهت فعلًا — لا شيء يُحبَط؛ العلامة تكفي للحسم. */
        }
      }
    };
  }
}

export async function replaceIndexedDbSnapshot(
  snapshot: LocalStoreSnapshot,
  guard?: ReplacementGuard,
): Promise<StorageResult<LocalStoreSnapshot>> {
  try {
    const database = await connection();
    const normalized = normalizeSnapshotForReplacement(snapshot);
    return await new Promise(resolve => {
      const transaction = database.transaction(REPLACEMENT_STORES, "readwrite");
      /* R9-W2 (R9-GA-F1 — جذر عيب عدم-الذرية): أي رمي متزامن أثناء ترتيب
       * الطلبات (clear/put — مثل DataCloneError من استنساخ سجل غير قابل
       * للنسخ) كان يفلت من المُنفّذ قبل تركيب معالجات onerror/onabort،
       * فيُرجِع الوعد فشلًا صادقًا بينما تُكمل المعاملة المُرتّبة إلزامها
       * وتُدمّر الحالة السابقة. العلاج الجذري: إحباط المعاملة صراحةً قبل
       * إعادة رمي الخطأ الأصلي — الإحباط المُحرس يُدرج كل الطلبات
       * المرتّبة في سجل التراجع، والرمي الأصلي يمر كما هو إلى الالتقاط
       * الخارجي فيبقى عقد الفشل (الكود/الرسالة) مطابقًا لسلوك اليوم. */
      let fenceRejected = false;
      try {
        const profiles = transaction.objectStore(profileStore);
        const ownerProfiles = transaction.objectStore(ownerProfileStore);
        const preferences = transaction.objectStore(preferencesStore);
        const costEstimates = transaction.objectStore(costEstimateStore);
        const commandReceipts = transaction.objectStore(commandReceiptStore);
        /* S02-A: مخزن المسودات العابرة داخل الحد — مسح في المعاملة نفسها
         * وإعادة المسودات المعزولة (مسار استرجاع النسخة السابقة وحده). */
        const formDrafts = transaction.objectStore(formDraftStore);
        const issueWrites = () => {
          profiles.clear();
          ownerProfiles.clear();
          preferences.clear();
          costEstimates.clear();
          /* S14 (DOC-023 / UNIT-002): تنظيف وكتابة إيصالات الأوامر —
           * الاستبدال لا يترك إيصالًا قديمًا. */
          commandReceipts.clear();
          /* S02-A (عقد ٠٤٤ §16.5): مسح المسودات العابرة داخل الحد الذرّي نفسه
           * — لم يعد مسحًا منفصلًا يمكن أن يفشل وحده بعد نجاح الاستبدال. */
          formDrafts.clear();
          if (normalized.profile) profiles.put(normalized.profile);
          if (normalized.ownerProfile) ownerProfiles.put(normalized.ownerProfile);
          if (normalized.preferences) preferences.put(normalized.preferences);
          normalized.costEstimates?.forEach(estimate => costEstimates.put(estimate));
          normalized.commandReceipts?.forEach(receipt => commandReceipts.put(receipt));
          /* S02-A: إعادة المسودات المعزولة مع اللقطة القديمة داخل الحد نفسه —
           * مسار استرجاع النسخة السابقة وحده يمررها (عقد ٠٤٤ B4/B6). */
          guard?.restoreFormDrafts?.forEach(draft => formDrafts.put(draft));
        };
        if (guard) {
          const requests = issueSnapshotReadRequests(transaction);
          fenceThenWrite(transaction, requests, guard, issueWrites, () => {
            fenceRejected = true;
          });
        } else {
          issueWrites();
        }
        transaction.onerror = () => resolve(failure(transaction.error, database));
        transaction.onabort = () => {
          if (fenceRejected)
            resolve({
              ok: false,
              code: "replacement_context_stale",
              message:
                "تغيّرت بيانات هذا الجهاز من مسار آخر بعد مراجعتك — أُلغي الاستبدال ولم يُكتب شيء؛ راجع النسخة مجددًا.",
            });
          else resolve(failure(transaction.error, database));
        };
        transaction.oncomplete = () => {
          resolve({ ok: true, value: normalized });
        };
      } catch (error) {
        /* R9-W2 (R9-GA-F1): الإحباط المحرس — إن كانت المعاملة ما تزال نشطة
         * (لم تكتمل/لم تُحبَط بعد) فإحباطها يُدرج الطلبات المرتّبة في
         * التراجع ويمنع الإلزام الصامت؛ ثم يُعاد رمي الخطأ الأصلي ليصل
         * إلى الالتقاط الخارجي بحمولته الدقيقة (لا نحل محله بخطأ الإحباط). */
        try {
          transaction.abort();
        } catch {
          /* المعاملة انتهت فعلًا — لا شيء يُحبَط ولا شيء يُرتّب. */
        }
        throw error;
      }
    });
  } catch (error) {
    return failure(error);
  }
}
