/** التحصين الكامل (المجموعة ٦): فحص اتساق الحوكمة والتوثيق الحي مع الحقيقة على
 * الفرع — §36 يسجل الحراس والسياسات والبوابة، وAGENTS.md يحمل قواعد التنفيذ
 * وبوابة المسح الهيكلي بعد تحديث المجموعة ٨ (المسح نُفّذ وقُبل وخطة المعالجة
 * الرباعية ٨–١١ موافَقة ببوابة مالك بين المجموعات — لا بدء تلقائي)، وقالب PR
 * يحمل الحقول الإلزامية، والأرقام الحدية (الزوج الحي من مصدر الثوابت نفسه،
 * سقف lint، سقفا الحزمة) متطابقة بين الكود والتوثيق بلا رفع صامت. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localSchemaVersion, localExportVersion } from "@/storage/local/types";
import { GZIP_BYTE_LIMIT, RAW_BYTE_LIMIT } from "../../scripts/check-bundle-budget.mjs";

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

/** يوحّد الفراغات (التغليف عبر الأسطر لا يكسر التوكّد). */
function normalize(text: string): string {
  return text.replace(/\s+/g, " ");
}

const agents = readRepoFile("../../../../AGENTS.md");
const currentState = readRepoFile("../../../../docs/operations/current-state-log.md");
const todo = readRepoFile("../../../../todo.md");
const prTemplate = readRepoFile("../../../../.github/pull_request_template.md");
const sliceTemplate = readRepoFile("../../../../docs/operations/slice-handoff-template.md");
const rootPackageJson = JSON.parse(readRepoFile("../../../../package.json"));
const rootVitestConfig = readRepoFile("../../../../vitest.config.ts");
/* شكل سجل نقاط اتصال الكيانات الدائمة كما يستهلكه هذا الاختبار — الكيانات
 * المصدَّرة تحمل حقل اللقطة وسببًا فارغًا، والمستثناة منه تحمل السبب
 * الإلزامي (≥١٠ محارف) — نفس العلاقة التي يحرسها check-entity-touchpoints.mjs. */
type ManifestObjectStore =
  | { store: string; snapshotField: string; notExportedReason: null }
  | { store: string; snapshotField: null; notExportedReason: string };
type ManifestLocalOnlyRecord = { record: string };
type EntityTouchpointsManifest = {
  policy: string;
  objectStores: readonly ManifestObjectStore[];
  localOnlyRecords: readonly ManifestLocalOnlyRecord[];
};
const manifest: EntityTouchpointsManifest = JSON.parse(
  readRepoFile("../../../../docs/quality/persistent-entity-touchpoints.json"),
);

