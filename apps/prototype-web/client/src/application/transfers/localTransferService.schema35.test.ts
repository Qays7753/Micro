import { describe, expect, it } from "vitest";
import { LocalTransferService } from "./localTransferService";
import { MemoryLocalStore } from "@/storage/local/MemoryLocalStore";
import {
  localExportFormat,
  localExportVersion,
  localSchemaVersion,
  type LocalStoreSnapshot,
} from "@/storage/local/types";
import { UNSUPPORTED_EXPORT_VERSION_MESSAGE } from "./transferEnvelope";

/* M6.1 (المرحلة ٦ — قرار D-1/S6): تثبيت مظروف النسخة ٣٥ — العائلات الخمس
 * الباقية فقط، والزوج الحالي وحده مقبول. النسخ الأقدم (٣٤ وأقل — كل ما
 * قبل حذف إدارة مانج القديمة) تُرفض صراحةً برسالة الرفض المعتمدة: لا
 * ترحيل بيانات ولا مسار موروث.
 */

const NOW = "2026-12-01T08:00:00.000Z";

function seededSnapshot(name: string): LocalStoreSnapshot {
  return {
    profile: {
      id: "local-profile",
      activityName: name,
      currency: "JOD",
      activityType: "custom_craft",
      createdAt: NOW,
      updatedAt: NOW,
    },
    ownerProfile: {
      id: "local-owner-profile",
      ownerId: "owner-scheme35",
      displayName: "مالك المشروع",
      email: null,
      provider: null,
      externalAccountId: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
    preferences: {
      id: "local-preferences",
      theme: "system",
      dailyScheduleCapacityMinutes: 120,
      workMode: null,
      actualTimeTrackingEnabled: false,
      installBannerDismissedAt: null,
      backupReminderEnabled: true,
      disabledCapabilities: ["suppliers"],
      updatedAt: NOW,
    },
    costEstimates: [
      {
        id: "estimate-scheme35",
        title: "تقدير صادق",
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
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    commandReceipts: [
      {
        id: "cmd-scheme35",
        commandId: "cmd-scheme35",
        commandType: "cost_estimate_create",
        generation: "0",
        payloadVersion: 1,
        payloadDigest: "a".repeat(64),
        outcome: "confirmed" as const,
        resultRefs: ["cost_estimate:estimate-scheme35"],
        failureCode: null,
        failureMessage: null,
        recordedAt: NOW,
      },
    ],
  };
}

/* ملف ٣٤/٤٢ كما صدر فعلًا قبل M6.1 — بنيته القديمة (عائلات مانج المحذوفة
 * مع العائلات الباقية) لا تُفحص أصلًا: بوابة الزوج ترفضه قبلها. */
function v34ShapedFile(): Record<string, unknown> {
  return {
    format: "micro-prototype-local-export",
    version: 34,
    schemaVersion: 42,
    exportedAt: NOW,
    data: {
      profile: null,
      ownerProfile: null,
      preferences: null,
      drafts: [],
      orders: [],
      schedules: [],
      financialEvents: [],
      costEstimates: [],
      commandReceipts: [],
      cashWallets: [],
      assets: [],
      loans: [],
    },
  };
}

/* زوج موروث أقدم (٢٥/٣٣) — كان مقبولًا في السلسلة الموروثة قبل M6.1. */
function v25LegacyFile(): Record<string, unknown> {
  return {
    format: "micro-prototype-local-export",
    version: 25,
    schemaVersion: 33,
    exportedAt: NOW,
    data: { profile: null, preferences: null, drafts: [], orders: [], schedules: [] },
  };
}

describe("schema 35 export round-trip (M6.1 — D-1/S6)", () => {
  it("pins the current pair: export version 35 from the constant, schema pair constant-driven", () => {
    expect(localExportVersion).toBe(35);
    /* المخطط يبقى ٤٢ حتى M6.3 — الزوج يُقرأ من الثابتين فلا ينفك. */
    expect(`${localExportVersion}/${localSchemaVersion}`).toBe(`35/${localSchemaVersion}`);
  });

  it("round-trips the five surviving families verbatim through a verified export", async () => {
    const store = new MemoryLocalStore();
    const seeded = await store.replaceSnapshot(seededSnapshot("ورشة المخطط ٣٥"));
    if (!seeded.ok) throw new Error(seeded.message);

    const transfers = new LocalTransferService(store, () => NOW);
    const verified = await transfers.createVerifiedExport();
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.value.file.version).toBe(localExportVersion);
    expect(verified.value.file.schemaVersion).toBe(localSchemaVersion);
    expect(verified.value.summary).toMatchObject({
      profile: true,
      ownerProfile: true,
      preferences: true,
      costEstimates: 1,
      commandReceipts: 1,
    });
    /* المفاتيح العلوية للقطة خمسة بالضبط — لا عائلة محذوفة تُهرَّب. */
    expect(Object.keys(verified.value.file.data).sort()).toEqual(
      ["commandReceipts", "costEstimates", "ownerProfile", "preferences", "profile"].sort(),
    );

    const serialized = JSON.stringify(verified.value.file);
    const prepared = await transfers.prepareImport(serialized);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.value.file.data.profile?.activityName).toBe("ورشة المخطط ٣٥");
    expect(prepared.value.file.data.costEstimates?.[0]!.title).toBe("تقدير صادق");
    expect(prepared.value.file.data.commandReceipts?.[0]!.commandId).toBe("cmd-scheme35");
    expect(prepared.value.file.data.preferences?.disabledCapabilities).toEqual(["suppliers"]);
  });

  it("restores the five families into a clean store through the protected boundary", async () => {
    const source = new MemoryLocalStore();
    const seeded = await source.replaceSnapshot(seededSnapshot("مصدر الاستعادة"));
    if (!seeded.ok) throw new Error(seeded.message);
    const exported = await new LocalTransferService(source, () => NOW).createVerifiedExport();
    if (!exported.ok) throw new Error(exported.message);

    const target = new MemoryLocalStore();
    const targetTransfers = new LocalTransferService(target, () => NOW);
    const preview = await targetTransfers.prepareRestore(JSON.stringify(exported.value.file));
    if (!preview.ok) throw new Error(preview.message);
    const confirmed = await targetTransfers.confirmImport(preview.value);
    if (!confirmed.ok) throw new Error(confirmed.message);

    const snapshot = await target.readSnapshot();
    if (!snapshot.ok) throw new Error(snapshot.message);
    expect(snapshot.value.profile?.activityName).toBe("مصدر الاستعادة");
    expect(snapshot.value.ownerProfile?.ownerId).toBe("owner-scheme35");
    expect(snapshot.value.costEstimates).toHaveLength(1);
    expect(snapshot.value.commandReceipts).toHaveLength(1);
  });
});

describe("schema 35 rejects older backups explicitly (M6.1 — S6/D-11: لا ترحيل بيانات)", () => {
  it("rejects a v34-shaped file (the pair released right before the Manage v2 deletion) with the approved message, zero writes", async () => {
    const store = new MemoryLocalStore();
    const before = await store.readSnapshot();
    if (!before.ok) throw new Error(before.message);
    const transfers = new LocalTransferService(store, () => NOW);

    const prepared = await transfers.prepareImport(JSON.stringify(v34ShapedFile()));
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.code).toBe("validation_error");
    expect(prepared.message).toBe(UNSUPPORTED_EXPORT_VERSION_MESSAGE);
    /* الرسالة صريحة عن قرار عدم الترحيل وعن أن شيئًا لم يُمسّ. */
    expect(prepared.message).toContain("لا تُرحَّل ولا تُستورد");
    expect(prepared.message).toContain("بقيت بيانات هذا الجهاز دون تغيير");
    expect(prepared.message).toContain(`${localExportVersion}`);
    const after = await store.readSnapshot();
    if (!after.ok) throw new Error(after.message);
    expect(after.value).toEqual(before.value);
  });

  it("rejects an older legacy pair (25/33) that used to be accepted — the legacy lane is gone", async () => {
    const store = new MemoryLocalStore();
    const transfers = new LocalTransferService(store, () => NOW);
    const prepared = await transfers.prepareImport(JSON.stringify(v25LegacyFile()));
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.message).toBe(UNSUPPORTED_EXPORT_VERSION_MESSAGE);
  });

  it("rejects a newer unknown version just as honestly — only the current pair passes the gate", async () => {
    const store = new MemoryLocalStore();
    const transfers = new LocalTransferService(store, () => NOW);
    const future = { ...v34ShapedFile(), version: localExportVersion + 1, schemaVersion: localSchemaVersion };
    const prepared = await transfers.prepareImport(JSON.stringify(future));
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.message).toBe(UNSUPPORTED_EXPORT_VERSION_MESSAGE);
  });

  it("a half-migrated pair (35 export over an old schema, or 34 over the new one) never slips through", async () => {
    const store = new MemoryLocalStore();
    const transfers = new LocalTransferService(store, () => NOW);
    for (const [version, schemaVersion] of [
      [localExportVersion, localSchemaVersion - 1],
      [localExportVersion - 1, localSchemaVersion],
    ] as const) {
      const file = {
        format: localExportFormat,
        version,
        schemaVersion,
        exportedAt: NOW,
        data: LocalTransferService.emptySnapshot(),
      };
      const prepared = await transfers.prepareImport(JSON.stringify(file));
      expect(prepared.ok, `${version}/${schemaVersion}`).toBe(false);
    }
  });
});
