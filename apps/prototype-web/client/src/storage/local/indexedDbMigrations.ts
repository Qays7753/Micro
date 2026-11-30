/** IndexedDB schema upgrade ("migrations"): store creation plus version-gated record
 * normalization, extracted verbatim from the adapter (Group 10, Phase 10-B).
 *
 * M6.3 (المرحلة ٦ — جرد الحذف، قرار المالك D-7): الترقية 42→43 تُسقط مخازن
 * مانج المالية القديمة الـ34 (deleteObjectStore) وتبقي الثمانية المحفوظة —
 * كتل إنشائها وكتل ترحيل سجلاتها التاريخية حُذفت معها (لا قارئ لبقائها)،
 * وبقيت كتلة ترحيل التفضيلات التاريخية (<18) لمخزن محفوظ، وقاعدة
 * «الترقية إلى الأمام فقط» كما هي.
 */
import { localSchemaVersion, type StorageFailureCode } from "./types";
import {
  costEstimateStore,
  formDraftStore,
  securityStore,
  commandReceiptStore,
  askHistoryStore,
  ownerProfileStore,
  preferencesStore,
  profileStore,
} from "./indexedDbStores";
import { STORAGE_UPGRADE_FAILED } from "./resultCodes";

export class StorageOpenError extends Error {
  constructor(
    readonly code: Extract<
      StorageFailureCode,
      "storage_upgrade_failed" | "storage_blocked" | "storage_stale"
    >,
    message: string,
  ) {
    super(message);
    this.name = "StorageOpenError";
  }
}

export const staleConnections = new WeakSet<IDBDatabase>();
export const upgradeErrors = new WeakMap<IDBOpenDBRequest, StorageOpenError>();

function guardUpgradeCursor(
  cursor: IDBRequest<IDBCursorWithValue | null>,
  request: IDBOpenDBRequest,
  label: string,
): IDBRequest<IDBCursorWithValue | null> {
  cursor.onerror = () => {
    let cause = "سبب غير معروف";
    try {
      const cursorError = cursor.error;
      if (cursorError) cause = cursorError.message;
    } catch {
      // Some test doubles expose the error only while the request is active.
    }
    upgradeErrors.set(
      request,
      new StorageOpenError(
        STORAGE_UPGRADE_FAILED,
        `تعذر ترقية التخزين المحلي أثناء ترحيل ${label}: ${cause}. أغلق النسخ الأخرى ثم أعد المحاولة.`,
      ),
    );
    try {
      request.transaction?.abort();
    } catch {
      // The upgrade transaction may already be aborting.
    }
  };
  return cursor;
}

/** M6.3 (المرحلة ٦ — جرد الحذف، قرار المالك D-7): مخازن مانج المالية القديمة
 * المسقَطة فيزيائيًا في الترقية 42→43 — القائمة الحرفية المغلقة (لا تُقرأ من
 * أي ثابت حي كي لا يعود اسم محذوف إلى الشجرة بصمت). الترتيب: الإسقاط أول
 * الترقية فلا تصل كتلة تاريخية بعده إلى مخزن محذوف (كل الكتل القديمة كانت
 * تعمل على هذه المخازن وحُذفت معها — بقاء بياناتها بلا قارئ يناقض D-1). */
const DROPPED_MANAGE_STORES: readonly string[] = [
  "order-drafts",
  "craft-orders",
  "direct-sales",
  "schedule-entries",
  "schedule-recurrences",
  "financial-events",
  "supplier-purchases",
  "cash-wallets",
  "cash-continuity-entries",
  "materials",
  "inventory-movements",
  "inventory-activations",
  "inventory-shortages",
  "catalog-items",
  "measurement-units",
  "direct-conversions",
  "catalog-templates",
  "actual-time-records",
  "short-cash-declarations",
  "owner-entitlement-policies",
  "owner-entitlement-records",
  "owner-entitlement-opening-balances",
  "owner-movements",
  "allocation-policies",
  "assets",
  "loans",
  "recurring-expense-series",
  "recurring-expense-revisions",
  "recurring-expense-occurrences",
  "expense-budgets",
  "received-loans",
  "balance-observations",
  "counterparties",
  "period-summaries",
];

export function applySchemaUpgrade(request: IDBOpenDBRequest, event: IDBVersionChangeEvent): void {
  const database = request.result;
  /* M6.3 (D-7): إسقاط مخازن مانج القديمة أولًا — يتصرف في أي قاعدة سابقة
   * (42 أو أقدم) وفي القواعد الجديدة معًا (oldVersion=0 < 43)؛ والفهرس
   * يسقط مع مخزنه تلقائيًا. المحفوظة الثمانية لا تُمس. */
  if (event.oldVersion < 43) {
    for (const storeName of DROPPED_MANAGE_STORES) {
      if (database.objectStoreNames.contains(storeName)) {
        database.deleteObjectStore(storeName);
      }
    }
  }

  if (!database.objectStoreNames.contains(profileStore))
    database.createObjectStore(profileStore, { keyPath: "id" });

  if (!database.objectStoreNames.contains(ownerProfileStore))
    database.createObjectStore(ownerProfileStore, { keyPath: "id" });

  if (!database.objectStoreNames.contains(preferencesStore))
    database.createObjectStore(preferencesStore, { keyPath: "id" });

  if (!database.objectStoreNames.contains(formDraftStore)) {
    const formDrafts = database.createObjectStore(formDraftStore, { keyPath: "id" });
    formDrafts.createIndex("updatedAt", "updatedAt");
    formDrafts.createIndex("formKind", "formKind");
  }

  if (!database.objectStoreNames.contains(securityStore))
    database.createObjectStore(securityStore, { keyPath: "id" });

  if (!database.objectStoreNames.contains(commandReceiptStore)) {
    const receipts = database.createObjectStore(commandReceiptStore, { keyPath: "id" });
    receipts.createIndex("commandType", "commandType");
  }

  if (!database.objectStoreNames.contains(costEstimateStore)) {
    const costEstimates = database.createObjectStore(costEstimateStore, { keyPath: "id" });
    costEstimates.createIndex("updatedAt", "updatedAt");
  }

  if (!database.objectStoreNames.contains(askHistoryStore)) {
    const history = database.createObjectStore(askHistoryStore, { keyPath: "id" });
    history.createIndex("askedAt", "askedAt");
  }

  if (event.oldVersion < 18) {
    const preferences = request.transaction?.objectStore(preferencesStore);
    if (preferences) {
      const cursor = guardUpgradeCursor(preferences.openCursor(), request, "التفضيلات");
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current) return;
        current.update({
          ...current.value,
          ...(event.oldVersion < 8
            ? { dailyScheduleCapacityMinutes: current.value.dailyScheduleCapacityMinutes ?? null }
            : {}),
          ...(event.oldVersion < 18
            ? {
                workMode: current.value.workMode ?? null,
                actualTimeTrackingEnabled: current.value.actualTimeTrackingEnabled ?? false,
              }
            : {}),
        });
        current.continue();
      };
    }
  }
}
