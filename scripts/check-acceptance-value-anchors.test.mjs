/**
 * Wave H (STR-623) ثم R4-B2 (2026-10-08): اختبارات مراسي قيم القبول —
 * حتمية بلا شبكة. بعد توحيد R4-B2 كانت المراسي تُثبت **الاستهلاك الكنوني
 * المباشر** (استيراد + بناء من المصدر) لا تساوي نسختين حرفيتين.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): انقرضت كل المواقع المرساة
 * بملفاتها في موجة حذف الإدارة القديمة (مواقع الاستهلاك الأربعة وعائلات
 * F-024 الست — انظر ترويسة الحارس)، فأُزيلت اختبارات المرساة الميتة معها.
 * بقيت: الاختبارات الوظيفية للمستخرجات (آلة الفحص — تبقى مسلّحة لأي تسجيل
 * مستقبلي بنفس الصرامة) والفحص الدخاني على المستودع الحي.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  extractStringLiterals,
  extractUnionValues,
  extractValidatorLiterals,
  checkAcceptanceValueAnchors,
} from "./check-acceptance-value-anchors.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url).replace(
  /check-acceptance-value-anchors\.test\.mjs$/,
  "check-acceptance-value-anchors.mjs",
);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* عينات نصية لوحدة المستخرجات — آلة الفحص تُغطى كوظائف خالصة بلا مواقع
 * حية (لا موقع مرساة بعد جرد الحذف M6.1). */
const COMPAT = `
export const LEGACY_AGREEMENT_SOURCES = ["conversation", "call", "in_person"] as const;
export const AGREEMENT_SOURCE_ACCEPTANCE = [
  "instagram",
  "whatsapp",
  ...LEGACY_AGREEMENT_SOURCES,
] as const;
`;
const CASH_TYPES =
  'export const cashWalletKinds = ["cash_drawer", "bank_account", "digital_wallet", "other"] as const;\n';
const STORAGE_TYPES = `export type ScheduleStatus = "scheduled" | "postponed" | "completed" | "cancelled";\n`;
const TFV = `export const isScheduleStatus = (value: unknown) =>
  value === "scheduled" || value === "postponed" || value === "completed" || value === "cancelled";
export function validShortCashDeclaration(value: unknown): boolean {
  return (
    (value.kind === "declaration" || value.kind === "reversal") &&
    (value.knowledge === "known" || value.knowledge === "estimated")
  );
}
`;

describe("check-acceptance-value-anchors (Wave H — STR-623، توحيد R4-B2، ثم إغلاق R4-REC-5)", () => {
  it("extractStringLiterals: resolves a bracketed list and its spread into one acceptance set", () => {
    expect(extractStringLiterals(COMPAT, "AGREEMENT_SOURCE_ACCEPTANCE = [")).toEqual([
      "instagram",
      "whatsapp",
      "conversation",
      "call",
      "in_person",
    ]);
    expect(extractStringLiterals(CASH_TYPES, "export const cashWalletKinds = [")).toEqual([
      "cash_drawer",
      "bank_account",
      "digital_wallet",
      "other",
    ]);
    expect(extractStringLiterals(CASH_TYPES, "export const missingAnchor = [")).toBeNull();
  });

  it("extractUnionValues: reads the string members of a type union after its anchor", () => {
    expect(extractUnionValues(STORAGE_TYPES, "export type ScheduleStatus =")).toEqual([
      "scheduled",
      "postponed",
      "completed",
      "cancelled",
    ]);
    expect(extractUnionValues(STORAGE_TYPES, "export type Nope =")).toBeNull();
  });

  it("extractValidatorLiterals: reads single-value and per-field validator literals", () => {
    expect(extractValidatorLiterals(TFV, "isScheduleStatus = ")).toEqual([
      "scheduled",
      "postponed",
      "completed",
      "cancelled",
    ]);
    expect(extractValidatorLiterals(TFV, "validShortCashDeclaration", ["kind", "knowledge"])).toEqual({
      kind: ["declaration", "reversal"],
      knowledge: ["known", "estimated"],
    });
  });

  it("M6.1 census: the anchor registry is empty on the live tree and the guard passes (documented re-anchor)", () => {
    const result = checkAcceptanceValueAnchors(REPO_ROOT);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.report.anchoredSites).toBe(0);
  });

  it("live repo smoke: the CLI exits 0 with the M6.1 census note", () => {
    const run = spawnSync(process.execPath, [SCRIPT_PATH, REPO_ROOT], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("acceptance-value-anchors: PASS");
    expect(run.stdout).toContain("M6.1");
  });
});
