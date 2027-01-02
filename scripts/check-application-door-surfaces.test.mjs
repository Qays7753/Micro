/**
 * R5/S2: اختبارات حارس أسطح أبواب التطبيق — حتمية بلا شبكة ولا نوم؛
 * العينات تُبنى في مجلدات مؤقتة وتُمسح بعدها (نمط اختبارات حارس الحدود).
 *
 * تغطي: الأساس الحي يمر (دخاني)، وكل قاعدة رفض على حدة (توسيع قيمة/نوع،
 * انكماش، باب متداخل جديد غير مسجل، برميل جذر، ملف جذر جديد، `export *`،
 * `export * as ns`، صف أساس متقادم، غياب الأساس = إغلاق فاشل)، وسلوك CLI
 * على المستودع الحي.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { checkApplicationDoorSurfaces } from "./check-application-door-surfaces.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url).replace(
  /check-application-door-surfaces\.test\.mjs$/,
  "check-application-door-surfaces.mjs",
);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "micro-door-surfaces-"));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function app(rel) {
  return path.join("apps", "prototype-web", "client", "src", "application", rel);
}

const DOOR_OK = 'export { a } from "./a.js";\nexport type { T } from "./a.js";\n';
const DOOR_A = "export const a = 1;\nexport type T = { x: number };\n";

function baselineWith(doors, rootFiles = []) {
  return JSON.stringify({ version: 1, doors, rootFiles }, null, 1);
}

function fixtureRoot(doorContent = DOOR_OK) {
  const root = makeTempDir();
  write(root, app("house/a.ts"), DOOR_A);
  write(root, app("house/index.ts"), doorContent);
  write(root, app("resultCodes.ts"), "export const X = 1;\n");
  write(
    root,
    "scripts/application-door-surfaces-baseline.json",
    baselineWith({ house: { value: ["a"], type: ["T"] } }, ["resultCodes.ts"]),
  );
  return root;
}

describe("application door surfaces (R5/S2 — PC-3 exact value+type pin)", () => {
  it("live repo: all 26 doors + the root file match the registered baseline", () => {
    /* S10 (UNIT-030 — أمر b56967d8/DOC-019، نفس-الـPR): بيت أدوات التخطيط
     * النقي بابه المسجل planning/index.ts (29 ← 30)؛ الأسطح (قيمًا وأنواعًا)
     * مثبتة بالأساس المحدث نفسه-الـPR.
     * S15 (DOC-024 / UNIT-040 — تنفيذ S15 بالأمر الموحد، نفس-الـPR): باب
     * المشاركة share/index.ts تقاعد مع عائلته (إلغاء 040 بلا بديل) —
     * 30 ← 29؛ الأسطح أُعيد إرساؤها في نفس الشريحة.
     * الاستكمال المستمر (DOC-041/WS-251 — أمر المالك 7593b9c4 §4 G02،
     * نفس-الـPR 2026-11-22): باب لوحة المشرف الجديد application/admin/index.ts
     * سُجل بسطحه المثبت في الأساس عند الالتزام الأصلي لكن عدّ هذا الفحص لم
     * يُحدَّث معه — 32 ← 33 تصحيحًا لما فات (كشفته البوابة الختامية 44939731892
     * عند فحص الأبواب)؛ بلا أي تغيير في الحارس أو الأساس.
     * M1.9a (Wave C fix-up — §10/§11 + §14.2/D-7، نفس-الـPR 2026-11-26): باب
     * كتالوج نصوص مانج الجديد application/manage/strings/index.ts سُجل
     * بسطحه الحي (٣ قيم + نوع واحد) في الأساس — 34 ← 35 (تصحيح M1.9a
     * المعتمد من المالك)؛ بلا أي تغيير في الحارس نفسه.
     * M6.1 (المرحلة ٦ — جرد الحذف، 2026): أبواب مانج المالية القديمة
     * الـ٢١ حُذفت كلها مع مجالاتها (activity/agreements/assets/budgets/cash/
     * catalog/collections/cost/drafts/finance/financial-pulse/financial-records/
     * follow-up/fulfillment/home/inventory/loans/owner-money/parties/scheduling/
     * suppliers) وأسطح time/ask/transfers انكمشت مع ملفاتها المحذوفة —
     * 37 ← 16 إعادة إرساء موثقة في الأساس بنفس الالتزام.
     * ديليفري v2 — الجزء 2أ من خطة التسليم (نفس-الـPR 06/12/2026): باب
     * كتالوج نصوص ديليفري الجديد application/delivery/strings/index.ts
     * سُجل بسطحه الحي (٤ قيم + نوع واحد) في الأساس، وباب ديليفري نفسه
     * اتسع بأسطح v2 الخمسة أنواع وسبع قيم — 16 ← 17؛ بلا أي تغيير في
     * الحارس نفسه. */
    const result = checkApplicationDoorSurfaces(REPO_ROOT);
    expect(result.ok).toBe(true);
    /* الموجة 1 (سوق Micro — أمر docs/market/orders/wave-1.md الخطوة 2،
     * نفس-الـPR 14/12/2026): باب كتالوج نصوص السوق الجديد
     * application/market/strings/index.ts سُجل بسطحه الحي (سِت قيم ونوع
     * واحد) في الأساس، وباب السوق نفسه اتسع بخدمات التصفح v2 وعمليات
     * البحث الأخيرة — 17 ← 18؛ بلا أي تغيير في الحارس نفسه. */
    /* إصلاح ما قبل الإطلاق 4.6 (أمر المالك 23/12/2026 — إصلاح فشل CI على
     * ba8a2ded عند text-density): باب كتالوج نصوص ملف الحساب الجديد
     * application/profile/strings/index.ts سُجل بسطحه الحي (٣ قيم ونوع
     * واحد — بنمط بيوت الكتالوجات) في الأساس — 18 ← 19؛ بلا أي تغيير في
     * الحارس نفسه. */
    expect(result.stats.doors).toBe(
      26,
    ); /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): +1 — باب بيت مركز التحكم في العميل application/controlCenter/index.ts (قيمتا علامة إغلاق رسالة المستخدمين) سُجل بسطحه الحي في الأساس بنفس الـPR؛ وباب admin وُسّع بسجله المؤرخ. 25 ← 26. */ /* البند ف7 — أمر «اسأل مايكرو» الوكيل 2 (WS-275/DOC-077، نفس-الـPR 2027-01-01): +1 — باب بيت التسجيل من بطاقة «اسأل مايكرو» application/ask/recording/index.ts سُجل بسطحه الحي (٣ قيم + ٩ أنواع — تخطيط الكتابات وتنفيذها المتسلسل ونمط الجملة) في الأساس بنفس-الـPR؛ بلا أي تغيير في الحارس نفسه. 24 ← 25. */ /* أمر «تم الحفظ» مع «تراجع» (30/12/2026، DOC-068): +1 — باب بيت مانج في العميل application/manage/index.ts سُجل بسطحه الحي (٧ قيم + ٤ أنواع — مخزن رسالة الحفظ) في الأساس بنفس-الـPR، وباب manage/api اتسع بـundoSaleSave؛ بلا أي تغيير في الحارس نفسه. 23 ← 24. */ /* مق2 (أمر المالك 27/12/2026 — المرحلة 3 المالية، DOC-055): +1 — باب بيت «تعبئة حفظ البند النصي كمنتج» application/manage/productPrefill/index.ts سُجل بسطحه الحي (قيمتان) في الأساس بنفس-الـPR؛ بلا أي تغيير في الحارس نفسه. 22 ← 23. */ /* المرحلة 1 (خ2 — أمر المالك 25/12/2026، DOC-047): +1 — باب بيت الجلسة application/session/index.ts سُجل بسطحه في الأساس بنفس-الـPR، واتسع في خ3 (+2 قيمتين +نوعين — علامة آخر حساب داخل ومراقبة انتقال الحساب)؛ بلا أي تغيير في الحارس نفسه (بروتوكول PC-3).
     * المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051 — بند #31): +1 — باب
     * بيت «إجابات تدفق العودة» application/manage/returnFlow/index.ts سُجل
     * بسطحه الحي (٥ قيم) في الأساس بنفس-الـPR؛ وبعد التصنيف في فحوص ما
     * قبل الـPR أعيدت تسمية قيمته الكاتبة (saveReturnFlowAnswers) فتحدث
     * الأساس بملاحظة مؤرخة؛ بلا أي تغيير في الحارس نفسه. 21 ← 22. */
    /* أمر «البحث داخل الصفحات» (30/12/2026، DOC-071/WS-269): +1 — ملف جذر التطبيق المشترك searchText.ts (تعريف تطبيع النص العربي المنقول من market/marketText.ts وقاعدة المطابقة الواحدة) سُجل في الأساس بنفس-الـPR؛ بلا أي تغيير في الحارس نفسه. 1 ← 2. */
    expect(result.stats.rootFiles).toBe(2);
    expect(result.violations).toEqual([]);
  });

  it("a registered fixture tree passes", () => {
    expect(checkApplicationDoorSurfaces(fixtureRoot()).ok).toBe(true);
  });

  it("adding a value symbol is a widening failure", () => {
    const root = fixtureRoot('export { a, b } from "./a.js";\nexport type { T } from "./a.js";\n');
    write(root, app("house/a.ts"), DOOR_A + "export const b = 2;\n");
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "surface-widened", key: "house [value] +b" });
  });

  it("adding a type symbol is a widening failure", () => {
    const root = fixtureRoot('export { a } from "./a.js";\nexport type { T, U } from "./a.js";\n');
    write(root, app("house/a.ts"), DOOR_A + "export type U = { y: number };\n");
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "surface-widened", key: "house [type] +U" });
  });

  it("removing a symbol is a shrinkage failure (stale row)", () => {
    const root = fixtureRoot('export type { T } from "./a.js";\n');
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "surface-shrunk", key: "house [value] -a" });
  });

  it("a new nested barrel (any depth) is an unregistered door failure", () => {
    const root = fixtureRoot();
    write(root, app("house/helpers/index.ts"), 'export { a } from "../a.js";\n');
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "door-unregistered", key: "house/helpers" });
  });

  it("a root application barrel is an unregistered door failure", () => {
    const root = fixtureRoot();
    write(root, app("index.ts"), 'export { a } from "./house/a.js";\n');
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "door-unregistered", key: "" });
  });

  it("a new production root file is an unregistered failure (tests excluded)", () => {
    const root = fixtureRoot();
    write(root, app("quickAccess.ts"), "export const q = 1;\n");
    write(root, app("scratch.test.ts"), "export const t = 1;\n");
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([{ rule: "root-file-unregistered", key: "quickAccess.ts" }]);
  });

  it("a stale root-file row fails", () => {
    const root = fixtureRoot();
    fs.rmSync(path.join(root, app("resultCodes.ts")));
    const result = checkApplicationDoorSurfaces(root);
    expect(result.violations).toContainEqual({ rule: "root-file-stale", key: "resultCodes.ts" });
  });

  it("export * in a door is an invisible-widening failure", () => {
    const root = fixtureRoot('export * from "./a.js";\n');
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "wildcard-export-in-door", key: "house: export *" });
  });

  it("export * as ns in a door is an invisible-widening failure", () => {
    const root = fixtureRoot('export * as ns from "./a.js";\n');
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({
      rule: "wildcard-export-in-door",
      key: "house: export * as ns",
    });
  });

  it("a baseline row whose door left the tree fails (same-PR hygiene)", () => {
    const root = fixtureRoot();
    write(root, app("gone/index.ts"), 'export { a } from "../house/a.js";\n');
    write(
      root,
      "scripts/application-door-surfaces-baseline.json",
      baselineWith({ house: { value: ["a"], type: ["T"] }, gone: { value: ["a"], type: [] } }),
    );
    fs.rmSync(path.join(root, app("gone")), { recursive: true, force: true });
    const result = checkApplicationDoorSurfaces(root);
    expect(result.violations).toContainEqual({ rule: "door-stale", key: "gone" });
  });

  it("a missing baseline file fails closed (every live door unregistered)", () => {
    const root = makeTempDir();
    write(root, app("house/a.ts"), DOOR_A);
    write(root, app("house/index.ts"), DOOR_OK);
    const result = checkApplicationDoorSurfaces(root);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ rule: "door-unregistered", key: "house" });
  });

  it("CLI exits 0 on the live repo and 2 on a non-repo path", () => {
    const okRun = spawnSync("node", [SCRIPT_PATH, REPO_ROOT], { encoding: "utf8" });
    expect(okRun.status).toBe(0);
    expect(okRun.stdout).toContain("application-door-surfaces: PASS");
    const badRun = spawnSync("node", [SCRIPT_PATH, os.tmpdir()], { encoding: "utf8" });
    expect(badRun.status).toBe(2);
  });
});
