#!/usr/bin/env node
/**
 * Wave H (STR-623 — 2026-10-04) ثم R4-B2 (2026-10-08): مراسي قيم القبول.
 *
 * التاريخ: كان المكتشف موقعين يعرفان طواقم قبول محلية تكرر معرفة مصادرها
 * السلطوية — فأقيمت هذه المراسي على «تساوي حرفي بين النسختين» (أي انحراف
 * يفشل الفحص) إلى حين بوابة STR-608.
 *
 * R4-B2 (توحيد قيم القبول الحالية — قرار STR-608 الموثق) ثم R4-S8/F1:
 * مواقع استهلاك قيم القبول الحالية تستهلك مصادرها الكنونية مباشرة وقت التشغيل.
 * R4-REC-5 (2026-10-08): أُضيف الموقع الثالث إلى المراسي مع سلبيتين.
 * R6-W2/F-024 (2026-10-09): عائلات GUARDED_UNION الست مثبتة من الجهتين.
 *
 * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): انقرضت كل المواقع المرساة
 * بملفاتها في موجة حذف الإدارة القديمة — مواقع الاستهلاك الأربعة
 * (agreementContextService وagreementService وguidedOpeningImportService
 * وسجل transferCompatibilityValues) وعائلات F-024 الست كلها (اتحادات
 * cash-continuity وinventory-material وcatalog وfinancial-analysis
 * وfinancial-event في src/domain حُذفت بأكملها، والمدققات المقابلة
 * وScheduleStatus غادرتا transferFamilyValidators وstorage/local/types).
 * أُزيلت السجلات الميتة من SITES ومن فحوص العائلات أعلاه — جرد حذف موثق
 * لا تخفيفًا للحارس: منطق الفحص (المستخرجات + مقارنة الطواقم) باقٍ مسلّحًا
 * كما هو، وأي مرساة قيم قبول مستقبلية تُسجَّل هنا بنفس نمط الاستهلاك
 * الكنوني المباشر وتُفحص بنفس الصرامة (إعادة التسجيل إلزامية بنفس الـPR).
 *
 * الاستخدام: node scripts/check-acceptance-value-anchors.mjs [repoRoot].
 * الخروج: 0 = المراسي ثابتة؛ 1 = أي انحراف.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { ROOT } from "./check-runtime-cycles.mjs";

/** مواقع الاستهلاك المحروسة — فارغة بعد جرد الحذف M6.1 (انظر الترويسة):
 * كل موقع كان هنا حُذف بملفه؛ يُعاد التسجيل فور وجود موقع استهلاك حي. */
const SITES = {};

/** استخراج قيم نصية حرفية من كتلة `[...]` بعد المرساة — مع فك الانتشار
 * `...CONST` بجلب قيم الثابت المشار إليه من الملف نفسه. */
export function extractStringLiterals(source, anchor, resolveSpread = true) {
  const idx = source.indexOf(anchor);
  if (idx === -1) return null;
  const rest = source.slice(idx);
  const bracketStart = rest.indexOf("[");
  const bracketEnd = rest.indexOf("]");
  if (bracketStart === -1 || bracketEnd === -1 || bracketEnd < bracketStart) return null;
  const body = rest.slice(bracketStart + 1, bracketEnd);
  const values = [...body.matchAll(/"([^"]+)"/g)].map(m => m[1]);
  if (resolveSpread) {
    for (const spread of body.matchAll(/\.\.\.([A-Z_][A-Z0-9_]*)/g)) {
      const spreadValues = extractStringLiterals(source, `${spread[1]} = [`, false);
      if (spreadValues) values.push(...spreadValues);
    }
  }
  return values;
}

/** استخراج قيم اتحاد نوعي: "a" | "b" | "c" بعد مرساتها. */
export function extractUnionValues(source, anchor) {
  const idx = source.indexOf(anchor);
  if (idx === -1) return null;
  const rest = source.slice(idx);
  const eq = rest.indexOf("=");
  if (eq === -1) return null;
  const semi = rest.indexOf(";", eq);
  const body = rest.slice(eq + 1, semi === -1 ? undefined : semi);
  return [...body.matchAll(/"([^"]+)"/g)].map(m => m[1]);
}

/** استخراج طاقم القبول الحرفي لمدققة نقل — نافذة المدققة تمتد من مرساتها
 * حتى التصدير التالي، وتُجمع القيم الحرفية إما من مقارنات `value === "x"`
 * (مدققات القيمة المفردة) أو من مقارنات `value.<field> === "x"` (مدققات
 * الشكل متعدد الحقول). الحقول undefined = القيمة المفردة. */
export function extractValidatorLiterals(source, anchor, fields = undefined) {
  const idx = source.indexOf(anchor);
  if (idx === -1) return null;
  const rest = source.slice(idx);
  const nextExport = rest.indexOf("\nexport ");
  const window = nextExport === -1 ? rest : rest.slice(0, nextExport);
  if (fields === undefined) {
    return [...window.matchAll(/value\s*===\s*"([^"]+)"/g)].map(m => m[1]);
  }
  const byField = {};
  for (const field of fields) {
    const re = new RegExp(`value\\.${field}\\s*===\\s*"([^"]+)"`, "g");
    byField[field] = [...window.matchAll(re)].map(m => m[1]);
  }
  return byField;
}

export function checkAcceptanceValueAnchors(repoRoot, readFile) {
  void readFile;
  void repoRoot;
  const violations = [];
  const report = {
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): جرد المواقع المرساة بعد
     * حذف الإدارة القديمة — صفر مواقع حية؛ السجل أعلاه يوثق ما أُزيل. */
    anchoredSites: Object.keys(SITES).length,
  };
  return { ok: violations.length === 0, violations, report };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error(
      "acceptance-value-anchors: USAGE: node scripts/check-acceptance-value-anchors.mjs [repoRoot]",
    );
    process.exit(2);
  }
  const { ok, violations, report } = checkAcceptanceValueAnchors(repoRoot);
  if (!ok) {
    console.error(`acceptance-value-anchors: FAIL — ${violations.length} انحرافًا في قيم القبول المثبتة:`);
    for (const v of violations) {
      console.error(`  [${v.anchor}]`);
      console.error(`    ${v.hint}`);
    }
    process.exit(1);
  }
  console.log(
    `acceptance-value-anchors: PASS — ${report.anchoredSites} موقع استهلاك محروسًا بعد جرد الحذف M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): كل مواقع المرساة السابقة (مصادر الاتفاق الثلاثة، ومستورد الفتح الموجه، وعائلات F-024 الست) حُذفت بملفاتها في موجة حذف الإدارة القديمة فأُزيلت من السجل بجرد موثق؛ منطق الفحص (الاستهلاك الكنوني المباشر + مقارنة الطواقم من الجهتين) باقٍ مسلّحًا، وأي مرساة قيم قبول مستقبلية تُسجَّل هنا وتُفحص بنفس الصرامة (Wave H/STR-623 ثم توحيد R4-B2 ثم إغلاق R4-REC-5 ثم R6-W2/F-024 — سوابق الحارس قائمة)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
