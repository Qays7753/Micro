/**
 * R8 (R8-F-005/R8-F-006، 2026-10-10): اختبارات راتشة الحجم داخل الشريط v2 —
 * حتمية بلا شبكة ولا نوم. العينات تُبنى في مجلدات مؤقتة (شجرة git مصغرة
 * بملف أساس مصطنع) وتُمسح بعدها؛ والفحص الدخاني على المستودع الحي عبر CLI.
 *
 * تغطي: عتبات الأشرطة، ثبات القيمة داخل الشريط، الانكماش، رفض النمو
 * داخل-الشريط والعبور بقيم قديمة/جديدة، الملف الجديد (NORMAL يجوز وWATCH+
 * يرفض)، حذف الملف، الفئات المستثناة، فشل المخطط التالف والمسار المكرر
 * والشريط/القياس غير المتسقين، منع إخفاء النمو بتعديل الأساس نفس-الـPR
 * (تدقيق الانجراف ضد قاعدة الدمج)، تمييز الإرساء الموثق من التحديث الصامت،
 * هجرة v1→v2 (بذرة == قياس حي)، والأساس الحي المُلتزم.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  BASELINE_SCHEMA,
  BAND_RANK,
  REANCHOR_LEDGER_PATH,
  REANCHOR_SCHEMA_V2,
  auditBaselineDrift,
  bandOf,
  category,
  checkFileSizeRatchet,
  loadReanchorLedger,
  nonBlankLines,
  resolveOcRef,
  validateBaseline,
} from "./check-file-size-ratchet.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url).replace(
  /check-file-size-ratchet\.test\.mjs$/,
  "check-file-size-ratchet.mjs",
);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "micro-ratchet-"));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** محاكاة ملف tracked داخل شجرة مؤقتة (init git خفيف) مع فرع main قابل للحل. */
function initRepo() {
  const root = makeTempDir();
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), "{}\n", "utf8");
  const git = args => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.email", "t@t"]);
  git(["config", "user.name", "t"]);
  const commit = message => {
    git(["add", "-A"]);
    git(["commit", "-qm", message]);
  };
  return { root, git, commit };
}

const filler = lines => Array.from({ length: lines }, (_, i) => `export const x${i} = ${i};`).join("\n");

/** أساس v2 مصطنع من خريطة { path: nbLoc }. */
function baselineV2(map) {
  return {
    version: 2,
    schema: BASELINE_SCHEMA,
    measurements: Object.fromEntries(
      Object.entries(map).map(([rel, nbLoc]) => [rel, { nbLoc, band: bandOf(nbLoc) }]),
    ),
  };
}
function ledgerWith(entries) {
  return { entries };
}

/* F-028 (R10-B5): مدخل إرساء اصطناعي كامل البنية — الترخيص v2 يتطلب ocRef
 * بنيويًا في ledgerCovers (الحل الكامل ضد شجرة OC يتم في loadReanchorLedger). */
function reanchorEntry(overrides = {}) {
  return {
    id: "T-1",
    date: "2026-10-13",
    path: "src/service.ts",
    from: { nbLoc: 300, band: "NORMAL" },
    to: { nbLoc: 360, band: "NORMAL" },
    reason: "documented test re-anchor",
    authorization: { ownerReview: "PR #999", ocRef: "ARCH-007" },
    ...overrides,
  };
}

/* F-028: شجرة OC مصغرة داخل مستودع اصطناعي — لاختبار حلّ ocRef الكامل. */
function seedOcTree(root, records = [{ id: "ARCH-007", status: "IN_PROGRESS" }]) {
  const itemsDir = path.join(root, "docs", "operations", "control", "items");
  fs.mkdirSync(itemsDir, { recursive: true });
  for (const record of records)
    fs.writeFileSync(path.join(itemsDir, `${record.id}.json`), JSON.stringify(record, null, 2));
  return path.join(root, "docs", "operations", "control");
}

