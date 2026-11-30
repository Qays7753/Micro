/**
 * R11 W2b / OD-KEYS — W2-2 (تفعيل 2026-10-16، موجة المتابعة الموحدة):
 * اختبارات سلوك رفض مفاتيح `data` العلوية المجهولة بالحمولة المعتمدة من
 * المالك حرفيًا: رمز `validation_error` + النص العربي الدقيق في
 * `transferTopLevelDataKeys.ts` (المسجل append-only في ملحق اعتماد الحمولة).
 *
 * يثبت هذا الملف:
 *  1) الرفض بالحمولة الدقيقة (رمز + نص) لمفتاح واحد ولمفاتيح متعددة — بلا
 *     صدى لأسماء المفاتيح في الرسالة أبدًا.
 *  2) اشتقاق المجموعة المسموحة الإنتاجي مطابق لمفاتيح اللقطة الفارغة
 *     الكنونية (M6.1: 5 = عائلتان + 3 غير عائلية) — لا انجراف يدوي،
 *     ومطابقة العائلات المعدودة لمفاتيح العدادات الصارمة.
 *  3) كل مفاتيح المصدّر الصحيحة مقبولة، ومخرجات المصدّر الحية نظيفة فوق
 *     المهايئين معًا — لا مفتاح مجهول يصدره المصدّر نفسه فيُرفض ملفه.
 *  4) الرفض صفر كتابات: الجهاز كما هو بالضبط (deep-equal قبل/بعد) فوق
 *     المهايئين معًا.
 *  5) جولة التصدير الكاملة (استيراد صالح ← تأكيد ← إعادة تصدير) بايت-بايت
 *     كما كانت مطلوبة.
 *
 * M6.1 (المرحلة ٦ — قرار D-1/S6): لا مسار موروث بعد اليوم — البوابة على
 * كل ملف مقبول (الحالي وحده)، فحُذف طاقم الأزواج الـ24 والذهبيات القديمة.
 */
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { syncSha256Hex } from "@/lib/syncSha256";
import { IndexedDbLocalStore } from "@/storage/local/IndexedDbLocalStore";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import type { LocalStoreSnapshot } from "@/storage/local/types";
import { LocalTransferService } from "./localTransferService";
import { TRANSFER_ARRAY_FAMILY_ROLES, countedArrayFamilyKeys } from "./transferArrayFamilyRoles";
import { exportCountsOf } from "./transferCounters";
import {
  ALLOWED_TOP_LEVEL_DATA_KEYS,
  W2B_UNKNOWN_TOP_LEVEL_DATA_KEY_MESSAGE,
} from "./transferTopLevelDataKeys";

const NOW = () => "2026-12-16T00:00:00.000Z";
const ROGUE_KEY = "rogueUnknownSection";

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

