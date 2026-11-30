/**
 * المجموعة ٦ (برنامج التحصين الكامل): اختبارات حدود الطبقات عبر محرك ESLint
 * نفسه (lintText فوق eslint.config.js الحقيقي بلا نسخ مزيفة) — حتمية بلا
 * شبكة ولا نوم ولا ملفات مؤقتة (المصادر المختبرة نصوص حرفية).
 *
 * تغطي: نقاء المجال (استيراد نسبي مسموح؛ React/حزمة خارجية/استيراد ديناميكي
 * ممنوع)، حدود المتصفح داخل المجال، بقاء حظر Math (D-02) وإعفاء shared
 * الموجود (إثبات أن تغييرات المجموعة ٦ لم تُضعف القاعدة القديمة)، استثناء
 * أداة اختبار المجال (vitest)، منع تخزين المتصفح من الصفحات/المكونات مع
 * الاستثناء الموثق لملفات اختبار الصفحات، وبقاء القواعد الموجودة قبل
 * المجموعة ٦ فعالة (React داخل application/storage، ومنع استيراد التخزين
 * من الصفحات مع سماح استيراد الأنواع).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PAGE = "apps/prototype-web/client/src/pages/Fixture.tsx";
const PAGE_TEST = "apps/prototype-web/client/src/pages/Fixture.dom.test.tsx";
const COMPONENT = "apps/prototype-web/client/src/components/Fixture.tsx";
const APPLICATION = "apps/prototype-web/client/src/application/FixtureService.ts";

/** مسارات مطلقة تحت جذر المستودع كي يطابقها محرك التهيئة المسطحة كما في lint الحقيقي. */
function absolute(relative) {
  return path.join(ROOT, relative);
}

let eslint;
beforeAll(async () => {
  eslint = new ESLint({ cwd: ROOT });
});

/** يمرر النص على المحرك ويعيد رسائل القواعد (severity 2) مع ruleId فقط. */
async function ruleIdsFor(relativePath, code) {
  const [result] = await eslint.lintText(code, { filePath: absolute(relativePath) });
  return (result?.messages ?? []).filter(m => m.severity === 2).map(m => m.ruleId);
}

describe("layer boundary fixtures — domain purity (Group 6)", () => {
  it("allows relative domain imports and blocks react, external packages, and dynamic imports", async () => {
    const clean = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      'import type { Money } from "../shared/index.js";\nexport const x = 1;\n',
    );
    expect(clean).toEqual([]);
    const react = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      'import { useMemo } from "react";\nexport const x = useMemo;\n',
    );
    expect(react).toContain("no-restricted-syntax");
    const external = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      'import lodash from "lodash-es";\nexport const x = lodash;\n',
    );
    expect(external).toContain("no-restricted-syntax");
    const dynamic = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      'export async function load() {\n  return import("lodash-es");\n}\n',
    );
    expect(dynamic).toContain("no-restricted-syntax");
  });

  it("blocks browser globals inside domain source", async () => {
    const windowHit = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      "export const w = window.innerWidth;\n",
    );
    expect(windowHit).toContain("no-restricted-globals");
    const storageHit = await ruleIdsFor(
      "src/domain/fixture/policies.ts",
      'export const v = localStorage.getItem("k");\n',
    );
    expect(storageHit).toContain("no-restricted-globals");
  });

  it("keeps the D-02 Math ban active while preserving the shared exemption (no weakening by Group 6)", async () => {
    const domain = await ruleIdsFor("src/domain/fixture/policies.ts", "export const r = Math.round(1.5);\n");
    expect(domain).toContain("no-restricted-syntax");
    const shared = await ruleIdsFor(
      "src/domain/shared/fixtureHelpers.ts",
      "export const r = Math.round(1.5);\n",
    );
    expect(shared).toEqual([]);
  });

  it("allows the vitest harness import in domain tests (documented test-only exception)", async () => {
    const ids = await ruleIdsFor(
      "src/domain/fixture/policies.test.ts",
      'import { describe, expect, it } from "vitest";\ndescribe("x", () => {\n  it("y", () => expect(1).toBe(1));\n});\n',
    );
    expect(ids).toEqual([]);
  });
});

