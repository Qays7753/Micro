/** التحصين الكامل (المجموعة ٥): فحص اتساق التوثيق الحي مع الحقيقة المؤرخة (F-036/W4-B) —
 * §35 يسجل التصنيف والحد والترحيل وجدول الأمن والتشخيص وهوية البناء مع
 * التصحيح المؤرخ للدمج (`c0469e2`)، والمخطط/التصدير من مصدر الثوابت نفسه. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localSchemaVersion, localExportVersion } from "@/storage/local/types";

const currentState = readFileSync(
  fileURLToPath(new URL("../../../../docs/operations/current-state-log.md", import.meta.url)),
  "utf8",
);
const todo = readFileSync(fileURLToPath(new URL("../../../../todo.md", import.meta.url)), "utf8");

describe("documentation consistency — Group 5 boundaries implemented on the remediation branch", () => {
  it("current-state records the Group 5 section (§35) with the taxonomy and the boundary", () => {
    expect(currentState).toContain("§35. المجموعة ٥ — برنامج التحصين الكامل");
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("FormDraftService");
    expect(section35).toContain("legacyFormDraftMigration");
    expect(section35).toContain("micro.finance-draft.");
    expect(section35).toContain("micro.setup-draft.v1");
    expect(section35).toContain("runWhenProtected");
    expect(section35).toContain("localDiagnosticsService");
    expect(section35).toContain("buildIdentity");
    expect(section35).toContain("routeTemplateFor");
  });

  it("§35 records the write-verify-delete migration policy and the explicit restore requirement", () => {
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("اكتب←تحقق←احذف");
    expect(section35).toContain("فشل أي خطوة يُبقي القديمة");
    expect(section35).toContain("الاستعادة صارت");
  });

  it("§35 records the destructive-replacement rule: no lock is never verification", () => {
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("لا قفل = حجب صريح");
    expect(section35).toContain("غياب القفل ليس تحققًا");
    expect(section35).toContain("فشل قراءة سجل القفل = إقفال صادق");
    expect(section35).toContain("يبقى مفعّلًا");
  });

  it("§35 records the diagnostics contract: bounded, eight fields only, never uploaded", () => {
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("٢٥ إدخالًا / ٤٨٬٠٠٠ بايت");
    expect(section35).toContain("micro.diagnostics.v1");
    expect(section35).toContain("safeMessage");
    expect(section35).toContain("لا طلب شبكة");
  });

  it("§35 records the real build identity with the honest local fallback", () => {
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("GITHUB_SHA");
    expect(section35).toContain("CF_PAGES_COMMIT_SHA");
    expect(section35).toContain("micro-local-dev");
    expect(section35).toContain("VITE_APP_VERSION");
  });

  it("schema/export versions stay pinned from the constants source (تصحيح مؤرخ 2026-11-01 DOC-021/S12؛ كان 40/32 بعد DOC-014 S05؛ M6.1: التصدير 34→35 مع انكماش المظروف؛ M6.3: المخطط 42→43 بإسقاط مخازن مانج القديمة — قرار D-7), and the old placeholder is gone from export code", () => {
    /* S05 (DOC-014 / UNIT-037، 2026-10-29): ٤٠/٣٢ — عائلة الأطراف المحفوظة
     * بأمر S05 المأذون مع كامل أدلة التوافق/الترحيل في النطاق نفسه.
     * M6.1 (المرحلة ٦ — جرد الحذف، 2026): المظروف المحلي انكمش إلى العائلات
     * الخمس الباقية — التصدير ارتقى إلى 35 (يرفض الأقدم صراحة) والمخطط
     * بقي 42 (لا ترحيل بيانات). */
    expect(localSchemaVersion).toBe(43);
    expect(localExportVersion).toBe(35);
    const section35 = currentState.split("## §35.")[1] ?? "";
    expect(section35).toContain("٣٥/٢٧ بلا تغيير");
    const transferSource = readFileSync(
      fileURLToPath(new URL("./application/transfers/localTransferService.ts", import.meta.url)),
      "utf8",
    );
    expect(transferSource).not.toContain('appVersion: "micro-prototype-web"');
  });

  it("§210 records the ARCH-012 intentional retirement of the legacy draft migration before launch", () => {
    /* R11 ARCH-012 (2026-10-15): السجل المؤرخ يثبت أن توافق المسودات التراثية
     * تقاعد تقاعدًا مقصودًا قبل الإطلاق بقرار مالك — لا صمتًا ولا انجرافًا. */
    const section210 = currentState.split("## §210 ")[1] ?? "";
    expect(section210).toContain("ARCH012_RETIREMENT_COMPLETE — PR_READY");
    expect(section210).toContain("تقاعد ترحيل مسودات الصفحة التراثية (Outcome A)");
    expect(section210).toContain("legacyFormDraftMigration");
    expect(section210).toContain("micro.finance-draft.<type>.v1");
    expect(section210).toContain("micro.setup-draft.v1");
    expect(section210).toContain("FormDraftService");
    expect(section210).toContain("369");
  });

  it("todo reflects the program truth: Group 5 implemented on the branch, Group 6 not started", () => {
    const group5 = todo
      .split("\n")
      .find(
        line => line.includes("المجموعة ٥ — برنامج التحصين الكامل") && line.trimStart().startsWith("- ["),
      );
    expect(group5).toBeDefined();
    expect(group5?.trimStart().startsWith("- [x]")).toBe(true);
    expect(group5).toContain("PR #159 كان مفتوحًا وغير مدموج");
    const group6 = todo
      .split("\n")
      .find(
        line => line.includes("المجموعة ٦ — برنامج التحصين الكامل") && line.trimStart().startsWith("- ["),
      );
    expect(group6).toBeDefined();
    expect(group6?.trimStart().startsWith("- [x]")).toBe(true);
    expect(group6).toContain("PR #159 كان مفتوحًا وغير مدموج");
    const scanGate = todo
      .split("\n")
      .find(line => line.includes("بوابة ما بعد البرنامج") && line.trimStart().startsWith("- ["));
    /* المجموعة ٨ (المعالجة الرباعية): بوابة المسح أُغلقت بقبول المالك؛ الحارس
     * انتقل إلى بوابة الخطة الرباعية (٨–١١) — لا بدء تلقائي. */
    expect(scanGate?.trimStart().startsWith("- [x]")).toBe(true);
    expect(scanGate).toContain("راجع المكتشفات وقبلها ووافق على خطة المعالجة الرباعية");
    const remediationGate = todo
      .split("\n")
      .find(line => line.includes("خطة المعالجة الرباعية الموافَقة") && line.trimStart().startsWith("- ["));
    expect(remediationGate?.trimStart().startsWith("- [ ]")).toBe(true);
    expect(remediationGate).toContain("لا تبدأ أي منها إلا بمراجعة المالك لتقرير المجموعة السابقة وقبوله");
  });
});