describe("band thresholds (registry methodology, literal)", () => {
  it("399/400/799/800/1199/1200 map to the four bands", () => {
    expect(bandOf(0)).toBe("NORMAL");
    expect(bandOf(399)).toBe("NORMAL");
    expect(bandOf(400)).toBe("WATCH");
    expect(bandOf(799)).toBe("WATCH");
    expect(bandOf(800)).toBe("SPLIT_CANDIDATE");
    expect(bandOf(1199)).toBe("SPLIT_CANDIDATE");
    expect(bandOf(1200)).toBe("SPLIT_NOW");
  });

  it("nonBlankLines counts only non-blank lines", () => {
    expect(nonBlankLines("a\n\n  \nb\n")).toBe(2);
    expect(nonBlankLines("")).toBe(0);
  });

  it("BAND_RANK is total and ascending", () => {
    expect(BAND_RANK.NORMAL).toBeLessThan(BAND_RANK.WATCH);
    expect(BAND_RANK.WATCH).toBeLessThan(BAND_RANK.SPLIT_CANDIDATE);
    expect(BAND_RANK.SPLIT_CANDIDATE).toBeLessThan(BAND_RANK.SPLIT_NOW);
  });
});

describe("category scope (register categories, literal)", () => {
  it("production and script are in scope; tests/fixtures/generated/config are not", () => {
    expect(category("src/domain/asset/policies.ts")).toBe("production");
    expect(category("apps/prototype-web/client/src/pages/P.tsx")).toBe("production");
    expect(category("apps/prototype-web/client/src/index.css")).toBe("production");
    expect(category("scripts/check-secrets.mjs")).toBe("script");
    expect(category("scripts/text-density-count.py")).toBe("script");
    expect(category("scripts/check-secrets.test.mjs")).toBe("test");
    expect(category("apps/prototype-web/client/src/pages/P.dom.test.tsx")).toBe("test");
    /* M6.4 (المرحلة ٦): ذهبيات المظروف القديم وإدخال g82 حُذفا مع مولّديهما
     * (exportGoldens وguidedOpeningImport) — مثال صنف Fixture صار ذهبية كثافة النص. */
    expect(category("docs/fixtures/text-density/w3-characterization.golden.txt")).toBe("fixture");
    expect(category("docs/operations/control/generated/ACTIVE-WORK.md")).toBe("generated");
    expect(category("package.json")).toBe("config");
    expect(category("README.md")).toBe("doc");
  });

  it("the guard's own data files are excluded from measurement by census, not category", () => {
    /* الفئات تبقى كما هي؛ الاستثناء في قياس الشجرة فقط (بيانات حرس لا كود). */
    expect(category("scripts/file-size-ratchet-baseline.json")).toBe("script");
    expect(category("scripts/file-size-ratchet-reanchors.json")).toBe("script");
  });
});