describe("layer boundary fixtures — pages/components storage boundary (Group 6)", () => {
  it("blocks window.localStorage, globalThis.localStorage, and the bare global in production pages", async () => {
    const viaWindow = await ruleIdsFor(
      PAGE,
      'export function read() {\n  return window.localStorage.getItem("k");\n}\n',
    );
    expect(viaWindow).toContain("no-restricted-syntax");
    const viaGlobalThis = await ruleIdsFor(
      COMPONENT,
      'export function read() {\n  return globalThis.localStorage.getItem("k");\n}\n',
    );
    expect(viaGlobalThis).toContain("no-restricted-syntax");
    const bare = await ruleIdsFor(PAGE, 'export function read() {\n  return localStorage.getItem("k");\n}\n');
    expect(bare).toContain("no-restricted-globals");
  });

  it("keeps the documented exception for page/component test harnesses (production boundary untouched)", async () => {
    const ids = await ruleIdsFor(
      PAGE_TEST,
      'import { it } from "vitest";\nit("seeds storage", () => {\n  window.localStorage.setItem("k", "v");\n});\n',
    );
    expect(ids).toEqual([]);
  });
});

describe("layer boundary fixtures — pre-existing rules stay active (Group 6 must not weaken them)", () => {
  it("still bans React imports in application and storage layers", async () => {
    const appHit = await ruleIdsFor(
      APPLICATION,
      'import { useMemo } from "react";\nexport const x = useMemo;\n',
    );
    expect(appHit).toContain("no-restricted-imports");
    const storageHit = await ruleIdsFor(
      "apps/prototype-web/client/src/storage/local/FixtureStore.ts",
      'import { useMemo } from "react";\nexport const x = useMemo;\n',
    );
    expect(storageHit).toContain("no-restricted-imports");
  });

  it("still bans value imports of the storage layer from pages while allowing type imports", async () => {
    const valueHit = await ruleIdsFor(
      PAGE,
      'import { localSchemaVersion } from "@/storage/local/types";\nexport const v = localSchemaVersion;\n',
    );
    expect(valueHit).toContain("no-restricted-imports");
    const typeOnly = await ruleIdsFor(
      PAGE,
      'import type { StorageResult } from "@/storage/local/types";\nexport type R = StorageResult<number>;\n',
    );
    expect(typeOnly).toEqual([]);
  });
});

/* المجموعة ٨ (المعالجة الرباعية — STR-005): طبقة التطبيق لا تعتمد على
 * الواجهة إطلاقًا — لا قيمًا ولا أنواعًا من @/components أو @/pages؛
 * النوع الذي يحتاجه التطبيق يملكه التطبيق (نقل MaterialSuggestion). */
