#!/usr/bin/env node
/**
 * 4ج — حارس النص الحرفي لأسطح ديليفري v2 (الجزء 15 «النصوص» البند الأول:
 * «كل نص منقول حرفياً من هذا الملف إلى كتالوج dl.* (0.4)، ولا نص عربي
 * داخل الكود») — نمط حارس مانج نفسه (M1.8 — check-manage-literal-text.mjs)،
 * فوق أسطح ديليفري.
 *
 * الغاية: الكتالوج (`client/src/application/delivery/strings/ar.ts`) هو
 * المصدر الواحد لنصوص الواجهة العربية. أي حرفية نصية عربية خارج الكتالوج
 * داخل أسطح ديليفري تفشل الفحص فوراً — النص الجديد يدخل من الكتالوج بقرار
 * موثَّق في نفس الـPR لا بمسار صامت.
 *
 * النطاق (أسطح ديليفري v2 وحدها):
 *  - `apps/prototype-web/client/src/pages/delivery/**`
 *  - `apps/prototype-web/client/src/components/delivery/**`
 *  - `apps/prototype-web/client/src/application/delivery/**`
 *
 * الاستثناءات الموثقة (كل واحد محدود بدقة):
 *  1. الكتالوج نفسه `application/delivery/strings/ar.ts` — مصدر النص الواحد.
 *  2. القائمة المغلقة للمحافظات الـ12 (ملحق التنفيذ م.2: «المحافظات الـ12
 *     كقائمة مغلقة تبقى») — بيانات لا نصوص؛ مسموحة في موضع إعلانها الوحيد
 *     `application/delivery/deliveryDriverV2Service.ts` (DELIVERY_GOVERNORATES،
 *     وهي مرآة JORDAN_GOVERNORATES في domain/market.ts — مصدر الخادم
 *     الكنوني)؛ كل ملف آخر — والصفحات نفسها — يستوردها ولا يكررها، وأي
 *     حرفية عربية أخرى في ملف الإعلان نفسه تفشل أيضاً.
 *  3. فاصلة القوائم العربية «،» (U+060C، وحدها أو مع فراغ) — ترقيم يفصل
 *     قيم بيانات (join) لا نص واجهة؛ حكمها حكم النقطة والشرطة، لا حكم
 *     الجملة.
 *
 * الكشف: AST (typescript) — كل StringLiteral وNoSubstitutionTemplateLiteral
 * وكل قطعة نصية داخل TemplateLiteral (رأس/وسط/ذيل) وكل JsxText تحوي حرفًا
 * عربيًا واحدًا على الأقل (المدارج: U+0600–06FF و0750–077F و08A0–08FF
 * وFB50–FDFF وFE70–FEFF). التعليقات ومفاتيح الاستيفاء (أسماء معاملات
 * tf مثل { السائق }) خارج الرسم أصلاً (مُعرّفات لا حرفيات).
 *
 * الاستخدام: node scripts/check-delivery-literal-text.mjs [repoRoot].
 * الخروج: 0 = نظيف؛ 1 = أي حرفية عربية خارج الاستثناءات؛ 2 = خطأ استخدام.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** أسطح ديليفري الممسوحة (قد لا توجد كلها — الاستعداد قبل ولادة الكود). */
export const DELIVERY_LITERAL_SCAN_ROOTS = [
  path.join("apps", "prototype-web", "client", "src", "pages", "delivery"),
  path.join("apps", "prototype-web", "client", "src", "components", "delivery"),
  path.join("apps", "prototype-web", "client", "src", "application", "delivery"),
];

/** الاستثناء 1: الكتالوج — مصدر النص العربي الواحد (الجزء 15/0.4). */
export const DELIVERY_ARABIC_CATALOG_EXEMPTION = path.posix.join(
  "application",
  "delivery",
  "strings",
  "ar.ts",
);

/** الاستثناء 2: موضع إعلان القائمة المغلقة للمحافظات — بيانات م.2، المصدر
 * الوحيد المسموح لحرفياتها في أسطح ديليفري (مرآة domain/market.ts). */
export const DELIVERY_GOVERNORATE_SOURCE_SITE = "application/delivery/deliveryDriverV2Service.ts";

/** القائمة المغلقة نفسها (م.2) — القيم المسموحة في موضع الإعلان وحده. */
export const DELIVERY_GOVERNORATE_VALUES = [
  "عمان",
  "إربد",
  "الزرقاء",
  "البلقاء",
  "المفرق",
  "العقبة",
  "جرش",
  "عجلون",
  "مادبا",
  "الكرك",
  "الطفيلة",
  "معان",
];

/** الاستثناء 3: فاصلة القوائم العربية — ترقيم يفصل قيم بيانات لا نص. */
export const DELIVERY_PUNCTUATION_VALUES = new Set(["،", "، "]);