describe("within-band ratchet rules on synthetic trees (each rule can fail)", () => {
  it("an unchanged value within the band passes; shrinkage passes and is counted", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    commit("seed");
    const baseline = baselineV2({ "src/service.ts": 300 });
    expect(checkFileSizeRatchet(root, baseline).ok).toBe(true);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(150), "utf8");
    const result = checkFileSizeRatchet(root, baseline);
    expect(result.ok).toBe(true);
    expect(result.stats.shrunk).toBe(1);
  });

  it("within-band growth fails with old/new values; band crossing fails with its own rule", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    commit("seed");
    const baseline = baselineV2({ "src/service.ts": 300 });
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(320), "utf8");
    let result = checkFileSizeRatchet(root, baseline);
    expect(result.ok).toBe(false);
    expect(result.violations[0]?.rule).toBe("within-band-growth");
    expect(result.violations[0]?.key).toContain("300 -> 320 nbLOC (NORMAL -> NORMAL)");
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(420), "utf8");
    result = checkFileSizeRatchet(root, baseline);
    expect(result.violations[0]?.rule).toBe("band-escalation");
    expect(result.violations[0]?.key).toContain("NORMAL -> WATCH");
  });

  it("a NEW file entering WATCH+ directly is caught; a new NORMAL file passes", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "seed.ts"), filler(10), "utf8");
    commit("seed");
    const baseline = baselineV2({ "src/seed.ts": 10 });
    fs.writeFileSync(path.join(root, "src", "small.ts"), filler(100), "utf8");
    git(["add", "-A"]);
    expect(checkFileSizeRatchet(root, baseline).ok).toBe(true);
    fs.writeFileSync(path.join(root, "src", "big.ts"), filler(900), "utf8");
    git(["add", "-A"]);
    const result = checkFileSizeRatchet(root, baseline);
    expect(result.ok).toBe(false);
    expect(result.violations[0]?.rule).toBe("new-file-enters-band");
    expect(result.violations[0]?.key).toContain("SPLIT_CANDIDATE");
  });

  it("a deleted file stays in the baseline without effect (explicit removed stat)", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "gone.ts"), filler(10), "utf8");
    commit("seed");
    const baseline = baselineV2({ "src/gone.ts": 10 });
    fs.rmSync(path.join(root, "src", "gone.ts"));
    const result = checkFileSizeRatchet(root, baseline);
    expect(result.ok).toBe(true);
    expect(result.stats.removed).toBe(1);
  });

  it("a documented ledger re-anchor authorizes growth, is reported, and never silently passes", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    commit("seed");
    const baseline = baselineV2({ "src/service.ts": 300 });
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(320), "utf8");
    const ledger = ledgerWith([
      {
        path: "src/service.ts",
        from: { nbLoc: 300, band: "NORMAL" },
        to: { nbLoc: 320, band: "NORMAL" },
        authorization: { ownerReview: "PR #999 review", ocRef: "ARCH-007" },
      },
    ]);
    const result = checkFileSizeRatchet(root, baseline, undefined, ledger);
    expect(result.ok).toBe(true);
    expect(result.reanchored).toHaveLength(1);
    expect(result.reanchored[0]).toContain("src/service.ts: 300 -> 320");
    /* سلسلة خاطئة (from لا يطابق) = لا تغطية. */
    const badChain = ledgerWith([
      {
        path: "src/service.ts",
        from: { nbLoc: 299, band: "NORMAL" },
        to: { nbLoc: 320, band: "NORMAL" },
        authorization: { ownerReview: "x", ocRef: "ARCH-007" },
      },
    ]);
    expect(checkFileSizeRatchet(root, baseline, undefined, badChain).ok).toBe(false);
    /* بلا مرجع مراجعة مالك = لا تغطية (لا ثقة المؤلف المجردة). */
    const noAuth = ledgerWith([
      {
        path: "src/service.ts",
        from: { nbLoc: 300, band: "NORMAL" },
        to: { nbLoc: 320, band: "NORMAL" },
        authorization: {},
      },
    ]);
    expect(checkFileSizeRatchet(root, baseline, undefined, noAuth).ok).toBe(false);
    /* F-028: نثر بلا ocRef = لا تغطية (الترخيص قابل للتحقق آليًا). */
    const proseOnly = ledgerWith([
      {
        path: "src/service.ts",
        from: { nbLoc: 300, band: "NORMAL" },
        to: { nbLoc: 320, band: "NORMAL" },
        authorization: { ownerReview: "prose only" },
      },
    ]);
    expect(checkFileSizeRatchet(root, baseline, undefined, proseOnly).ok).toBe(false);
  });

  it("test files and other excluded categories remain outside the ratchet even when huge", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "huge.test.ts"), filler(2000), "utf8");
    fs.writeFileSync(path.join(root, "README.md"), filler(2000), "utf8");
    commit("seed");
    const result = checkFileSizeRatchet(root, baselineV2({}));
    expect(result.ok).toBe(true);
    expect(result.stats.measured).toBe(0);
  });
});

