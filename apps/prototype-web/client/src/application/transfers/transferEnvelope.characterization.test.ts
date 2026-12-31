/**
 * Wave 3A (ARCH-002 / WS-212 — STR-405): اختبارات وصف مباشرة لبوابة المظروف.
 *
 * الغرض: تثبيت السلوك الحالي لـ transferEnvelope.ts مباشرة (كانت تغطيتها
 * غير مباشرة عبر localTransferService فقط): بوابة الزوج (الحالي وحده بعد
 * M6.1)، إكراه أنواع الزوج (لا مطابقة نصية)، ومسارات التحقق من بصمة
 * sha256 (الحاضرة الصحيحة، المعطوبة، الغائبة).
 *
 * هذه اختبارات وصف (characterization): تثبت ما هو عليه السلوك اليوم لا ما
 * «ينبغي» أن يكون — أي تغيير مقصود في البوابة يجعلها تفشل فيعاد النظر
 * بوعي. لا تغيير إنتاج هنا إطلاقًا.
 */
import { describe, expect, it } from "vitest";
import {
  isCurrentPair,
  UNSUPPORTED_EXPORT_VERSION_MESSAGE,
  verifyTransferIntegrity,
} from "./transferEnvelope";
import { localExportVersion, localSchemaVersion } from "@/storage/local/types";
import { syncSha256Hex } from "@/lib/syncSha256";

const DATA = { profile: null, preferences: null, costEstimates: [], commandReceipts: [] };
const envelope = (version: number, schemaVersion: number, extra: Record<string, unknown> = {}) => ({
  format: "micro-prototype-local-export",
  version,
  schemaVersion,
  exportedAt: "2026-12-01T10:00:00.000Z",
  data: DATA,
  ...extra,
});

describe("pair gate (current only — M6.1/S6: the legacy lane is gone)", () => {
  it("accepts exactly the current pair as current (constant-driven: 42/35 today, M6.3 will carry it automatically)", () => {
    expect(isCurrentPair(envelope(localExportVersion, localSchemaVersion) as never)).toBe(true);
    expect(isCurrentPair(envelope(localExportVersion - 1, localSchemaVersion) as never)).toBe(false);
    expect(isCurrentPair(envelope(localExportVersion, localSchemaVersion - 1) as never)).toBe(false);
  });

  it("rejects the immediately-previous released pairs (34/42 and 34/41) — no legacy acceptance anymore", () => {
    expect(isCurrentPair(envelope(34, 42) as never)).toBe(false);
    expect(isCurrentPair(envelope(34, 41) as never)).toBe(false);
    expect(isCurrentPair(envelope(25, 33) as never)).toBe(false);
    expect(isCurrentPair(envelope(99, 99) as never)).toBe(false);
  });

  it("rejects string-coerced pair values — no textual matching", () => {
    expect(isCurrentPair(envelope(`${localExportVersion}` as never, localSchemaVersion) as never)).toBe(
      false,
    );
    expect(isCurrentPair(envelope(localExportVersion, `${localSchemaVersion}` as never) as never)).toBe(
      false,
    );
  });

  it("carries the explicit no-migration rejection message for older backups (M6.1 — S6/D-11)", () => {
    /* النص المعتمد (أمر المالك 31/12/2026): إصدار قديم ولا استعادة، وشيء لم يتغير —
     * حرفيًا وبلا أي بادئة أداة (لا PH- ولا غيرها). */
    expect(UNSUPPORTED_EXPORT_VERSION_MESSAGE).toBe(
      "هذا الملف من إصدار قديم من Micro، ولا يمكن استعادته. لم تتغير بيانات هذا الجهاز.",
    );
  });
});

describe("integrity verification (sha256 envelope paths)", () => {
  it("accepts a current envelope with a correct digest", () => {
    const candidate = envelope(localExportVersion, localSchemaVersion, {
      integrity: { algorithm: "sha256", digest: syncSha256Hex(JSON.stringify(DATA)) },
    });
    expect(verifyTransferIntegrity(candidate as never)).toBeNull();
  });

  it("rejects a current envelope with a corrupted digest (before touching data)", () => {
    const candidate = envelope(localExportVersion, localSchemaVersion, {
      integrity: { algorithm: "sha256", digest: syncSha256Hex(JSON.stringify(DATA)).slice(0, -1) + "0" },
    });
    expect(verifyTransferIntegrity(candidate as never)).toContain("تغيّر الملف بعد إنشائه");
  });

  it("rejects a current envelope with no integrity block (AV-04 — envelope tampering)", () => {
    expect(verifyTransferIntegrity(envelope(localExportVersion, localSchemaVersion) as never)).toContain(
      "تبيّن أن الملف عُدّل بعد إنشائه",
    );
  });

  it("verifies a present-but-corrupt digest strictly whatever the pair claims", () => {
    const candidate = envelope(34, 42, {
      integrity: { algorithm: "sha256", digest: "0".repeat(64) },
    });
    expect(verifyTransferIntegrity(candidate as never)).toContain("تغيّر الملف بعد إنشائه");
  });
});
