/**
 * EXE-017 (الموجة ٣ — TOOL-002/CAT-001): اختبار حدود الملكية التقنية.
 *
 * يحرس القرار المعتمد: المالك التقني لسياسات الربح والتوزيع هو **المالية**،
 * وفحص سلامة الحسابات تابع تقنيًا للمالية، والنسخ الاحتياطي والاستعادة تابعان
 * للإعدادات/البيانات، والكتالوج مستهلك للنتائج لا مالكًا لسياسة مالية،
 * والسوق والنقل وحدة مستقبلية بلا أي كاتب مالي في حالة «قريبًا»، وأدواتي
 * المستقلة لا تكتب السجل المالي الرسمي إطلاقًا (و قراءتها له مقصورة على
 * مسارات التوافق الموثقة حتى الموجة الرابعة).
 *
 * هذا اختبار معماري ثابت (نمط routeKnowledgeSync): يقرأ مصادر الإنتاج حية
 * ويفشل عند أي انتهاك جديد — لا يعتمد على تشغيل الصفحات. الاستثناءات
 * الموثقة هنا هي عقد، لا تساهل: كل استثناء يسجل ملفه وسببه.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readdirSyncMarketPages(): string[] {
  const dir = fileURLToPath(new URL("../pages/market/", import.meta.url));
  try {
    return readdirSync(dir)
      .filter(name => name.endsWith(".tsx") && !name.includes(".test."))
      .map(name => readFileSync(join(dir, name), "utf8"));
  } catch {
    return [readRepoFile("../pages/Market.tsx")];
  }
}

function readRepoFile(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function listSourceFiles(dirRelative: string): string[] {
  const absolute = fileURLToPath(new URL(dirRelative, import.meta.url)).replace(/\/+$/, "");
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = `${dir}/${entry}`;
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) out.push(full);
    }
  };
  walk(absolute);
  return out.map(file => file.slice(file.indexOf("client/src/") + "client/src/".length));
}

const srcFiles = listSourceFiles("..");
/** قراءة ملف إنتاج داخل client/src بمساره النسبي. */
const readSrcFile = (path: string) => readRepoFile(`../${path}`);

/** كتاب المخزن المالي (الطبقة التنفيذية للواجهة) — تستثنى لأنها تنفذ العقد لا تستدعيه. */
const isStorageAdapter = (path: string) => path.startsWith("storage/local/");
const isTestFile = (path: string) => /\.test\.(ts|tsx)$/.test(path);