describe("baseline schema v2 (fail-closed)", () => {
  it("accepts a valid baseline and rejects malformed variants", () => {
    expect(validateBaseline(baselineV2({ "src/a.ts": 10 }))).toBeNull();
    expect(validateBaseline({ version: 1, measurements: {} })).toContain("version");
    expect(validateBaseline({ version: 2, schema: "other", measurements: {} })).toContain("schema");
    expect(validateBaseline({ version: 2, schema: BASELINE_SCHEMA, measurements: [] })).toContain(
      "measurements",
    );
    const badBand = baselineV2({ "src/a.ts": 10 });
    badBand.measurements["src/a.ts"].band = "WATCH";
    expect(validateBaseline(badBand)).toContain("band inconsistent with nbLoc 10");
    const badMetric = baselineV2({ "src/a.ts": 10 });
    badMetric.measurements["src/a.ts"].nbLoc = -1;
    expect(validateBaseline(badMetric)).toContain("nbLoc invalid");
    const unknownBand = baselineV2({ "src/a.ts": 10 });
    unknownBand.measurements["src/a.ts"].band = "LATER";
    expect(validateBaseline(unknownBand)).toContain("band invalid");
    expect(validateBaseline(null)).toContain("not an object");
  });

  it("duplicate paths fail closed (raw-text key scan)", () => {
    /* نص خام مكتوب يدويًا بمفتاح مكرر (JSON.stringify لا يمكنه إنتاج تكرار). */
    const raw = [
      "{",
      '  "version": 2,',
      `  "schema": ${JSON.stringify(BASELINE_SCHEMA)},`,
      '  "measurements": {',
      '    "src/a.ts": { "nbLoc": 10, "band": "NORMAL" },',
      '    "src/a.ts": { "nbLoc": 400, "band": "WATCH" }',
      "  }",
      "}",
    ].join("\n");
    /* JSON.parse يأخذ الأخير صامتًا — الكشف النصي يمنع ذلك. */
    const parsed = JSON.parse(raw);
    expect(validateBaseline(parsed, raw)).toContain('duplicate path "src/a.ts"');
    const clean = JSON.stringify(baselineV2({ "src/a.ts": 10 }), null, 2);
    expect(validateBaseline(JSON.parse(clean), clean)).toBeNull();
  });

  it("the committed live baseline is a valid v2 census of the live tree", () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, "scripts", "file-size-ratchet-baseline.json"), "utf8");
    const baseline = JSON.parse(raw);
    expect(validateBaseline(baseline, raw)).toBeNull();
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): كان الحد 450 فوق شجرة ما قبل
     * الحذف — حُذفت 318 صفًا لملفات غادرت الشجرة في موجة حذف الإدارة القديمة
     * (تنظيف عمدي موثق بقاعدة ٣ نفس-الـPR) فصار الأساس 205 صفًا؛ الحد
     * الجديد 150 يحرس بقاء التعداد جادًا فوق الشجرة الحية المتبقية. */
    expect(Object.keys(baseline.measurements).length).toBeGreaterThan(150);
    expect(baseline.provenance?.historical_growth_evidence ?? "").toContain("R6-SCAN-F-005");
  });
});