describe("layer boundary fixtures — application must not depend on UI (Group 8, STR-005)", () => {
  it("blocks component/page imports from application files - value AND type-only", async () => {
    const valueHit = await ruleIdsFor(
      APPLICATION,
      'import { MaterialSheet } from "@/components/cost/MaterialSheet";\nexport const x = MaterialSheet;\n',
    );
    expect(valueHit).toContain("no-restricted-imports");
    const typeHit = await ruleIdsFor(
      APPLICATION,
      'import type { MaterialSuggestion } from "@/components/cost/MaterialSheet";\nexport type S = MaterialSuggestion;\n',
    );
    expect(typeHit).toContain("no-restricted-imports");
    const pageHit = await ruleIdsFor(
      APPLICATION,
      'import type { CostCalculatorHandle } from "@/pages/CostCalculator";\nexport type H = CostCalculatorHandle;\n',
    );
    expect(pageHit).toContain("no-restricted-imports");
    const storageTypeHit = await ruleIdsFor(
      "apps/prototype-web/client/src/storage/local/FixtureStore.ts",
      'import type { MaterialSuggestion } from "@/pages/CostCalculator";\nexport type S = MaterialSuggestion;\n',
    );
    expect(storageTypeHit).toContain("no-restricted-imports");
  });

  it("keeps legitimate application imports passing (application/domain/presentation) and the moved type clean", async () => {
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): كان العينان على وحدات
     * المخزون المحذوفة (inventoryMaterialService و@micro-domain/
     * inventory-material) — أُعيد إرساء العينات إلى وحدات حية (التقديرات
     * والتخطيط والمجال المشترك). */
    const legitimate = await ruleIdsFor(
      APPLICATION,
      'import type { CostEstimate } from "@/application/estimates/costEstimateService";\nimport type { PlanningInputs } from "@/application/planning/planningToolsService";\nimport type { Money } from "@micro-domain/shared/index.js";\nexport type O = CostEstimate & { p: PlanningInputs; m: Money };\n',
    );
    expect(legitimate).toEqual([]);
    /* الملف الحقيقي يجب أن يمر نظيفًا على المحرك نفسه — البرهان أن الحارس
     * لا يمنع المسار القانوني الذي أنشئ له (M6.1: ملف تقديرات حي بدل
     * وحدة اقتراحات المخزون المحذوفة). */
    const realSource = await eslint.lintText(
      (await import("node:fs")).readFileSync(
        path.join(ROOT, "apps/prototype-web/client/src/application/estimates/costEstimateService.ts"),
        "utf8",
      ),
      {
        filePath: path.join(
          ROOT,
          "apps/prototype-web/client/src/application/estimates/costEstimateService.ts",
        ),
      },
    );
    expect((realSource[0]?.messages ?? []).filter(m => m.severity === 2)).toEqual([]);
  });
});

/* المجموعة ٨ (المعالجة الرباعية — STR-037): قشرة التطبيق app/ لا تلمس
 * التخزين في زمن التشغيل إلا بالاستثناءين الموثقين (StartupGate وجذر
 * التركيب) — نفس سياسة الصفحات/المكونات مع سماح الأنواع. */
describe("layer boundary fixtures — app shell storage boundary (Group 8, STR-037)", () => {
  it("blocks runtime storage imports from unrelated app-shell files while allowing type-only imports", async () => {
    const runtimeHit = await ruleIdsFor(
      "apps/prototype-web/client/src/app/FixtureGate.tsx",
      'import { requestPersistentStorage } from "@/storage/local/persistentStorage";\nexport const x = requestPersistentStorage;\n',
    );
    expect(runtimeHit).toContain("no-restricted-imports");
    const storeHit = await ruleIdsFor(
      "apps/prototype-web/client/src/app/FixtureRouter.tsx",
      'import { createBrowserLocalStore } from "@/storage/local/createBrowserLocalStore";\nexport const s = createBrowserLocalStore;\n',
    );
    expect(storeHit).toContain("no-restricted-imports");
    const typeOnly = await ruleIdsFor(
      "apps/prototype-web/client/src/app/FixtureGate.tsx",
      'import type { StorageFailure } from "@/storage/local/types";\nexport type F = StorageFailure;\n',
    );
    expect(typeOnly).toEqual([]);
  });

  it("proves the two documented exceptions pass on the real files (StartupGate persistence request, composition root store factory)", async () => {
    const readReal = async relative =>
      (await import("node:fs")).readFileSync(path.join(ROOT, relative), "utf8");
    for (const relative of [
      "apps/prototype-web/client/src/app/StartupGate.tsx",
      "apps/prototype-web/client/src/app/PrototypeServicesContext.tsx",
    ]) {
      const [result] = await eslint.lintText(await readReal(relative), {
        filePath: path.join(ROOT, relative),
      });
      expect(
        (result?.messages ?? []).filter(m => m.ruleId === "no-restricted-imports"),
        relative,
      ).toEqual([]);
    }
  });
});

