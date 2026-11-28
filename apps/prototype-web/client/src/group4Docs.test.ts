/** التحصين الكامل (المجموعة ٤): فحص اتساق التوثيق الحي مع الحقيقة المؤرخة (F-036/W4-B) —
 * §34 يسجل القياس الفعلي والسقفين المفعّلين والبوابة الواحدة مع التصحيح
 * المؤرخ للدمج (`c0469e2`)، والمخطط/التصدير من مصدر الثوابت نفسه. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localSchemaVersion, localExportVersion } from "@/storage/local/types";

const currentState = readFileSync(
  fileURLToPath(new URL("../../../../docs/operations/current-state-log.md", import.meta.url)),
  "utf8",
);
const todo = readFileSync(fileURLToPath(new URL("../../../../todo.md", import.meta.url)), "utf8");

describe("documentation consistency — Group 4 bundle budget implemented on the remediation branch", () => {
  it("current-state records the Group 4 section (§34) with the measured baseline and the gate", () => {
    expect(currentState).toContain("§34. المجموعة ٤ — برنامج التحصين الكامل");
    const section34 = currentState.split("## §34.")[1] ?? "";
    expect(section34).toContain("check-bundle-budget.mjs");
    expect(section34).toContain("650_000");
    expect(section34).toContain("155_300");
    expect(section34).toContain("build.manifest");
    expect(section34).toContain("closeBundle");
  });

  it("§34 records the exact measured baseline and both ceilings in the same units", () => {
    const section34 = currentState.split("## §34.")[1] ?? "";
    expect(section34).toContain("٦٢٨٬٨٣٨");
    expect(section34).toContain("١٤٨٬٣٨٤");
    expect(section34).toContain("بايت عشري");
    expect(section34).toContain("zlib");
    expect(section34).toContain("مستوى ٩");
  });

  it("§34 carries the dated merge correction (F-036/W4-B) — no silent raise", () => {
    const section34 = currentState.split("## §34.")[1] ?? "";
    expect(section34).toContain("PR #159 كان مفتوحًا وغير مدموج");
    expect(section34).toContain("دُمج PR #159 لاحقًا في `c0469e2`");
    expect(section34).toContain("سقف نمو لا إذن برفعه");
    expect(section34).toContain("المجموعتان ٥ و٦ لم تبدآ");
  });

  it("schema and export versions match the code constants (40/33 (تصحيح مؤرخ 2026-11-01 DOC-021/S12؛ كان 40/32 بعد DOC-014 S05); the 35/27 statement stays as Group 4 history) — build tooling touches no store", () => {
    const section34 = currentState.split("## §34.")[1] ?? "";
    expect(section34).toContain("٣٥/٢٧ بلا تغيير");
    /* S05 (DOC-014، 2026-10-29): ٤٠/٣٢ — عائلة الأطراف المحفوظة بأمر S05
     * المأذون (نمط D-037 نفسه). */
    /* M6.3 (قرار D-7): المخطط 43 بعد إسقاط مخازن مانج القديمة. */
    expect(String(localSchemaVersion)).toBe("43");
    expect(String(localExportVersion)).toBe("35");
  });

  it("todo marks Group 4 done on the branch and pending merge — not merged", () => {
    const group4Line = todo
      .split("\n")
      .find(
        line => line.includes("المجموعة ٤ — برنامج التحصين الكامل") && line.trimStart().startsWith("- ["),
      );
    expect(group4Line).toBeDefined();
    expect(group4Line?.trimStart().startsWith("- [x]")).toBe(true);
    expect(group4Line).toContain("PR #159 كان مفتوحًا وغير مدموج");
    expect(group4Line).toContain("منفذة على الفرع");
    expect(group4Line).toContain("§34");
  });

  it("the canonical build command enforces the gate (package.json wiring)", () => {
    const appPackage = readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8");
    const parsed = JSON.parse(appPackage) as { scripts: Record<string, string> };
    /* W8 (برنامج ما بعد المسح، 2026-10-05): الدبوس يوسَّد عمدًا في نفس PR
     * التوصيل — أمر البناء صار يشغّل حارسي الميزانية والأسطح معًا (تقوية
     * البوابة لا إضعافها: سطحا lazy/precache كانا بلا حارس قبلاً).
     * EX-D18 (2026-11-12 — بوابة الكود): أُلحق بناء عامل الشبكة
     * (scripts/build-worker.mjs → dist/public/_worker.js) بعد الحارسين —
     * بعد بناء العميل مقصودًا كي لا يدخل العامل مانيست precache للـSW. */
    expect(parsed.scripts.build).toBe(
      "vite build && node scripts/check-bundle-budget.mjs && node scripts/check-bundle-surfaces.mjs && node scripts/build-worker.mjs",
    );
  });
});