type ExportFileShape = {
  format: string;
  version: number;
  schemaVersion: number;
  exportedAt: string;
  data: Record<string, unknown>;
  integrity?: { algorithm: string; digest: string };
  counts?: Record<string, number>;
  appVersion?: string;
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** لقطة بذر صادقة للعائلات الخمس (بديل الذهبيات القديمة بعد M6.1). */
function seededSnapshot(): LocalStoreSnapshot {
  return {
    profile: {
      id: "local-profile",
      activityName: "ورشة W2b",
      currency: "JOD",
      activityType: "custom_craft",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
    },
    ownerProfile: {
      id: "local-owner-profile",
      ownerId: "owner-w2b",
      displayName: null,
      email: null,
      provider: null,
      externalAccountId: null,
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
    },
    preferences: {
      id: "local-preferences",
      theme: "system",
      dailyScheduleCapacityMinutes: null,
      workMode: null,
      actualTimeTrackingEnabled: false,
      installBannerDismissedAt: null,
      lastVerifiedExportAt: null,
      updatedAt: "2026-12-16T00:00:00.000Z",
    },
    costEstimates: [
      {
        id: "estimate-w2b",
        title: "تقدير البذر",
        currency: "JOD",
        materialItems: [
          {
            name: "خيط",
            unit: "متر",
            quantity: 1,
            unitPriceMinor: 300,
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
        plannedCostMinor: 300,
        unitCostMinor: 300,
        priceFloorMinor: 350,
        knowledgeState: "known",
        note: null,
        createdAt: "2026-12-16T00:00:00.000Z",
        updatedAt: "2026-12-16T00:00:00.000Z",
      },
    ],
    commandReceipts: [
      {
        id: "cmd-w2b",
        commandId: "cmd-w2b",
        commandType: "cost_estimate_create",
        generation: "0",
        payloadVersion: 1,
        payloadDigest: "b".repeat(64),
        outcome: "confirmed" as const,
        resultRefs: ["cost_estimate:estimate-w2b"],
        failureCode: null,
        failureMessage: null,
        recordedAt: "2026-12-16T00:00:00.000Z",
      },
    ],
  };
}

/** إعادة ختم بصمة التكامل بعد أي تعديل على data — حتى يكون العطل الوحيد
 * هو العطل المقصود بالضبط (نفس ما يفعله الملف المُعاد ختمه). */
function restamp(file: ExportFileShape): ExportFileShape {
  const next = clone(file);
  next.integrity = { algorithm: "sha256", digest: syncSha256Hex(JSON.stringify(next.data)) };
  return next;
}

async function liveExport(makeStore: () => MemoryLocalStore | IndexedDbLocalStore) {
  const store = makeStore();
  const seeded = await store.replaceSnapshot(seededSnapshot());
  expect(seeded.ok).toBe(true);
  const transfers = new LocalTransferService(store, NOW);
  const exported = await transfers.createExport();
  if (!exported.ok) throw new Error(exported.message);
  return { store, transfers, exported: exported.value as unknown as ExportFileShape };
}

describe("W2b — derivation parity of the production allowed set", () => {
  it("the production allowed set equals the canonical empty-snapshot keys exactly (5 = 2 families + 3 non-family)", () => {
    /* M6.1 (D-1): العائلات المصفوفية صارت عائلتين بعد حذف إدارة مانج القديمة. */
    expect(ALLOWED_TOP_LEVEL_DATA_KEYS.size).toBe(5);
    expect([...ALLOWED_TOP_LEVEL_DATA_KEYS].sort()).toEqual(
      Object.keys(LocalTransferService.emptySnapshot()).sort(),
    );
    expect(Object.keys(TRANSFER_ARRAY_FAMILY_ROLES)).toHaveLength(2);
  });

  it("the counted array families equal the strict export-counts keys exactly (canonical parity)", () => {
    expect([...countedArrayFamilyKeys()].sort()).toEqual(
      Object.keys(exportCountsOf(LocalTransferService.emptySnapshot())).sort(),
    );
  });
});

describe("W2b — unknown top-level data keys are rejected with the exact owner payload (every accepted file is Current after M6.1)", () => {
  it("one unknown key is rejected with validation_error and the verbatim Arabic message", async () => {
    const { transfers, exported } = await liveExport(() => new MemoryLocalStore());
    const base = clone(exported);
    (base.data as Record<string, unknown>)[ROGUE_KEY] = { not: "a micro family" };
    const tampered = restamp(base);

    const prepared = transfers.prepareImport(JSON.stringify(tampered));
    expect(prepared.ok).toBe(false);
    if (prepared.ok) throw new Error("must be rejected");
    expect(prepared.code).toBe("validation_error");
    expect(prepared.message).toBe(W2B_UNKNOWN_TOP_LEVEL_DATA_KEY_MESSAGE);
    expect(prepared.message).toBe(
      "تعذّر استيراد الملف لأنه يحتوي على أقسام بيانات غير معروفة لهذا الإصدار. بقيت بيانات هذا الجهاز دون تغيير.",
    );
  });

  it("multiple unknown keys are rejected once with the same message and zero key-name echo", async () => {
    const { transfers, exported } = await liveExport(() => new MemoryLocalStore());
    const base = clone(exported);
    (base.data as Record<string, unknown>)[ROGUE_KEY] = 1;
    (base.data as Record<string, unknown>).anotherRogueSection = "x";
    (base.data as Record<string, unknown>).third_mystery_key = [1, 2, 3];
    const tampered = restamp(base);

    const prepared = transfers.prepareImport(JSON.stringify(tampered));
    expect(prepared.ok).toBe(false);
    if (prepared.ok) throw new Error("must be rejected");
    expect(prepared.code).toBe("validation_error");
    expect(prepared.message).toBe(W2B_UNKNOWN_TOP_LEVEL_DATA_KEY_MESSAGE);
    /* لا صدى لأسماء المفاتيح في الرسالة — ولا للمفتاح الأول ولا لغيره. */
    expect(prepared.message).not.toContain(ROGUE_KEY);
    expect(prepared.message).not.toContain("anotherRogueSection");
    expect(prepared.message).not.toContain("third_mystery_key");
  });

  it.each([
    ["memory", () => new MemoryLocalStore()],
    ["indexeddb", () => new IndexedDbLocalStore()],
  ] as const)(
    "rejection over %s performs zero writes — the device is unchanged exactly",
    async (_name, makeStore) => {
      const { store, transfers, exported } = await liveExport(makeStore);
      const before = await store.readSnapshot();
      if (!before.ok) throw new Error(before.message);

      const base = clone(exported);
      (base.data as Record<string, unknown>)[ROGUE_KEY] = [1, 2, 3];
      const tampered = restamp(base);
      const prepared = transfers.prepareImport(JSON.stringify(tampered));
      expect(prepared.ok).toBe(false);
      if (prepared.ok) throw new Error("must be rejected");
      expect(prepared.code).toBe("validation_error");

      /* صفر كتابات: القراءة العميقة بعد الرفض مطابقة تمامًا للقراءة قبله. */
      const after = await store.readSnapshot();
      if (!after.ok) throw new Error(after.message);
      expect(after.value).toEqual(before.value);
      /* ولا توجد قيمة مُحضّرة يمكن تأكيدها أصلًا — البوابة الوحيدة مغلقة. */
      expect("value" in prepared).toBe(false);
    },
  );
});

describe("W2b — every exporter-produced key stays accepted (no false rejection)", () => {
  it("the five exporter keys are all present and accepted", async () => {
    const { transfers, exported } = await liveExport(() => new MemoryLocalStore());
    for (const key of ["profile", "ownerProfile", "preferences", "costEstimates", "commandReceipts"]) {
      expect((exported.data as Record<string, unknown>)[key]).not.toBeUndefined();
    }
    const prepared = transfers.prepareImport(JSON.stringify(exported));
    expect(prepared.ok).toBe(true);
  });

  it.each([
    ["memory", () => new MemoryLocalStore()],
    ["indexeddb", () => new IndexedDbLocalStore()],
  ] as const)(
    "a full round trip over %s stays clean — the exporter never emits an unknown key so its own file passes",
    async (_name, makeStore) => {
      const { store, transfers } = await liveExport(makeStore);
      const exportedAgain = await transfers.createExport();
      if (!exportedAgain.ok) throw new Error(exportedAgain.message);
      const roundTrip = await transfers.prepareRestore(JSON.stringify(exportedAgain.value));
      if (!roundTrip.ok) throw new Error(roundTrip.message);
      const confirmed = await transfers.confirmImport(roundTrip.value);
      expect(confirmed.ok).toBe(true);
      const finalExport = await transfers.createExport();
      if (!finalExport.ok) throw new Error(finalExport.message);
      /* جولة كاملة: المفتاح المجهول لا يظهر أبدًا والمخرج بايت-بايت نظيف. */
      expect(findRogue(finalExport.value.data as Record<string, unknown>)).toBe(false);
      expect(finalExport.value.data).toEqual(seededSnapshot());
      void store;
    },
  );

  function findRogue(data: Record<string, unknown>): boolean {
    return Object.keys(data).some(key => !ALLOWED_TOP_LEVEL_DATA_KEYS.has(key));
  }
});
