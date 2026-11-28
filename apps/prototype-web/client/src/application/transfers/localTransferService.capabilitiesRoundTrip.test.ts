import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { LocalTransferService } from "./localTransferService";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import { IndexedDbLocalStore } from "@/storage/local/IndexedDbLocalStore";
import type { LocalStoreSnapshot, PrototypeLocalStore } from "@/storage/local/types";

/* G-004 (تدقيق الإدارة المالية المتدرجة 2026-10-19، M6.1): أعلام تعطيل
 * القدرات — والعموم: العائلات الخمس الباقية كلها — تبقى بعد التصدير
 * والاستعادة في جلسة نظيفة فوق المهايئين معًا؛ لا فقدان بيانات ولا عودة
 * القدرات الموقفة بصمت ولا اختراع تاريخ.
 */

const now = () => "2026-12-01T09:00:00.000Z";

function seededSnapshot(): LocalStoreSnapshot {
  return {
    profile: {
      id: "local-profile",
      activityName: "ورشة القدرات",
      currency: "JOD",
      activityType: "custom_craft",
      createdAt: now(),
      updatedAt: now(),
    },
    ownerProfile: {
      id: "local-owner-profile",
      ownerId: "owner-capabilities",
      displayName: null,
      email: null,
      provider: null,
      externalAccountId: null,
      createdAt: now(),
      updatedAt: now(),
    },
    preferences: {
      id: "local-preferences",
      theme: "dark",
      dailyScheduleCapacityMinutes: null,
      workMode: null,
      actualTimeTrackingEnabled: false,
      installBannerDismissedAt: null,
      lastVerifiedExportAt: null,
      backupReminderEnabled: false,
      disabledCapabilities: ["suppliers", "inventory"],
      updatedAt: now(),
    },
    costEstimates: [
      {
        id: "estimate-capabilities",
        title: "تقدير الجولة",
        currency: "JOD",
        materialItems: [
          {
            name: "قماش",
            unit: "متر",
            quantity: 2,
            unitPriceMinor: 900,
            confidence: "known",
            materialId: null,
          },
        ],
        time: null,
        packagingMinor: 0,
        deliveryMinor: 0,
        wasteMinor: 0,
        safetyBufferMinor: 0,
        quantity: 1,
        plannedCostMinor: 1800,
        unitCostMinor: 1800,
        priceFloorMinor: 2000,
        knowledgeState: "known",
        note: null,
        createdAt: now(),
        updatedAt: now(),
      },
    ],
    commandReceipts: [],
  };
}

const databaseName = "micro-prototype-local";
function clearDatabases() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => {
      const restoreRequest = indexedDB.deleteDatabase("micro-prototype-restore");
      restoreRequest.onsuccess = () => resolve();
      restoreRequest.onerror = () => reject(restoreRequest.error);
    };
    request.onerror = () => reject(request.error);
  });
}
afterEach(clearDatabases);

describe("G-004 — the five surviving families survive export/restore in a clean session over both adapters", () => {
  it.each([
    ["memory", () => new MemoryLocalStore()],
    ["indexeddb", () => new IndexedDbLocalStore()],
  ] as const)(
    "disabled capabilities and the whole 5-family snapshot persist through %s",
    async (_name, makeStore) => {
      const source = makeStore();
      const seeded = await source.replaceSnapshot(seededSnapshot());
      if (!seeded.ok) throw new Error(seeded.message);
      const transfers = new LocalTransferService(source, now);
      const exported = await transfers.createExport();
      if (!exported.ok) throw new Error(exported.message);
      const payload = JSON.stringify(exported.value);

      const target: PrototypeLocalStore = makeStore();
      const targetTransfers = new LocalTransferService(target, now);
      const preview = await targetTransfers.prepareRestore(payload);
      if (!preview.ok) throw new Error(preview.message);
      const confirmed = await targetTransfers.confirmImport(preview.value);
      if (!confirmed.ok) throw new Error(confirmed.message);

      /* أعلام تعطيل القدرات باقية كما كُتبت — لا فقدان ولا عودة بصمت. */
      const preferences = await target.getPreferences();
      if (!preferences.ok) throw new Error(preferences.message);
      expect([...(preferences.value?.disabledCapabilities ?? [])].sort()).toEqual(["inventory", "suppliers"]);
      expect(preferences.value?.backupReminderEnabled).toBe(false);

      /* بقية العائلات الأربع كذلك — لقطة الهدف تطابق لقطة المصدر حرفيًا. */
      const snapshot = await target.readSnapshot();
      if (!snapshot.ok) throw new Error(snapshot.message);
      expect(snapshot.value).toEqual(seededSnapshot());
      expect(snapshot.value.costEstimates?.[0]!.id).toBe("estimate-capabilities");
    },
  );

  it("an enabled surface stays enabled after a round-trip (no invented disablement)", async () => {
    const source = new MemoryLocalStore();
    const seeded = await source.replaceSnapshot({
      ...seededSnapshot(),
      preferences: { ...seededSnapshot().preferences!, disabledCapabilities: [] },
    });
    if (!seeded.ok) throw new Error(seeded.message);
    const transfers = new LocalTransferService(source, now);
    const exported = await transfers.createExport();
    if (!exported.ok) throw new Error(exported.message);
    const target = new MemoryLocalStore();
    const targetTransfers = new LocalTransferService(target, now);
    const preview = await targetTransfers.prepareRestore(JSON.stringify(exported.value));
    if (!preview.ok) throw new Error(preview.message);
    const confirmed = await targetTransfers.confirmImport(preview.value);
    if (!confirmed.ok) throw new Error(confirmed.message);
    const preferences = await target.getPreferences();
    if (!preferences.ok) throw new Error(preferences.message);
    expect(preferences.value?.disabledCapabilities ?? []).toEqual([]);
  });
});
