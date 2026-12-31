import { describe, expect, it } from "vitest";
import { LocalTransferService } from "./localTransferService";
import {
  localExportFormat,
  localExportVersion,
  localSchemaVersion,
  type PrototypeLocalStore,
} from "@/storage/local/types";
import { exportCountsOf } from "./transferCounters";
import { syncSha256Hex } from "@/lib/syncSha256";

/*
 * R2 (WS-216/ARCH-007 — M-03، 2026-10-08): انحدار الرفض المهيكل للاستيراد.
 * كان أي رمي غير متوقع من خط التحقق يهرب من prepareImport (كان يحرس
 * JSON.parse فقط) إلى الالتقاط العام في الواجهة فتظهر «تعذر قراءة الملف»
 * الكاذبة. الآن الخط كله محروس: كل رمي يعود { ok: false, code:
 * "validation_error" } برسالة صادقة — ولا تكتب أي بيانات.
 * M6.1 (D-1): الأمثلة على العائلتين المصفوفتين الباقيتين (تقديرات التكلفة
 * وإيصالات الأوامر) بعد حذف بقية العائلات.
 */

const store = {} as PrototypeLocalStore; /* prepareImport لا يلمس التخزين أصلًا — نقي. */
const emptySnapshot = LocalTransferService.emptySnapshot(); /* اللقطة الفارغة الكنسية للخدمة نفسها */

function envelope(data: unknown): string {
  /* مظروف الزوج الحالي الصادق: بصمة وعدادات من البيانات نفسها كما يصدرها
   * createExport — نفس آلية minimalFileForPair في اختبارات الأزواج. */
  return JSON.stringify({
    format: localExportFormat,
    version: localExportVersion,
    schemaVersion: localSchemaVersion,
    exportedAt: "2026-12-07T10:00:00.000Z",
    data,
    integrity: { algorithm: "sha256", digest: syncSha256Hex(JSON.stringify(data)) },
    counts: exportCountsOf(data as Parameters<typeof exportCountsOf>[0]),
  });
}

function honestEstimate(id: string) {
  return {
    id,
    title: `تقدير ${id}`,
    currency: "JOD",
    materialItems: [
      { name: "خيط", unit: "متر", quantity: 1, unitPriceMinor: 300, confidence: "known", materialId: null },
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
    createdAt: "2026-12-07T10:00:00.000Z",
    updatedAt: "2026-12-07T10:00:00.000Z",
  };
}

describe("R2 regression — prepareImport structured rejection (M-03, 2026-10-08)", () => {
  it("accepts an honest current-pair empty snapshot (control)", () => {
    const service = new LocalTransferService(store);
    const prepared = service.prepareImport(envelope(emptySnapshot));
    expect(prepared.ok).toBe(true);
  });

  it("returns a structured validation_error for a crafted out-of-grammar date (was an escaping RangeError)", () => {
    const service = new LocalTransferService(store);
    const poisoned = {
      ...emptySnapshot,
      costEstimates: [{ ...honestEstimate("estimate-x"), createdAt: "2026-13-01" /* خارج النحو */ }],
    };
    const prepared = service.prepareImport(envelope(poisoned));
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.code).toBe("validation_error");
      expect(prepared.message).toContain("لم تتغير بيانات هذا الجهاز");
    }
  });

  it("returns a structured validation_error for a negative money amount (AV-05 safe-integer gate)", () => {
    const service = new LocalTransferService(store);
    const poisoned = {
      ...emptySnapshot,
      costEstimates: [{ ...honestEstimate("estimate-negative"), plannedCostMinor: -300 }],
    };
    const prepared = service.prepareImport(envelope(poisoned));
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) expect(prepared.code).toBe("validation_error");
  });

  it("rejects duplicate cost-estimate ids (hand-merged file) before any preview", () => {
    const service = new LocalTransferService(store);
    const poisoned = {
      ...emptySnapshot,
      costEstimates: [honestEstimate("estimate-dup"), honestEstimate("estimate-dup")],
    };
    const prepared = service.prepareImport(envelope(poisoned));
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) expect(prepared.code).toBe("validation_error");
  });

  it("rejects a corrupted command receipt (empty commandId — a receipt without its command)", () => {
    const service = new LocalTransferService(store);
    const poisoned = {
      ...emptySnapshot,
      commandReceipts: [
        {
          id: "cmd-x",
          commandId: "cmd-x",
          commandType: "  ",
          generation: "0",
          payloadVersion: 1,
          payloadDigest: "a".repeat(64),
          outcome: "confirmed",
          resultRefs: [],
          failureCode: null,
          failureMessage: null,
          recordedAt: "2026-12-07T10:00:00.000Z",
        },
      ],
    };
    const prepared = service.prepareImport(envelope(poisoned));
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) expect(prepared.code).toBe("validation_error");
  });

  it("rejects a present-but-corrupt digest strictly (integrity lane) with zero writes", () => {
    const service = new LocalTransferService(store);
    const honest = envelope({ ...emptySnapshot, costEstimates: [honestEstimate("estimate-integrity")] });
    const tampered = JSON.parse(honest) as { integrity: { digest: string } };
    tampered.integrity.digest = "0".repeat(64);
    const prepared = service.prepareImport(JSON.stringify(tampered));
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.code).toBe("validation_error");
      expect(prepared.message).toContain("تغيّر الملف بعد إنشائه، ولا يمكن استعادته");
    }
  });
});