/* المجموعة ٨ (STR-038): حظر Math.round/Math.floor في طبقة التطبيق —
 * تحويلات المال/الكمية لمعينات المجال (D-02)؛ الاستثناءات الملفية السبعة
 * موثقة بأسبابها وشروط إزالتها في eslint.config.js. */
describe("layer boundary fixtures — application Math rounding boundary (Group 8, STR-038)", () => {
  it("blocks Math.round and Math.floor in application files while Math.ceil stays allowed", async () => {
    const roundHit = await ruleIdsFor(APPLICATION, "export const r = Math.round(1.5);\n");
    expect(roundHit).toContain("no-restricted-syntax");
    const floorHit = await ruleIdsFor(APPLICATION, "export const f = Math.floor(2.5);\n");
    expect(floorHit).toContain("no-restricted-syntax");
    const ceilOk = await ruleIdsFor(APPLICATION, "export const c = Math.ceil(0.2);\n");
    expect(ceilOk).toEqual([]);
  });

  it("proves the documented file-level exceptions pass on their real sources (no calculation changed)", async () => {
    const readReal = async relative =>
      (await import("node:fs")).readFileSync(path.join(ROOT, relative), "utf8");
    /* المجموعة ٩ (STR-006): الاستثناءان الماليان المؤقتان السابقان
     * (deliveryReviewService وg5Service) أُزيل فعليًا — توحيد الكمية ألغى
     * حاجتهما، فالقاعدة العامة تحرسهما الآن مثل بقية ملفات التطبيق. */
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): homeControlCenterService
     * حُذف مع بيت الرئيسية القديم — أُزيل من القائمة بجرد موثق. */
    for (const relative of [
      "apps/prototype-web/client/src/application/diagnostics/localDiagnosticsService.ts",
      "apps/prototype-web/client/src/application/input/englishNumeric.ts",
    ]) {
      const [result] = await eslint.lintText(await readReal(relative), {
        filePath: path.join(ROOT, relative),
      });
      expect(
        (result?.messages ?? []).filter(m => m.ruleId === "no-restricted-syntax"),
        relative,
      ).toEqual([]);
    }
    /* المجموعة ١١ (11-0): استثناءا Math الماليان السابقان أُزيل فعليًا —
     * materialSuggestions (اشتقاق roundHalfUp الكنسي) وintegrityCheckService
     * (formatMoneyWithUnit الكنسي) صارا تحت الحظر العام ويظلان نظيفين،
     * فالحد المعلن بصدق: انزلاق Math جديد في أي ملف تطبيق يكشفه الحارس. */
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): ملفا الاستثناءين الرياضيّين
     * السابقين (materialSuggestions وintegrityCheckService) حُذفا مع عائلتيهما
     * — استُبدلا بمكافئين حيّين تحت الحظر العام نفسه (خدمة التقديرات
     * ومدققة أُسر النقل: صفر Math وصفر قواعد محظورة). */
    for (const relative of [
      "apps/prototype-web/client/src/application/estimates/costEstimateService.ts",
      "apps/prototype-web/client/src/application/transfers/transferFamilyValidators.ts",
      /* S02-B (SH-04 — UNIT-042، 2026-10-27): ملف localLockService حُذف مع
       * تقاعد القفل بقرار المالك — استُبدل بمكافئه الحي: وحدة تقاعد السجل
       * (نفس البيت الأمني، نفس الفحص: صفر Math وصفر قواعد محظورة). */
      "apps/prototype-web/client/src/application/security/retireLocalLockRecord.ts",
    ]) {
      const [result] = await eslint.lintText(await readReal(relative), {
        filePath: path.join(ROOT, relative),
      });
      expect((result?.messages ?? []).filter(m => m.severity === 2)).toEqual([]);
      expect(
        (result?.messages ?? []).filter(m => m.ruleId === "no-restricted-syntax"),
        relative,
      ).toEqual([]);
    }
  });
});