describe("EXE-017 — حدود الملكية التقنية (خريطة الملكية المعتمدة)", () => {
  /* M6.1 (المرحلة ٦ — جرد الحذف): اختبارات ملكية سياسات التوزيع
   * (recurringWorkService) واستحقاق المالك (ownerEntitlementService)
   * والكتالوج وخدمة فحص سلامة الحسابات (integrityCheckService) حُذفت مع
   * مجالاتها — الأبواب والمخازن والصفحات كلها زالت مع جرد الحذف. */

  it("أدواتي المستقلة: لا كاتبًا ماليًا في صفحاتها — كتابها الوحيد مخزن التقديرات المستقل", () => {
    const toolsPages = [
      "pages/Tools.tsx",
      /* S17 (DOC-026 / UNIT-033): ToolsIntegrity تقاعد ومساره القديم إحالة
       * إلى /settings. M6.1 (المرحلة ٦ — جرد الحذف): قسم «فحص البيانات»
       * نفسه أُزيل لاحقًا مع مانج المالية القديمة. */
      "pages/CostCalculator.tsx",
      "pages/EstimateDetail.tsx",
    ];
    /* أسماء الكتاب الممنوعة على أي خدمة غير costEstimates (مخزن الأداة المستقل). */
    const writerPattern =
      /\.(?:save|create|record|commit|update|delete|remove|reverse|deactivate|collect|distribute|confirm|reset|edit|restore)\w*\s*\(/g;
    for (const relative of toolsPages) {
      const content = readRepoFile(`../${relative}`);
      /* كتاب التقديرات نفسه مباح — الأداة تملك مخزنها. S10 (DOC-019):
       * دورة حساب T01 المحفوظ تمر بخدمتها الكسولة planningCalculations —
       * كتابها الوحيد مخزن التقديرات المستقل نفسه (PlanningCalculation-
       * LifecycleService فوق CostEstimateStore حصرًا)، فتُعفى كالكاتب
       * الأصلي نفسه؛ أي كاتب آخر يبقى ممنوعًا. */
      const withoutEstimateWriters = content
        .replace(/costEstimates\.\w+\s*\(/g, "allowed(")
        .replace(/planningCalculations\.\w+\s*\(/g, "allowed(")
        /* R3-F2: جسر حارس المحرر التوافقي — legacyGuard.save هو حفظ المحرر
         * نفسه (service.update فوق مخزن التقديرات المستقل حصرًا) مارًّا
         * بحارس التغييرات؛ لا كاتبًا جديدًا. */
        .replace(/legacyGuard\.save\s*\(/g, "allowed(");
      const violations = withoutEstimateWriters.match(writerPattern) ?? [];
      expect(
        violations,
        `${relative} يستدعي كاتبًا خارج مخزن التقديرات المستقل (${violations.join(", ")}) — الأداة المستقلة لا تكتب السجل المالي الرسمي.`,
      ).toEqual([]);
    }
  });

  it("أدواتي: خدمات السياق المستهلكة محصورة في قائمة التوافق الموثقة (لا قارئ سجل جديد)", () => {
    /* قائمة التوافق بعد P-4.2-2 (F03/T4/T5/T6): أدواتي أدوات مستقلة فقط —
     * حُذفت قراءات partyLedger/supplierPurchases (شارات الوحدات) وبطاقة
     * النسخ وصف السوق الميت وقسم حالة الوحدات كله.
     *
     * تحديث مؤرخ 2026-11-04 (S17 / DOC-026 — UNIT-033): صفحة ToolsIntegrity
     * تقاعد. M6.1 (المرحلة ٦ — جرد الحذف): قسم «فحص البيانات» نفسه أُزيل
     * لاحقًا مع مانج المالية القديمة وخدمة فحصها المحذوفة. */
    const allowedServicesByPage: Record<string, readonly string[]> = {
      /* S10 (DOC-019 — أمر b56967d8): +planningCalculations — دورة حساب T01
       * المحفوظ الكسولة (نفس مخزن التقديرات المستقل؛ سابقة assets/loans)،
       * لا قارئ سجل مالي جديد.
       * M6.1 (المرحلة ٦ — جرد الحذف): قارئ المخزون حُذف من الحاسبة مع
       * مجاله (R-14) — الأربعة الباقية هي الاستهلاك الحي. */
      "pages/CostCalculator.tsx": [
        "dataVersion",
        "costEstimates",
        "notifyDataChanged",
        "planningCalculations",
      ],
      /* S10 (UNIT-030/032 — أمر b56967d8): Tools صارت وجهة أدوات خمسة ساكنة
       * (بلا سياق خدمات — خمسة مداخل صرف) وEstimateDetail صارت إحالة إلى
       * الحاسبة؛ خرجا من قائمة التوافق. */
    };
    for (const [relative, allowed] of Object.entries(allowedServicesByPage)) {
      const content = readRepoFile(`../${relative}`);
      const destructure = content.match(/const\s*\{([^}]*)\}\s*=\s*usePrototypeServices\(\)/);
      expect(
        destructure,
        `${relative} لم يعد يستخدم سياق الخدمات — حدّث قائمة التوافق في هذا الاختبار.`,
      ).not.toBeNull();
      const consumed = (destructure?.[1] ?? "")
        .split(",")
        .map(name => name.trim())
        .filter(name => name.length > 0);
      const unexpected = consumed.filter(name => !allowed.includes(name));
      expect(
        unexpected,
        `${relative} يستهلك خدمات خارج قائمة التوافق (${unexpected.join(", ")}) — قراءة السجل المالي الرسمي من أدواتي قرار موثق لا إضافة صامتة.`,
      ).toEqual([]);
    }
  });

  it("السوق: خدمات شبكة فقط — بلا أي لمس لخدمات Manage أو تخزينه المحلي (EX-D18)", () => {
    /* الموجة 1 (سوق Micro — أمر wave-1.md الخطوة 4): الشاشة القديمة
     * Market.tsx حُذفت، وحد الملكية يسري على شاشات التصفح الجديدة كلها
     * تحت pages/market/ (وحد المخزن المستثنى الموثق: عمليات البحث الأخيرة
     * على الجهاز في application/market/marketRecentSearches.ts — نطاق
     * M-16 الموثق، لا خدمة ولا تخزين Micro المالي). */
    const marketFiles = readdirSyncMarketPages();
    for (const market of marketFiles) {
      expect(market.includes("usePrototypeServices")).toBe(false);
      expect(market.includes("@/storage/local/")).toBe(false);
      const allowedNetworkHomes = [
        "@/application/market",
        "@/application/network",
        "@/application/delivery",
        "@/application/input",
      ];
      const applicationImports = [...market.matchAll(/from "(@\/application\/[^"]+)"/g)].map(
        match => match[1],
      );
      for (const imported of applicationImports) {
        expect(allowedNetworkHomes.some(home => imported.startsWith(home))).toBe(true);
      }
    }
    /* مدخل النقل والتوصيل الحالي: حوار الترويسة — بلا خدمات أو كتابة. */
    const header = readRepoFile("../components/layout/AppHeader.tsx");
    expect(header.includes("usePrototypeServices")).toBe(false);
    expect(header.includes("@/storage/local/")).toBe(false);
  });

  it("النسخ الاحتياطي والاستعادة: خدمات النقل محصورة في وحدة الإعدادات وجذر التركيب", () => {
    /* وحدة الإعدادات/البيانات تملك النسخ والاستعادة: صفحتها ومكوناتها
     * (components/settings/*) وجذر التركيب الذي يبني الخدمات. */
    const isSettingsUnit = (path: string) =>
      path === "pages/Settings.tsx" ||
      path === "app/PrototypeServicesContext.tsx" ||
      path.startsWith("components/settings/");
    for (const path of srcFiles) {
      if (isTestFile(path)) continue;
      const content = readSrcFile(path);
      const transferImport = content.match(
        /(?:from\s*"|import\s*")@\/application\/transfers\/(?:localTransferService|guidedOpeningImportService)"/,
      );
      if (transferImport && !isSettingsUnit(path)) {
        throw new Error(
          `انتهاك ملكية: ${path} يستورد خدمات النقل/الاستعادة — المالك التقني هو الإعدادات/البيانات (pages/Settings.tsx) وجذر التركيب وحدهما.`,
        );
      }
    }
  });
});
