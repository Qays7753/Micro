/** @vitest-environment jsdom */
/**
 * المرحلة 1 (خ2 — أمر المالك 25/12/2026): اختبارات تنظيف نسخ بيانات
 * الحساب عند الخروج — الحالات الأربع في القبول: بيانات حساب محفوظة تُمسح؛
 * مخزن أداة يبقى؛ مخزن غير واضح يبقى ويسجَّل؛ خطوات غير مرسلة يُسأل عنها
 * قبل الخروج بنص الأمر الحرفي.
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearServerBackedAccountDataAfterSignout,
  confirmSignoutWithUnsentSteps,
  countUnsentDeliverySteps,
  SIGNOUT_KEPT_STORES,
  UNSSENT_STEPS_SIGNOUT_WARNING,
} from "@/application/session/accountSignoutClearance";
import { setOfflineOutboxStorage } from "@/application/delivery/deliveryExecutionV2Service";
import type { OfflineOutboxStorage } from "@/storage/delivery/offlineOutboxStorage";
import { IndexedDbLocalStore } from "@/storage/local/IndexedDbLocalStore";
import {
  costEstimateStore,
  ownerProfileStore,
  preferencesStore,
  profileStore,
} from "@/storage/local/indexedDbStores";
import type { PrototypeLocalStore } from "@/storage/local/types";

/** طابور في الذاكرة — يُحقن في خدمة التنفيذ (منفذ الاختبار الموثق). */
function inMemoryOutbox(initial: { id: string }[] = []): OfflineOutboxStorage {
  let entries: { id: string }[] = [...initial];
  return {
    read: () => entries as never,
    write: (next: never[]) => {
      entries = [...(next as { id: string }[])];
    },
  };
}

async function putRecord(table: "profile" | "owner", value: unknown): Promise<void> {
  if (table === "profile") {
    await store.saveProfile(value as never);
  } else {
    await store.saveOwnerProfile(value as never);
  }
}

async function countStore(name: string): Promise<number> {
  /* فتح اتصال مستقل للعد — اسم القاعدة المسجل نفسه. */
  const open = indexedDB.open("micro-prototype-local");
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<number>((resolve, reject) => {
      const request = db.transaction(name).objectStore(name).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

const profileRecord = {
  id: "local-profile",
  activityName: "مشروع الأمانة للحلويات",
  currency: "JOD",
  activityType: "custom_craft",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const ownerRecord = {
  id: "local-owner-profile",
  ownerId: "owner-1",
  displayName: "أحمد صاحب الحساب",
  email: "account@example.test",
  provider: null,
  externalAccountId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

let store: IndexedDbLocalStore;

beforeEach(async () => {
  store = new IndexedDbLocalStore();
  await putRecord("profile", profileRecord);
  await putRecord("owner", ownerRecord);
  await store.savePreferences({
    id: "local-preferences",
    theme: "light",
    dailyScheduleCapacityMinutes: null,
    workMode: null,
    actualTimeTrackingEnabled: false,
    installBannerDismissedAt: null,
  } as never);
  await store.saveCostEstimate({
    id: "ce-1",
    title: "تقدير أداة احسب التكلفة",
    currency: "JOD",
    materialItems: [],
    time: null,
    packagingMinor: 0,
    deliveryMinor: 0,
    wasteMinor: 0,
    safetyBufferMinor: 0,
    quantity: 1,
    plannedCostMinor: 1000,
    unitCostMinor: 1000,
    priceFloorMinor: 1200,
    knowledgeState: "estimated",
    note: null,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  } as never);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("خ2 — تنظيف نسخ بيانات الحساب عند الخروج", () => {
  it("بيانات الحساب المحفوظة (الأسماء) تُمسح من مخزني المالك والنشاط بأسمائهما", async () => {
    expect(await countStore(profileStore)).toBe(1);
    expect(await countStore(ownerProfileStore)).toBe(1);
    const report = await clearServerBackedAccountDataAfterSignout();
    expect(report.cleared).toContain(profileStore);
    expect(report.cleared).toContain(ownerProfileStore);
    expect(await countStore(profileStore)).toBe(0);
    expect(await countStore(ownerProfileStore)).toBe(0);
  });

  it("مخزن أداة «احسب التكلفة» يبقى كما كان — ومخازن التطبيق وغير الواضحة تبقى وتُسجَّل", async () => {
    const report = await clearServerBackedAccountDataAfterSignout();
    expect(await countStore(costEstimateStore)).toBe(1);
    expect(await countStore(preferencesStore)).toBe(1);
    /* التسجيل الصادق: ما يبقى مسجَّل بالأسماء (قاعدة الأمر: غير الواضح لا
     * يُمسح ويُذكر). */
    expect(report.kept).toEqual(SIGNOUT_KEPT_STORES);
    expect(report.kept).toContain("cost-estimates");
    expect(report.kept).toContain("command-receipts");
    expect(report.kept).toContain("form-drafts");
  });

  it("طابور خطوات السائق غير المرسلة يُفرغ مع الخروج", async () => {
    setOfflineOutboxStorage(inMemoryOutbox([{ id: "step-1" }, { id: "step-2" }]));
    expect(countUnsentDeliverySteps()).toBe(2);
    await clearServerBackedAccountDataAfterSignout();
    expect(countUnsentDeliverySteps()).toBe(0);
  });

  it("التحذير الحرفي عند خطوات غير مرسلة: السؤال قبل الخروج والرفض يوقف", () => {
    setOfflineOutboxStorage(inMemoryOutbox([{ id: "step-1" }]));
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(confirmSignoutWithUnsentSteps()).toBe(false);
    expect(confirmSpy).toHaveBeenCalledWith(UNSSENT_STEPS_SIGNOUT_WARNING);
    expect(UNSSENT_STEPS_SIGNOUT_WARNING).toBe("لديك خطوات لم تُرسل. الخروج سيمسحها. هل تريد الخروج؟");
    confirmSpy.mockReturnValue(true);
    expect(confirmSignoutWithUnsentSteps()).toBe(true);
  });

  it("بلا خطوات غير مرسلة لا سؤال إطلاقاً — الخروج مباشر", () => {
    setOfflineOutboxStorage(inMemoryOutbox([]));
    const confirmSpy = vi.spyOn(window, "confirm");
    expect(confirmSignoutWithUnsentSteps()).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
