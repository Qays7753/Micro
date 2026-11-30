import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { IndexedDbLocalStore } from "./IndexedDbLocalStore";
import { localSchemaVersion } from "./types";

const databaseName = "micro-prototype-local";

/* M6.3 (المرحلة ٦ — جرد الحذف، قرار المالك D-7): إثبات دورة حياة الترقية
 * 42→43 — الإسقاط الفيزيائي لمخازن مانج المالية القديمة بـdeleteObjectStore
 * مع بقاء المخازن الثمانية المحفوظة وبياناتها سليمة (لا ترحيل بيانات — D-1). */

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
const PRESERVED_STORES: readonly string[] = [
  "activity-profile",
  "owner-profile",
  "local-preferences",
  "form-drafts",
  "local-security",
  "command-receipts",
  "ask-history",
  "cost-estimates",
];

function requestOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** يبني قاعدة بالشكل القديم (مخطط 42): المخازن الـ42 القديمة كلها بلا بيانات
 *  إلا هوية المالك والتفضيلات (بيانات محفوظة نثبت بقائها بعد الترقية). */
async function seedLegacyV42Database(): Promise<void> {
  const legacyVersion = 42;
  const request = indexedDB.open(databaseName, legacyVersion);
  request.onupgradeneeded = () => {
    const database = request.result;
    /* محاكاة أمينة لقاعدة 42 حقيقية: كل المخازن الـ42 بفهارسها كما خلّفتها
     * سلسلة الترقيات التاريخية (مخزن اسأل بفهرس askedAt مثلًا — الترقية 42). */
    for (const store of [...PRESERVED_STORES, ...DROPPED_MANAGE_STORES]) {
      if (!database.objectStoreNames.contains(store)) {
        const created = database.createObjectStore(store, { keyPath: "id" });
        if (store === "ask-history") created.createIndex("askedAt", "askedAt");
        if (store === "command-receipts") created.createIndex("commandType", "commandType");
        if (store === "cost-estimates") created.createIndex("updatedAt", "updatedAt");
        if (store === "form-drafts") created.createIndex("updatedAt", "updatedAt");
      }
    }
  };
  const database = await requestOf(request);
  const tx = database.transaction(["owner-profile", "local-preferences", "financial-events"], "readwrite");
  tx.objectStore("owner-profile").put({ id: "local-owner-profile", displayName: "ليان", email: null });
  tx.objectStore("local-preferences").put({ id: "local-preferences", theme: "dark" });
  tx.objectStore("financial-events").put({ id: "legacy-event", amountMinor: 500 });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  database.close();
}

function storeNamesOf(database: IDBDatabase): string[] {
  return [...database.objectStoreNames].sort();
}

async function openRaw(): Promise<IDBDatabase> {
  const request = indexedDB.open(databaseName);
  return requestOf(request);
}

function clearDatabase() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}
afterEach(clearDatabase);

describe("M6.3 — الترقية 42→43: إسقاط مخازن مانج القديمة فيزيائيًا (D-7)", () => {
  it("قاعدة قديمة (42) تُرقَّى فتُحذف مخازن مانج الـ34 وتبقى الثمانية المحفوظة ببياناتها", async () => {
    await seedLegacyV42Database();
    /* الفتح عبر المهايئ الحقيقي يشغّل applySchemaUpgrade (الإسقاط أول الترقية). */
    const store = new IndexedDbLocalStore();
    const owner = await store.getOwnerProfile();
    expect(owner.ok && owner.value?.displayName).toBe("ليان");
    const preferences = await store.getPreferences();
    expect(preferences.ok && preferences.value?.theme).toBe("dark");

    const database = await openRaw();
    expect(database.version).toBe(localSchemaVersion);
    expect(database.version).toBe(43);
    const names = storeNamesOf(database);
    for (const dropped of DROPPED_MANAGE_STORES) {
      expect(names, `المخزن المحذوف ${dropped} لا يجوز بقاؤه`).not.toContain(dropped);
    }
    for (const kept of PRESERVED_STORES) {
      expect(names, `المخزن المحفوظ ${kept} يجب بقاؤه`).toContain(kept);
    }
    expect(names).toHaveLength(PRESERVED_STORES.length);
    database.close();
  });

  it("قاعدة جديدة تُنشأ على 43 مباشرة بالمخازن الثمانية فقط — بلا إنشاء محذوف ثم إسقاط", async () => {
    const store = new IndexedDbLocalStore();
    const saved = await store.saveOwnerProfile({
      id: "local-owner-profile",
      ownerId: "owner-xyz",
      displayName: "سامي",
      email: null,
      provider: null,
      externalAccountId: null,
      createdAt: "2026-11-28T00:00:00.000Z",
      updatedAt: "2026-11-28T00:00:00.000Z",
    });
    expect(saved.ok).toBe(true);
    const database = await openRaw();
    expect(database.version).toBe(43);
    expect(storeNamesOf(database)).toEqual([...PRESERVED_STORES].sort());
    database.close();
  });

  it("بيانات مانج القديمة في القاعدة المرقاة لا تُرحَّل — الإسقاط أكلها (D-1: لا ترحيل)", async () => {
    await seedLegacyV42Database();
    const store = new IndexedDbLocalStore();
    await store.getOwnerProfile(); /* يشغّل الترقية */
    const database = await openRaw();
    expect(database.objectStoreNames.contains("financial-events")).toBe(false);
    database.close();
    /* والتصدير الحي لا يحمل أي عائلة مانج قديمة. */
    const snapshot = await store.readSnapshot();
    expect(snapshot.ok).toBe(true);
    if (snapshot.ok) {
      const families = Object.keys(snapshot.value).filter(key =>
        Array.isArray((snapshot.value as Record<string, unknown>)[key]),
      );
      expect(families.sort()).toEqual(["commandReceipts", "costEstimates"]);
    }
  });

  it("سجل اسأل المحلي محفوظ عبر الترقية ويُنقَّى بعهده (21 يومًا) كما كان", async () => {
    await seedLegacyV42Database();
    const now = Date.parse("2026-11-28T12:00:00.000Z");
    const store = new IndexedDbLocalStore();
    const fresh = await store.saveAskHistoryEntry(
      { id: "ask-1", question: "كم رأس مالي؟", answer: "ما زال مجهولًا", askedAt: now },
      now,
    );
    expect(fresh.ok).toBe(true);
    const list = await store.listAskHistory(now);
    expect(list.ok && list.value).toHaveLength(1);
    /* وبعد 22 يومًا يُنقَّى (عقد الملحق §10.2-7-2 كما هو). */
    const later = now + 22 * 24 * 60 * 60 * 1000;
    const purged = await store.listAskHistory(later);
    expect(purged.ok && purged.value).toHaveLength(0);
  });
});