describe("same-PR concealment prevention (drift audit against the merge base)", () => {
  function seedMainWithBaseline(root, git, commit, nbLoc) {
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(nbLoc), "utf8");
    const baseline = baselineV2({ "src/service.ts": nbLoc });
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(baseline, null, 2),
    );
    commit("baseline on main");
  }

  it("a baseline edit alone cannot make same-PR growth pass (no ledger -> drift violation)", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    git(["checkout", "-qb", "feature"]);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    const bumped = baselineV2({ "src/service.ts": 360 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(bumped, null, 2),
    );
    commit("grow + bump baseline silently");
    /* فحص الشجرة وحده يمر (الأساس المرفوع يطابق الحي) — التدقيق يكشف الإخفاء. */
    expect(checkFileSizeRatchet(root, bumped).ok).toBe(true);
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("drift");
    expect(audit.violations[0]?.rule).toBe("drift-unauthorized");
    expect(audit.violations[0]?.key).toContain("300 -> 360");
  });

  it("a documented ledger entry authorizes the drift and is reported as authorized", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    git(["checkout", "-qb", "feature"]);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    const bumped = baselineV2({ "src/service.ts": 360 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(bumped, null, 2),
    );
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-reanchors.json"),
      JSON.stringify(ledgerWith([reanchorEntry()]), null, 2),
    );
    commit("grow + documented re-anchor");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("clean");
    expect(audit.reanchored).toEqual(["src/service.ts: 300 -> 360"]);
  });

  it("F-028: a ledger entry without ocRef no longer covers growth (v2 structural requirement)", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    git(["checkout", "-qb", "feature"]);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    const bumped = baselineV2({ "src/service.ts": 360 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(bumped, null, 2),
    );
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-reanchors.json"),
      JSON.stringify(
        ledgerWith([
          reanchorEntry({
            authorization: { ownerReview: "prose-only authorization is no longer enough (F-028)" },
          }),
        ]),
        null,
        2,
      ),
    );
    commit("grow + prose-only re-anchor");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("drift");
    expect(audit.violations[0]?.rule).toBe("drift-unauthorized");
  });

  it("removing a live file's baseline entry in the same PR is rejected", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    git(["checkout", "-qb", "feature"]);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(baselineV2({}), null, 2),
    );
    commit("drop the entry");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.violations[0]?.rule).toBe("drift-entry-removed");
    expect(audit.violations[0]?.key).toBe("src/service.ts");
  });

  it("a v1 baseline at the merge base triggers migration verification (seed must equal live)", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify({ version: 1, bands: { "src/service.ts": "NORMAL" } }),
    );
    commit("v1 on main");
    git(["checkout", "-qb", "feature"]);
    const v2 = baselineV2({ "src/service.ts": 300 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(v2, null, 2),
    );
    commit("v2 seed matches live");
    expect(auditBaselineDrift(root, { inCi: true }).status).toBe("migration-verified");
    const v2bad = baselineV2({ "src/service.ts": 250 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(v2bad, null, 2),
    );
    commit("v2 seed drifts from live");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("migration-mismatch");
    expect(audit.violations[0]?.rule).toBe("seed-mismatch");
  });

  it("an unresolvable merge base fails in CI and warns locally", () => {
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    commit("no baseline branch");
    const ci = auditBaselineDrift(root, { inCi: true, mergeBase: null });
    expect(ci.status).toBe("unavailable-in-ci");
    expect(ci.violations[0]?.rule).toBe("drift-audit-unavailable");
    const local = auditBaselineDrift(root, { inCi: false, mergeBase: null });
    expect(local.status).toBe("unavailable");
    expect(local.violations).toHaveLength(0);
  });

  it("F-028/NF-021: CI='1' is CI by the unified vocabulary (env-driven, not options-driven)", () => {
    /* كان هذا هو الانفصال: CI='1' يجعل حارس الراتشة «محليًا» (تحذير فقط)
     * بينما حارس الأسطح يرفض — المعجم الموحد يوحّد الحكم. */
    const { root, git, commit } = initRepo();
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(300), "utf8");
    commit("no baseline branch");
    const previousCi = process.env.CI;
    process.env.CI = "1";
    try {
      const audit = auditBaselineDrift(root, { mergeBase: null });
      expect(audit.status).toBe("unavailable-in-ci");
      expect(audit.violations[0]?.rule).toBe("drift-audit-unavailable");
    } finally {
      if (previousCi === undefined) delete process.env.CI;
      else process.env.CI = previousCi;
    }
  });

  it("F-028: a direct-to-main baseline bump no longer passes vacuously (parent HEAD~1 audit)", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    /* دفع مباشر على main نفسه — قاعدة الدمج == HEAD فكان التدقيق فارغًا. */
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    const bumped = baselineV2({ "src/service.ts": 360 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(bumped, null, 2),
    );
    commit("direct push: grow + bump baseline silently");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("drift");
    expect(audit.violations[0]?.rule).toBe("drift-unauthorized");
    expect(audit.violations[0]?.key).toContain("300 -> 360");
    expect(audit.notes.some(note => note.includes("HEAD~1"))).toBe(true);
  });

  it("F-028: a direct-to-main authorized reanchor passes the parent audit and is reported", () => {
    const { root, git, commit } = initRepo();
    seedOcTree(root);
    seedMainWithBaseline(root, git, commit, 300);
    fs.writeFileSync(path.join(root, "src", "service.ts"), filler(360), "utf8");
    const bumped = baselineV2({ "src/service.ts": 360 });
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-baseline.json"),
      JSON.stringify(bumped, null, 2),
    );
    fs.writeFileSync(
      path.join(root, "scripts", "file-size-ratchet-reanchors.json"),
      JSON.stringify({ schema: "micro-file-size-ratchet-reanchors/2", entries: [reanchorEntry()] }, null, 2),
    );
    commit("direct push: grow + documented re-anchor");
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("clean");
    expect(audit.reanchored).toEqual(["src/service.ts: 300 -> 360"]);
    expect(audit.ledgerSchema).toBe(REANCHOR_SCHEMA_V2);
    expect(audit.ledgerOcRefs).toBe(1);
  });

  it("F-028: a single-commit main repo is an explicit root-commit establishment, not a silent clean", () => {
    const { root, git, commit } = initRepo();
    seedMainWithBaseline(root, git, commit, 300);
    const audit = auditBaselineDrift(root, { inCi: true });
    expect(audit.status).toBe("root-commit-establishment");
    expect(audit.violations).toHaveLength(0);
  });
});