describe("layer boundary fixtures — Business Time purity (Group 9, STR-031)", () => {
  it("keeps the canonical Business Time module dependent on nothing but domain-relative code", async () => {
    /* العينة الموجبة: وحدة وقت الأعمال الحقيقية نظيفة تحت قاعدة نقاء المجال —
     * لا React ولا مكونات ولا صفحات ولا استيراد عرض إطلاقًا. */
    const real = (await import("node:fs")).readFileSync(
      path.join(ROOT, "src/domain/shared/businessTime.ts"),
      "utf8",
    );
    const [result] = await eslint.lintText(real, {
      filePath: path.join(ROOT, "src/domain/shared/businessTime.ts"),
    });
    expect((result?.messages ?? []).filter(m => m.severity === 2)).toEqual([]);

    const clean = await ruleIdsFor(
      "src/domain/shared/businessTime.fixture.ts",
      'import { addSafe } from "./numeric.js";\nexport const x = addSafe(1, 1);\n',
    );
    expect(clean).toEqual([]);
  });

  it("rejects Business Time importing React, presentation formatting, or UI modules", async () => {
    const react = await ruleIdsFor(
      "src/domain/shared/businessTime.fixture.ts",
      'import { useMemo } from "react";\nexport const x = useMemo;\n',
    );
    expect(react).toContain("no-restricted-syntax");
    const presentation = await ruleIdsFor(
      "src/domain/shared/businessTime.fixture.ts",
      'import { localDateInAmman } from "@/presentation/formatters";\nexport const d = localDateInAmman;\n',
    );
    expect(presentation).toContain("no-restricted-syntax");
    const component = await ruleIdsFor(
      "src/domain/shared/businessTime.fixture.ts",
      'import { MaterialSheet } from "@/components/cost/MaterialSheet";\nexport const s = MaterialSheet;\n',
    );
    expect(component).toContain("no-restricted-syntax");
    const page = await ruleIdsFor(
      "src/domain/shared/businessTime.fixture.ts",
      'import OrderDetail from "@/pages/OrderDetail";\nexport const p = OrderDetail;\n',
    );
    expect(page).toContain("no-restricted-syntax");
  });

  it("permits legitimate consumers: presentation re-export and application import of the canonical module", async () => {
    const reexport = await ruleIdsFor(
      "apps/prototype-web/client/src/presentation/formatters.fixture.ts",
      'export { localDateInAmman } from "@micro-domain/shared/index.js";\n',
    );
    expect(reexport).toEqual([]);
    const serviceUse = await ruleIdsFor(
      APPLICATION,
      'import { localDateInAmman } from "@micro-domain/shared/index.js";\nexport const today = () => localDateInAmman();\n',
    );
    expect(serviceUse).toEqual([]);
  });
});

describe("root client test files are inside the lint engine (F-044/W4-D)", () => {
  const ROOT_CLIENT_TEST = "apps/prototype-web/client/src/fixture.docs.test.ts";

  it("parses a root-level client test file and applies no-explicit-any to it", async () => {
    /* قبل W4-D: هذه المسارات كانت تُتجاهل بالكامل («File ignored because no
     * matching configuration was supplied») — 94+ ملف اختبار جذر بلا أي قاعدة.
     * الإثبات: كود نظيف يمّر صفرًا، وany صريح يقع عليه الحكم. */
    const clean = await ruleIdsFor(
      ROOT_CLIENT_TEST,
      'import { describe, expect, it } from "vitest";\n\ndescribe("fixture", () => {\n  it("passes", () => {\n    expect(1).toBe(1);\n  });\n});\n',
    );
    expect(clean).toEqual([]);
    const anyHit = await ruleIdsFor(ROOT_CLIENT_TEST, "export const v: any = 1;\n");
    expect(anyHit).toContain("@typescript-eslint/no-explicit-any");
  });

  it("does not weaken the existing baseline: the glob lints clean end-to-end", async () => {
    const results = await eslint.lintFiles(["apps/prototype-web/client/src/*.test.{ts,tsx}"]);
    const errors = results.flatMap(r => r.messages.filter(m => m.severity === 2));
    expect(errors).toEqual([]);
  });
});
