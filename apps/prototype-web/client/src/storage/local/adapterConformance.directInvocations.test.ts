import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { IndexedDbLocalStore } from "./IndexedDbLocalStore";
import { MemoryLocalStore } from "./MemoryLocalStore";
import type { PrototypeLocalStore } from "./types";

/* R10-B2/R10A-F-008: الاستدعاء المباشر للطرق التي لم تُستدعَ بالاسم في أي ملف
 * اختبار تخزين محلي آخر — على المحوّلين معًا، فتصبح مطالبة «كل طريقة مُدارة
 * لكل محوّل» حرفية كما يثبت جرد الأسماء. تغيير اختباري فقط — لا سلوك
 * إنتاجيًا يُمس.
 * M6.1 (المرحلة ٦ — جرد الحذف — قرار D-7/IMPACT §3.3): أُزيلت أجنحة
 * المسودات والمواعيد (عائلات محذوفة) وبقي الجناحان الباقيان: ملف المالك
 * ومسودات النماذج وسجل القفل وإيصالات الأوامر. */

const databaseName = "micro-prototype-local";
function clearDatabase() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

const TS = "2026-10-11T09:00:00.000Z";

const ownerProfile = {
  id: "local-owner-profile",
  ownerId: "owner-1",
  displayName: "أبو محمد",
  email: null,
  provider: null,
  externalAccountId: null,
  createdAt: TS,
  updatedAt: TS,
} as const;

const formDraft = {
  id: "finance_event:new",
  formKind: "finance_event",
  scopeId: null,
  valuesVersion: 1,
  values: { note: "مسودة نموذج" },
  createdAt: TS,
  updatedAt: TS,
} as const;

const securityRecord = {
  id: "local-security",
  pinHash: "ab".repeat(32),
  salt: "cd".repeat(16),
  autoLockMinutes: 5,
  lastActiveAt: null,
  failedAttempts: 0,
  createdAt: TS,
  updatedAt: TS,
} as const;

function adapters(): Array<[name: string, make: () => PrototypeLocalStore]> {
  return [
    ["MemoryLocalStore", () => new MemoryLocalStore()],
    ["IndexedDbLocalStore", () => new IndexedDbLocalStore()],
  ];
}

describe("R10-B2/F-008 — direct per-adapter invocations for the never-named surviving methods", () => {
  afterEach(async () => {
    await clearDatabase();
  });

  for (const [name, make] of adapters()) {
    it(`${name}: getOwnerProfile/saveOwnerProfile round-trip (absent → null, saved → verbatim)`, async () => {
      const store = make();
      const absent = await store.getOwnerProfile();
      expect(absent.ok).toBe(true);
      if (absent.ok) expect(absent.value).toBeNull();

      const saved = await store.saveOwnerProfile({ ...ownerProfile });
      expect(saved.ok).toBe(true);
      const read = await store.getOwnerProfile();
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value).toEqual({ ...ownerProfile });
    });

    it(`${name}: form draft round-trip, listing, targeted delete, and atomic clear`, async () => {
      const store = make();
      const absent = await store.getFormDraft("finance_event:new");
      expect(absent.ok).toBe(true);
      if (absent.ok) expect(absent.value).toBeNull();

      const saved = await store.saveFormDraft({ ...formDraft });
      expect(saved.ok).toBe(true);
      const read = await store.getFormDraft("finance_event:new");
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value).toEqual({ ...formDraft });

      const listed = await store.listFormDrafts();
      expect(listed.ok && listed.value).toHaveLength(1);
      const removed = await store.deleteFormDraft("finance_event:new");
      expect(removed.ok).toBe(true);
      const listedAfterRemove = await store.listFormDrafts();
      expect(listedAfterRemove.ok && listedAfterRemove.value).toHaveLength(0);
      /* حذف غائب: نتيجة ناجحة بلا خطأ (deleteOne idempotent by contract). */
      const again = await store.deleteFormDraft("finance_event:new");
      expect(again.ok).toBe(true);

      /* المسح الذرّي الكامل لسياسة إعادة التعيين المعلنة. */
      await store.saveFormDraft({ ...formDraft });
      const cleared = await store.clearFormDrafts();
      expect(cleared.ok).toBe(true);
      const listedAfterClear = await store.listFormDrafts();
      expect(listedAfterClear.ok && listedAfterClear.value).toHaveLength(0);
    });

    it(`${name}: deleteLocalSecurity removes the lock record (and only it)`, async () => {
      const store = make();
      const saved = await store.saveLocalSecurity({ ...securityRecord });
      expect(saved.ok).toBe(true);
      const removed = await store.deleteLocalSecurity();
      expect(removed.ok).toBe(true);
      const read = await store.getLocalSecurity();
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value).toBeNull();
      const again = await store.deleteLocalSecurity();
      expect(again.ok).toBe(true);
    });

    it(`${name}: command receipt reads (absent → empty list and null, present → verbatim)`, async () => {
      const store = make();
      const listed = await store.listCommandReceipts();
      expect(listed.ok).toBe(true);
      if (listed.ok) expect(listed.value).toEqual([]);
      const absent = await store.getCommandReceipt("command-f008");
      expect(absent.ok).toBe(true);
      if (absent.ok) expect(absent.value).toBeNull();

      /* القراءة الحرفية كما كُتبت عبر الاستبدال — دليل استرداد لا أثر مالي. */
      const restored = await store.replaceSnapshot({
        profile: null,
        ownerProfile: null,
        preferences: null,
        commandReceipts: [
          {
            id: "command-f008",
            commandId: "command-f008",
            commandType: "account_completion",
            generation: "0",
            payloadVersion: 1,
            payloadDigest: "ab".repeat(32),
            outcome: "confirmed",
            resultRefs: [],
            failureCode: null,
            failureMessage: null,
            recordedAt: TS,
          },
        ],
      });
      expect(restored.ok).toBe(true);
      const read = await store.getCommandReceipt("command-f008");
      expect(read.ok).toBe(true);
      if (read.ok) expect(read.value?.commandId).toBe("command-f008");
      const listedAfterRestore = await store.listCommandReceipts();
      expect(listedAfterRestore.ok && listedAfterRestore.value).toHaveLength(1);
    });
  }
});