const TEST_PAT = /\.(test|spec|dom\.test|ui\.test|contract\.test|characterization\.test)\.[cm]?[jt]sx?$/;
const SOURCE_EXT = new Set([".ts", ".tsx"]);
const ARABIC_PATTERN = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function listDeliverySurfaceFiles(repoRoot) {
  const out = [];
  for (const relativeRoot of DELIVERY_LITERAL_SCAN_ROOTS) {
    const absolute = path.join(repoRoot, relativeRoot);
    if (!fs.existsSync(absolute)) continue;
    const walk = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (SOURCE_EXT.has(path.extname(entry.name)) && !TEST_PAT.test(entry.name)) out.push(full);
      }
    };
    walk(absolute);
  }
  return out.sort();
}

/** الحرفيات النصية العربية في ملف واحد (AST — التعليقات خارج الرسم). */
export function arabicLiteralsIn(full) {
  const source = fs.readFileSync(full, "utf8");
  const sf = ts.createSourceFile(full, source, ts.ScriptTarget.Latest, true);
  const hits = [];
  const push = (text, line, kind) => {
    if (ARABIC_PATTERN.test(text)) hits.push({ text: text.trim(), line, kind });
  };
  const visit = node => {
    if (ts.isStringLiteral(node))
      push(node.text, sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, "string-literal");
    if (ts.isNoSubstitutionTemplateLiteral(node))
      push(node.text, sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, "template-literal");
    if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
      push(node.text, sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, "template-piece");
    if (ts.isJsxText(node))
      push(node.text, sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, "jsx-text");
    node.forEachChild(visit);
  };
  visit(sf);
  return hits;
}

function exemptedValue(text) {
  return DELIVERY_PUNCTUATION_VALUES.has(text);
}

/** الفحص الكامل: يعيد الخروق والإحصاءات. */
export function checkDeliveryLiteralText(repoRoot) {
  const violations = [];
  const files = listDeliverySurfaceFiles(repoRoot);
  const clientSrcRoot = path.join(repoRoot, "apps", "prototype-web", "client", "src");
  let arabicLiterals = 0;
  let catalogExempt = fs.existsSync(path.join(clientSrcRoot, DELIVERY_ARABIC_CATALOG_EXEMPTION));
  for (const full of files) {
    const rel = path.relative(clientSrcRoot, full).split(path.sep).join("/");
    if (rel === DELIVERY_ARABIC_CATALOG_EXEMPTION) continue;
    const governorateSite = rel === DELIVERY_GOVERNORATE_SOURCE_SITE;
    for (const hit of arabicLiteralsIn(full)) {
      if (exemptedValue(hit.text)) continue;
      if (governorateSite && DELIVERY_GOVERNORATE_VALUES.includes(hit.text)) continue;
      arabicLiterals += 1;
      violations.push({
        rule: "literal-arabic-text",
        key: `${rel}:${hit.line} — «${hit.text.slice(0, 40)}» (${hit.kind})`,
        hint: "نص عربي حرفي خارج الكتالوج على سطح ديليفري — انقل النص إلى الكتالوج (application/delivery/strings/ar.ts) واستعمل t(key)/tf(key)؛ المصدر الواحد هو الكتالوج (الجزء 15 «النصوص»/0.4)",
      });
    }
  }
  return {
    ok: violations.length === 0,
    violations,
    stats: { scannedFiles: files.length, arabicLiterals, catalogExempt },
  };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error("delivery-literal-text: USAGE: node scripts/check-delivery-literal-text.mjs [repoRoot]");
    process.exit(2);
  }
  const { ok, violations, stats } = checkDeliveryLiteralText(repoRoot);
  if (!ok) {
    console.error(
      `delivery-literal-text: FAIL — ${violations.length} حرفية عربية خارج الكتالوج على أسطح ديليفري:`,
    );
    for (const v of violations) {
      console.error(`  [${v.rule}] ${v.key}`);
      console.error(`    ${v.hint}`);
    }
    process.exit(1);
  }
  console.log(
    `delivery-literal-text: PASS — ${stats.scannedFiles} ملف سطح ديليفري مفحوصًا؛ صفر حرفية عربية خارج الاستثناءات الموثقة (الكتالوج strings/ar.ts${stats.catalogExempt ? " — موجود ومستثنى" : " — غير موجود بعد"}؛ وموضع إعلان محافظات م.2 المغلقة الوحيد؛ وفاصلة القوائم «،» الترقيمية؛ الجزء 15 «النصوص»/0.4)`,
  );
}

/* الاستدعاء المباشر (لا عند الاستيراد من الاختبارات). */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