describe("reanchor ledger v2 — machine-verifiable authorization (F-028)", () => {
  let ledgerFileCounter = 0;
  function v2LedgerFile(root, entries) {
    ledgerFileCounter += 1;
    const file = path.join(root, "scripts", `file-size-ratchet-reanchors-${ledgerFileCounter}.json`);
    fs.writeFileSync(file, JSON.stringify({ schema: REANCHOR_SCHEMA_V2, entries }, null, 2));
    return file;
  }

  it("resolves ocRef against the OC tree (items before workstreams) and accepts a live item", () => {
    const { root } = initRepo();
    const ocRoot = seedOcTree(root, [
      { id: "ARCH-007", status: "IN_PROGRESS" },
      { id: "WS-999", status: "IN_PROGRESS" },
    ]);
    expect(resolveOcRef(ocRoot, "ARCH-007")).toEqual({ ok: true, kind: "items" });
    const wsRoot = path.join(root, "docs", "operations", "control");
    fs.mkdirSync(path.join(wsRoot, "workstreams"), { recursive: true });
    expect(resolveOcRef(wsRoot, "NOPE-404")).toEqual({ ok: false, reason: "not-found" });
    expect(resolveOcRef(wsRoot, "bad ref")).toEqual({ ok: false, reason: "malformed-ref" });
    expect(resolveOcRef(wsRoot, 42)).toEqual({ ok: false, reason: "malformed-ref" });
  });

  it("rejects a SUPERSEDED record and an id that does not match its file", () => {
    const { root } = initRepo();
    const ocRoot = seedOcTree(root, [
      { id: "ARCH-007", status: "SUPERSEDED" },
      { id: "OTHER-ID", status: "IN_PROGRESS" },
    ]);
    expect(resolveOcRef(ocRoot, "ARCH-007")).toEqual({ ok: false, reason: "superseded" });
    /* الملف باسم ARCH-007 لكن معرّفه الداخلي OTHER-ID — مرجع مضلل يُرفض. */
    const mismatchDir = path.join(root, "docs", "operations", "control", "items");
    fs.writeFileSync(
      path.join(mismatchDir, "WS-100.json"),
      JSON.stringify({ id: "WRONG", status: "IN_PROGRESS" }),
    );
    expect(resolveOcRef(ocRoot, "WS-100")).toEqual({ ok: false, reason: "id-mismatch:items" });
  });

  it("loadReanchorLedger v2 fails closed on a bogus, missing, or unparseable ocRef", () => {
    const { root } = initRepo();
    seedOcTree(root);
    const good = v2LedgerFile(root, [reanchorEntry()]);
    expect(() => loadReanchorLedger(good)).not.toThrow();
    const bogus = v2LedgerFile(root, [
      reanchorEntry({ authorization: { ownerReview: "x", ocRef: "ARCH-404" } }),
    ]);
    expect(() => loadReanchorLedger(bogus)).toThrow(/does not resolve \(not-found\)/);
    const noRef = v2LedgerFile(root, [reanchorEntry({ authorization: { ownerReview: "x" } })]);
    expect(() => loadReanchorLedger(noRef)).toThrow(/does not resolve \(malformed-ref\)/);
    fs.writeFileSync(
      path.join(root, "docs", "operations", "control", "items", "ARCH-007.json"),
      "{ not json",
    );
    expect(() => loadReanchorLedger(good)).toThrow(/does not resolve \(unparseable:items\)/);
  });

  it("v1 ledgers (no schema field) still load for frozen history; unknown schemas fail", () => {
    const { root } = initRepo();
    const v1Path = path.join(root, "scripts", "file-size-ratchet-reanchors.json");
    fs.writeFileSync(
      v1Path,
      JSON.stringify(ledgerWith([reanchorEntry({ authorization: { ownerReview: "PR #1" } })])),
    );
    const loaded = loadReanchorLedger(v1Path);
    expect(loaded.entries).toHaveLength(1);
    const unknownPath = path.join(root, "scripts", "file-size-ratchet-reanchors2.json");
    fs.writeFileSync(
      unknownPath,
      JSON.stringify({ schema: "micro-file-size-ratchet-reanchors/9", entries: [] }),
    );
    expect(() => loadReanchorLedger(unknownPath)).toThrow(/unknown schema/);
  });

  it("the committed live ledger is a valid v2 census with every ocRef resolving against the live OC tree", () => {
    const loaded = loadReanchorLedger(REANCHOR_LEDGER_PATH);
    expect(loaded.schema).toBe(REANCHOR_SCHEMA_V2);
    expect(loaded.entries.length).toBeGreaterThan(60);
    for (const entry of loaded.entries) expect(typeof entry.authorization?.ocRef).toBe("string");
  });
});

describe("CLI on the live repo (smoke)", () => {
  it("exits 0 with a summary line and the migration/drift note on the live tree", () => {
    const run = spawnSync(process.execPath, [SCRIPT_PATH, REPO_ROOT], { encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("file-size-ratchet: PASS");
    expect(run.stdout).toContain("R8-2/R8-F-005+F-006");
  });
});