describe("governance consistency — Group 6 prevention implemented on the remediation branch", () => {
  it("AGENTS.md carries the Group 6 execution rules (pre-read, understanding card, boundaries, stop rules)", () => {
    const rules = normalize(agents);
    expect(rules).toContain("## 10. قواعد التنفيذ غير القابلة للتفاوض");
    expect(rules).toContain("بطاقة فهم مكتوبة قبل الكود");
    expect(rules).toContain("خارج النطاق");
    expect(rules).toContain("حد الاستعادة");
    expect(rules).toContain("لا كتابة عمياء (blind read-modify-write)");
    expect(rules).toContain("localStorage");
    expect(rules).toContain("persistent-entity-touchpoints.json");
    expect(rules).toContain("check-secrets.mjs");
    expect(rules).toContain("check-test-focus.mjs");
    expect(rules).toContain("الافتراض الصامت لاستكمال التنفيذ ممنوع");
    expect(rules).toContain("شريحة واحدة قابلة للمراجعة");
    expect(rules).toContain("لا قواعد مجال");
  });

  it("AGENTS.md records the post-Group 6 structure-scan gate: scan performed and accepted, four-group plan owner-approved, no auto-start", () => {
    const gate = normalize(agents);
    expect(gate).toContain("## 11. بوابة ما بعد المجموعة ٦");
    expect(gate).toContain("المسح الهيكلي");
    expect(gate).toContain("structure-architecture-code-organization-scan-v1.md");
    expect(gate).toContain("راجع المكتشفات وقبلها ووافق على خطة المعالجة الرباعية (المجموعات ٨–١١)");
    expect(gate).toContain("لا معالجة هيكلية خارج الخطة الموافَقة");
    expect(gate).toContain("بوابة مالك بين المجموعات");
    expect(gate).toContain("لا يبدأ أي شيء تلقائيًا");
    expect(gate).toContain("قرار المالك مطلوب");
  });

  it("the PR template requires every mandated field with explicit not-applicable reasons", () => {
    const template = normalize(prTemplate);
    expect(template).toContain("الملفات/الوحدات المتغيرة");
    expect(template).toContain("ما لم يتغير عمدًا");
    expect(template).toContain("أثر المخطط/التصدير/الاستيراد/الترحيل");
    expect(template).toContain("الثبات التاريخي والعكس");
    expect(template).toContain("التزامن/الحتمية/إعادة المحاولة");
    expect(template).toContain("RTL/الوصول/الوضعين");
    expect(template).toContain("اختبارات النجاح");
    expect(template).toContain("اختبارات الفشل");
    expect(template).toContain("الترحيل/التوافق (released pairs/envelopes)");
    expect(template).toContain("التزامن/إعادة المحاولة");
    expect(template).toContain("حد الاستعادة (rollback boundary)");
    expect(template).toContain("فحص الأسرار والملفات المولدة");
    expect(template).toContain("المؤجل/القيود المعروفة");
    expect(template).toContain("قرار المالك مطلوب؟");
    expect(template).toContain("لا ينطبق — السبب");
    expect(template).toContain("المسح الهيكلي للقراءة فقط");
    expect(normalize(sliceTemplate)).toContain("حد الاستعادة (rollback boundary)");
    expect(normalize(sliceTemplate)).toContain("المسح الهيكلي للقراءة فقط");
  });

  it("current-state §36 records the guard map, policies, and the merge gate posture", () => {
    const section36 = normalize(currentState.split("## §36.")[1] ?? "");
    expect(section36).not.toBe("");
    expect(section36).toContain("pnpm guards");
    expect(section36).toContain("check-secrets.mjs");
    expect(section36).toContain("check-test-focus.mjs");
    expect(section36).toContain("check-entity-touchpoints.mjs");
    expect(section36).toContain("persistent-entity-touchpoints.json");
    expect(section36).toContain("٣٥/٢٧ بلا تغيير");
    expect(section36).toContain("37/37");
    expect(section36).toContain("650_000");
    expect(section36).toContain("155_300");
    expect(section36).toContain("بوابة الدمج النهائية");
    expect(section36).toContain("لا إعادة هيكلة");
    expect(section36).toContain("AGENTS.md");
  });

  it("schema/export versions stay 40/33 (تصحيح مؤرخ 2026-11-01 DOC-021/S12؛ كان 40/32 بعد DOC-014 S05؛ وكان 39/31 زوج S04 بأمر مالك) and the limits stay pinned between code and docs (no silent raise; gzip 155,300 per ADR-017 dated 2026-10-04)", () => {
    /* S05 (DOC-014، 2026-10-29): ٤٠/٣٣ اليوم (تصحيح مؤرخ 2026-11-01 DOC-021/S12؛ كان ٤٠/٣٢) — عائلة الأطراف المحفوظة بأمر S05
     * المأذون مع كامل أدلة التوافق/الترحيل في النطاق نفسه (نمط D-037). */
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026): التصدير 34→35 مع انكماش المظروف
     * إلى العائلات الخمس؛ ثم M6.3 (قرار D-7): المخطط 43 أسقط المخازن الـ34. */
    expect(localSchemaVersion).toBe(43);
    expect(localExportVersion).toBe(35);
    expect(RAW_BYTE_LIMIT).toBe(650_000);
    expect(GZIP_BYTE_LIMIT).toBe(155_300);
    const lintScript = rootPackageJson.scripts?.lint ?? "";
    expect(lintScript).toContain("--max-warnings 37");
    expect(lintScript).toContain("src");
    expect(lintScript).toContain("tests");
    expect(lintScript).toContain("apps/prototype-web/client/src");
    const section36 = normalize(currentState.split("## §36.")[1] ?? "");
    expect(section36).toContain("٣٥/٢٧ بلا تغيير");
    expect(section36).toContain("37/37");
  });

  it("governance docs carry the LIVE version pair from the code constants — stale counts fail (F-033/W4-B doc-numbers guard)", () => {
    const livePair = `${localSchemaVersion}/${localExportVersion}`;
    const rules = normalize(agents);
    expect(rules).toContain(`${livePair} اليوم`);
    expect(rules).toContain(`(${livePair}، سقف lint`);
    expect(rules).not.toContain("36/28 اليوم");
    expect(rules).not.toContain("35/27، سقف");
    const contract39 = normalize(
      readRepoFile("../../../../docs/contracts/39-export-envelope-integrity-contract.md"),
    );
    expect(contract39).toContain(`يثبت ${livePair} بين الكود والتوثيق`);
    /* F-033/W4-F: سطر «العقد التقني» كان يحمل الزوج المتقادم 35/27 كقيمة حية —
     * الآن يحمل تصحيحًا مؤرخًا بالزوج الحي، والحارس يمنع عودته صامتة. */
    expect(contract39).toContain(`اليوم هو ${livePair}`);
    expect(contract39).not.toContain("مثبتان في `storage/local/types.ts` ومربوطان باختبار حوكم");
    const contract40 = normalize(
      readRepoFile("../../../../docs/contracts/40-technical-ownership-map-contract.md"),
    );
    expect(contract40).toContain(`اليوم ${livePair}`);
    const documentIndex = normalize(readRepoFile("../../../../docs/00-document-index.md"));
    expect(documentIndex).toContain(`اليوم ${livePair}`);
  });

  it("the guards are wired into the canonical check chain and the test path (local == CI)", () => {
    expect(rootPackageJson.scripts?.guards).toContain("check-secrets.mjs");
    expect(rootPackageJson.scripts?.guards).toContain("check-test-focus.mjs");
    expect(rootPackageJson.scripts?.guards).toContain("check-entity-touchpoints.mjs");
    expect(rootPackageJson.scripts?.check).toContain("pnpm guards");
    expect(rootVitestConfig).toContain("scripts/**/*.test.mjs");
  });

  it("the persistent-entity manifest exists, covers all 40 stores (S05 added counterparties), and states its honest limits", () => {
    /* S05 (DOC-014، 2026-10-29): المخزن الأربعون counterparties (39/31 صار 40/32). */
    /* S14 (DOC-023): عائلتا المنسق (40 ← 42 مخزنًا). */
    /* الملحق §10.2-7-2 (2026-11-22 — DOC-041/WS-251): مخزن سجل اسأل المحلي النصي عند منفذ التخزين في المهائئن كليهما (42 ← 43 مخزنًا — نمط مسودات النماذج). */
    /* M6.3 (قرار D-7): التسعة الباقية بعد إسقاط مخازن مانج القديمة. */
    expect(manifest.objectStores).toHaveLength(9);
    const notExported = manifest.objectStores.filter(entry => entry.snapshotField === null);
    /* S02-A (SH-02/SH-03): مخزن حماية الاستبدال مستثنى من التصدير؛ وM6.1
     * (المرحلة ٦ — جرد الحذف): عائلات لقطة مخازن مانج المالية القديمة
     * الأربعة والثلاثين زالت معها (المظروف انكمش إلى العائلات الخمس —
     * D-1/S6) فصارت خارج التصدير بسبب موثق حتى إسقاطها الفيزيائي في M6.3. */
    expect(notExported.length).toBe(4);
    for (const store of ["ask-history", "form-drafts", "local-security", "restore-protection"]) {
      expect(notExported.some(entry => entry.store === store)).toBe(true);
    }
    /* العائلات الخمس الباقية في المظروف (M6.1) — ومنها cost-estimates لأدواتي. */
    const exportedStores = manifest.objectStores
      .filter(entry => entry.snapshotField !== null)
      .map(entry => entry.store);
    expect(exportedStores.sort()).toEqual([
      "activity-profile",
      "command-receipts",
      "cost-estimates",
      "local-preferences",
      "owner-profile",
    ]);
    for (const entry of notExported) {
      expect(entry.notExportedReason.length).toBeGreaterThanOrEqual(10);
    }
    expect(manifest.localOnlyRecords.map(record => record.record)).toContain("micro.diagnostics.v1");
    expect(manifest.policy).toContain("لا يثبت كفاية الاختبارات دلاليًا");
  });

  it("todo reflects the program truth: scan gate closed with owner acceptance; four-group plan gated per group", () => {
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
    expect(scanGate).toBeDefined();
    expect(scanGate?.trimStart().startsWith("- [x]")).toBe(true);
    expect(scanGate).toContain("للقراءة فقط — نُفّذ وأُغلق");
    expect(scanGate).toContain("structure-architecture-code-organization-scan-v1.md");
    expect(scanGate).toContain("راجع المكتشفات وقبلها ووافق على خطة المعالجة الرباعية");
    const remediationGate = todo
      .split("\n")
      .find(line => line.includes("خطة المعالجة الرباعية الموافَقة") && line.trimStart().startsWith("- ["));
    expect(remediationGate).toBeDefined();
    expect(remediationGate?.trimStart().startsWith("- [ ]")).toBe(true);
    expect(remediationGate).toContain("لا تبدأ أي منها إلا بمراجعة المالك لتقرير المجموعة السابقة وقبوله");
    expect(remediationGate).toContain("لا بدء تلقائي");
  });
});
