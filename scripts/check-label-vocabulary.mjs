#!/usr/bin/env node
/**
 * R11 W3 / OD-LABEL — حارس مفردات التسميات المكررة (duplicate-literal scan).
 *
 * المصدر الكنوني: FIELD_LABELS_AR في src/domain/shared/numeric.ts (يبقى في
 * Domain بقرار OD-LABEL). الحارس يمسح كل ملفات إنتاج العميل (بلا اختبارات)
 * بحثًا عن نصوص تساوي بالبايت قيمة من قيم المفردات:
 *  1) كل نص محدد بعلامات اقتباس (StringLiteral) يساوي قيمة تسمية؛
 *  2) كل نص JSX مستقل (JsxText) يساوي قيمة تسمية بعد التقليم — لأن تسمية
 *     الحقل المعروضة <span>الكمية</span> تكرار حقيقي للمفردة لا نثرًا.
 *
 * الراتشة: مجموعة البقايا المثبتة (PINNED_LABEL_LITERALS) هي الحالة المقاسة
 * الحية عند تنفيذ W3، مصنفة: migrated (أصلح) / owner-gated (R2/STR-106 يمنع
 * حافة قيمة جديدة من الواجهة إلى المجال) / variant (تطابق بايت عرضي لا
 * استهلاك تسمية حقل — يسجل ولا يوحد) / display (عرض واجهة قائم). أي تكرار
 * جديد خارج المجموعة يُرفض حتى يصنف في نفس الـPR؛ وأي مدخل غادر الشجرة
 * يُرفض (نظافة الأساس).
 *
 * لا يثبت (حدود موثقة): النصوص المحتوية على التسمية داخل جملة أطول (نثر)
 * خارج النطاق عمدًا — تغطيتها اختبار DOM text والمراجعة؛ وملفات الاختبارات
 * خارج المسح عمدًا (أدواتها معفاة).
 *
 * الاستخدام: node scripts/check-label-vocabulary.mjs [repoRoot].
 * الخروج: 0 = نظيف؛ 1 = أي خرق؛ 2 = خطأ استخدام.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROOT } from "./check-runtime-cycles.mjs";

const DOMAIN_NUMERIC = path.join("src", "domain", "shared", "numeric.ts");
const CLIENT_SRC = path.join("apps", "prototype-web", "client", "src");
const TEST_PAT =
  /\.(test|spec|dom\.test|ui\.test|contract\.test|characterization\.test|mutation\.test)\.[cm]?[jt]sx?$/;
const SOURCE_EXT = new Set([".ts", ".tsx"]);

/** استخراج خريطة FIELD_LABELS_ar من ملف الدومين (AST — أزواج مفاتيح/قيم). */
export function extractDomainLabels(repoRoot) {
  const full = path.join(repoRoot, DOMAIN_NUMERIC);
  const sf = ts.createSourceFile(full, fs.readFileSync(full, "utf8"), ts.ScriptTarget.Latest, true);
  let map = null;
  const visit = node => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text === "FIELD_LABELS_AR" &&
          decl.initializer &&
          ts.isObjectLiteralExpression(decl.initializer)
        ) {
          const labels = {};
          for (const prop of decl.initializer.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              ts.isIdentifier(prop.name) &&
              ts.isStringLiteral(prop.initializer)
            ) {
              labels[prop.name.text] = prop.initializer.text;
            }
          }
          map = labels;
        }
      }
    }
    if (map === null) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (map === null) throw new Error("FIELD_LABELS_AR not found in domain/shared/numeric.ts");
  return map;
}

/** كل مواضع النصوص المساوية بالبايت لقيم المفردات في ملف واحد (AST). */
export function labelLiteralsIn(fileName, content, labelsByValue) {
  const sf = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true);
  const hits = [];
  const record = (node, text, kind) => {
    if (labelsByValue.has(text)) {
      hits.push({
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        kind,
        text,
        domainKeys: labelsByValue.get(text),
      });
    }
  };
  const visit = node => {
    if (ts.isStringLiteral(node)) record(node, node.text, "string-literal");
    else if (ts.isJsxText(node)) {
      const trimmed = node.getText(sf).replace(/^[\s{}]+|[\s{}]+$/g, "");
      if (trimmed.length > 0) record(node, trimmed, "jsx-text");
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

function listClientProductionFiles(repoRoot) {
  const out = [];
  const dir = path.join(repoRoot, CLIENT_SRC);
  if (!fs.existsSync(dir)) return out;
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (SOURCE_EXT.has(path.extname(e.name)) && !TEST_PAT.test(e.name)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

/**
 * البقايا المثبتة — الحالة المقاسة الحية عند تنفيذ R11 W3 (OD-LABEL) بعد
 * ترحيل مستهلك طبقة التطبيق الوحيد القابل للترحيل المحايد
 * (agreementPresentation.ts كان يستهلك fieldLabelAr من الدومين قبل حذفه في جرد الحذف M6.1 — 2026-11-28؛ لا مستهلك تطبيقي حيًّا اليوم). البقية
 * مصنفة: owner-gated (حافة R2 مطلوبة) أو variant (تطابق بايت عرضي) أو
 * display (عرض قائم موثق). أي إضافة تكرارية جديدة تُرفض حتى تصنف هنا
 * في نفس الـPR.
 */
export const PINNED_LABEL_LITERALS = {
  /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): حُذفت 19 ملفًا مثبتًا من
   * الشجرة في موجة حذف الإدارة القديمة (أقسام الكتالوج والتكلفة والمالية
   * ومال المالك ولوحة الوقت الفعلي ومحررات الأصول/النقد/التحصيل/البيع
   * المباشر/المسودة/الحدث المالي/حركة المخزون/استحقاق المالك/مشتريات
   * الموردين) وأزيلت تثبياتها معها؛ و«المحفظة» غادرت صفحة الملف (Profile)
   * فأُزيل تثبيتها كذلك — جرد نظافة موثق نفس-الـPR وفق بروتوكول الحارس
   * (البقايا الحية كلها ما زالت مصنفة ومفحوصة؛ أي تكرار جديد يُرفض حتى
   * يصنف في نفس الـPR — القاعدة قائمة كما هي). */
  /* M1.8/M1.9a (Wave C — §10/§11 + §14.2/D-7، نفس-الـPR 2026-11-26): القيم
   * الخمس في كتالوج نصوص مانج المتطابقة بايت-بايت مع تسميات FIELD_LABELS_AR
   * الدومينية — المصدر السلطوي لكل منها نص المواصفة §10 نفسه (نسخ حرفي في
   * M1.8 لا اشتقاق من المجال)؛ تصنيف «variant» (تطابق بايت عرضي — يسجل
   * ولا يوحَّد): الكتالوج نبع نصوص مانج المستقل عن معجم المجال. تصحيح
   * M1.9a المعتمد من المالك. */
  "application/manage/strings/ar.ts": {
    الكمية:
      "variant — قيمة مواصفة §10 حرفية في كتالوج مانج (f.quantity)؛ تطابق بايت عرضي مع تسمية المجال quantity؛ يسجل ولا يوحَّد (M1.8/M1.9a)",
    "اسم الزبون":
      "variant — قيمة مواصفة §10 حرفية في كتالوج مانج (f.customer)؛ تطابق بايت عرضي مع تسمية المجال customerName؛ يسجل ولا يوحَّد (M1.8/M1.9a)",
    المبلغ:
      "variant — قيمة مواصفة §10 حرفية في كتالوج مانج (f.amount)؛ تطابق بايت عرضي مع تسمية المجال amountMinor؛ يسجل ولا يوحَّد (M1.8/M1.9a)",
    "اسم المورد":
      "variant — قيمة مواصفة §10 حرفية في كتالوج مانج (f.supplier)؛ تطابق بايت عرضي مع تسمية المجال supplierName؛ يسجل ولا يوحَّد (M1.8/M1.9a)",
    الاسم:
      "variant — قيمة مواصفة §10 حرفية في كتالوج مانج (f.name)؛ تطابق بايت عرضي مع تسمية المجال name؛ يسجل ولا يوحَّد (M1.8/M1.9a)",
  },
  /* ديليفري v2 — الجزء 3أ من خطة التسليم (نفس-الـPR 06/12/2026): قيمتا
   * «الاسم» و«السبب» في كتالوج نصوص ديليفري v2 (d13.name وa07.reason) —
   * نصا المواصفة §9/§10 حرفيين في الكتالوج المستقل، تطابق بايت عرضي مع
   * تسميتي المجال name وreason؛ تصنيف variant (يسجل ولا يوحَّد) بنمط
   * M1.8/M1.9a نفسه. */
  /* ديليفري v2 — الجزء 3ب من خطة التسليم (نفس-الـPR 06/12/2026): قيمتا
   * «الوصف» و«المبلغ» في كتالوج نصوص ديليفري v2 (o05.load_description و
   * o05.cod_amount) — نصا المواصفة §9/O-05 حرفيان في القسمين الرابع (الحمولة)
   * والخامس (المبلغ عند التسليم) من أقسام نموذج الحجز الستة؛ تطابق بايت عرضي
   * مع تسميتي المجال note وamountMinor؛ تصنيف variant (يسجل ولا يوحَّد) بنمط
   * 3أ/M1.8/M1.9a نفسه. */
  "application/delivery/strings/ar.ts": {
    الاسم:
      "variant — قيمة المواصفة §9/D-13 حرفية في كتالوج ديليفري v2 (d13.name)؛ تطابق بايت عرضي مع تسمية المجال name؛ يسجل ولا يوحَّد (ديليفري v2 3أ)",
    السبب:
      "variant — قيمة المواصفة §10/A-07 حرفية في كتالوج ديليفري v2 (a07.reason)؛ تطابق بايت عرضي مع تسمية المجال reason؛ يسجل ولا يوحَّد (ديليفري v2 3أ)",
    الوصف:
      "variant — قيمة المواصفة §9/O-05 حرفية في كتالوج ديليفري v2 (o05.load_description — وصف الحمولة، القسم الرابع من أقسام النموذج الستة)؛ تطابق بايت عرضي مع تسمية المجال note؛ يسجل ولا يوحَّد (ديليفري v2 3ب)",
    المبلغ:
      "variant — قيمة المواصفة §9/O-05 حرفية في كتالوج ديليفري v2 (o05.cod_amount — مبلغ الاستلام عند التسليم، القسم الخامس)؛ تطابق بايت عرضي مع تسمية المجال amountMinor؛ يسجل ولا يوحَّد (ديليفري v2 3ب)",
  },
  /* الجزء 4ب (08/12/2026 — ملحق م.2 وإزالة القديم): محرر حجز v1
   * (pages/DeliveryBookingEditor.tsx) غادر الشجرة بملفه مع صفحات v1
   * السبع — تسميتا «بداية الفترة/نهاية الفترة» سقطتا معه (نافذة الحجز
   * في v2 بنموذج O-05 ولها تسميات كتالوج ديليفري v2)؛ إزالة التثبيت
   * المتقادم بنفس الـPR وفق بروتوكول النظافة نفسه (نمط «الكمية» في
   * CostCalculator أعلاه). */
  /* S10 (UNIT-031/032 — أمر b56967d8/DOC-019): محرر التقدير الموروث — تسمية
   * حقل كمية البند (jsx-text) وaria-label أجر الساعة (string-literal)، بنمط
   * MaterialSheet/CatalogTemplatesSection نفسه؛ تصنيف موثق في نفس الـPR. */
  "components/planning/LegacyEstimateEditor.tsx": {
    الكمية: "owner-gated display — تسمية حقل الكمية؛ R2/STR-106",
    "أجر الساعة": "owner-gated display — aria-label لحقل أجر الساعة؛ R2/STR-106",
  },
  "pages/CostCalculator.tsx": {
    /* S10 (UNIT-031/032 — أمر b56967d8/DOC-019): «الكمية» غادرت الصفحة مع
     * محرر المجموعات/الميراث (تسميتها الآن في LegacyEstimateEditor أدناه) —
     * إزالة التثبيت المتقادم بنفس الـPR وفق بروتوكول النظافة. */
    "أجر الساعة": "owner-gated display — تسمية حقل أجر الساعة؛ R2/STR-106",
  },
  /* لوحة الإدارة — الخطوة 3 (أ.7/أ.8/أ.14.4، قرار D-008 + أ.3 بقرار
   * D-010، 12/12/2026): تسمية «السبب» في مساري لوحة الإدارة — عمود السبب
   * المختصر في جدول السجل، وحقل السبب الإلزامي في ورقة تغيير الإعداد —
   * نص المواصفة أ.7/أ.8 حرفي؛ تطابق بايت عرضي مع تسمية المجال reason؛
   * تصنيف variant بنمط كتالوجي ديليفري v2/مانج أعلاه (يسجل ولا يوحَّد). */
  "pages/admin/AdminAuditPage.tsx": {
    السبب:
      "variant — عمود السبب المختصر في جدول السجل (أ.7: «والسبب مختصراً»)؛ تطابق بايت عرضي مع تسمية المجال reason؛ يسجل ولا يوحَّد (لوحة الإدارة الخطوة 3)",
  },
  /* لوحة الإدارة — الخطوة 5 (أ.6، 12/12/2026): تسمية «الاسم» في صفحة
   * الشخص — بند البيانات حرفياً من نص المواصفة أ.6 («الاسم، وإيميل
   * Google…»)؛ تطابق بايت عرضي مع تسمية المجال name؛ تصنيف variant بنمط
   * كتالوجي ديليفري v2/مانج أعلاه (يسجل ولا يوحَّد). */
  "pages/admin/AdminPersonPage.tsx": {
    الاسم:
      "variant — بند «الاسم» في بيانات صفحة الشخص (أ.6: «الاسم، وإيميل Google، والهاتف…»)؛ تطابق بايت عرضي مع تسمية المجال name؛ يسجل ولا يوحَّد (لوحة الإدارة الخطوة 5)",
  },
  "pages/admin/AdminSettingsPage.tsx": {
    السبب:
      "variant — حقل السبب الإلزامي في ورقة «غيّر {الاسم}؟» (أ.8/أ.14.4)؛ تطابق بايت عرضي مع تسمية المجال reason؛ يسجل ولا يوحَّد (لوحة الإدارة الخطوة 3)",
  },
  /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282، البند 1، نفس-الـPR): ورقة
   * «غيّر {الاسم}؟» انتقلت إلى مكوّنها الخاص في بيت مركز التحكم؛ تسمية حقل
   * السبب الإلزامي هي نفسها حرفيًا من أمر المركز («سبب إلزامي»)؛ تطابق بايت
   * عرضي مع تسمية المجال reason؛ تصنيف variant بالنمط نفسه (يسجل ولا يوحَّد). */
  "components/controlCenter/ControlSettingSheet.tsx": {
    السبب:
      "variant — حقل السبب الإلزامي في ورقة «غيّر {الاسم}؟» في مركز التحكم (البند 1)؛ تطابق بايت عرضي مع تسمية المجال reason؛ يسجل ولا يوحَّد (مركز التحكم 2/1/2027)",
  },
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 2،
   * نفس-الـPR 16/12/2026): تسميات كتالوج السوق الحرفية من نص المواصفة
   * نفسه (M-09 البند 6 «حقل «الكمية» بالوحدة» وعمود «سعر الوحدة» في جدول
   * الشرائح 2.1.4، والبند 10 «الوصف») — تطابق بايت عرضي مع تسميات المجال
   * quantity/unitPriceMinor/note؛ تصنيف variant بنمط الكتالوج (يسجل ولا
   * يوحَّد — نص المواصفة حرفي لا تسمية دومين). */
  "application/market/strings/ar.ts": {
    الكمية:
      "variant — تسمية حقل الحاسقة (المواصفة M-09 البند 6: «حقل «الكمية» بالوحدة»)؛ تطابق بايت عرضي مع تسمية المجال quantity؛ يسجل ولا يوحَّد (سوق Micro الموجة 3)",
    "سعر الوحدة":
      "variant — عمود جدول الشرائح (المواصفة 2.1.4: عمودا «الكمية» و«سعر الوحدة»)؛ تطابق بايت عرضي مع تسمية المجال unitPriceMinor؛ يسجل ولا يوحَّد (سوق Micro الموجة 3)",
    الوصف:
      "variant — عنوان قسم الوصف (المواصفة M-09 البند 10)؛ تطابق بايت عرضي مع تسمية المجال note؛ يسجل ولا يوحَّد (سوق Micro الموجة 3)",
  },
  /* الموجة 4 (سوق Micro — أمر docs/market/orders/wave-4.md الخطوة 3،
   * نفس-الـPR 16/12/2026): فصل DOC-034 لكتالوج نصوص المحرر والنشر —
   * تسمية حقل «الوصف» في جدول S-05.1 حرفية من نص المواصفة نفسه؛ تطابق
   * بايت عرضي مع تسمية المجال note؛ تصنيف variant بنمط الكتالوج الأساس
   * (يسجل ولا يوحَّد — نص المواصفة حرفي لا تسمية دومين). */
  "application/market/strings/editorAr.ts": {
    الوصف:
      "variant — تسمية حقل الوصف في جدول S-05.1 (المحور 1 «الإعلان»)؛ تطابق بايت عرضي مع تسمية المجال note؛ يسجل ولا يوحَّد (سوق Micro الموجة 4)",
  },
  /* الموجة 7 (سوق Micro — أمر docs/market/orders/wave-7.md الخطوة 0،
   * نفس-الـPR 19/12/2026): تسمية حقل «السبب» في قرارات شاشة مراجعة
   * الإدارة — نص أمر الموجة نفسه («needs_edit وreject: سبب إلزامي (قائمة
   * الإدارة أو نص حر، 8.3)»)؛ تطابق بايت عرضي مع تسمية المجال reason؛
   * تصنيف variant بنمط الكتالوج (يسجل ولا يوحَّد — نص الأمر حرفي لا
   * تسمية دومين). */
  "application/market/strings/wave7Ar.ts": {
    الوصف:
      "variant — تسمية حقل الوصف في قائمة فروق النسخة المعلّقة (سوق-12 أمر market-part1: سطر لكل حقل «{الحقل}: {القديم} ← {الجديد}» فوق المعاينة)؛ تطابق بايت عرضي مع تسمية المجال description؛ يسجل ولا يوحَّد (سوق Micro — أمر market-part1)",
    السبب:
      "variant — تسمية حقل السبب الإلزامي في قرارات شاشة مراجعة الإدارة (أمر الموجة 7 الخطوة 1 بالحرف: «سبب إلزامي (قائمة الإدارة أو نص حر، 8.3)»)؛ تطابق بايت عرضي مع تسمية المجال reason؛ يسجل ولا يوحَّد (سوق Micro الموجة 7)",
  },
};

/** الفحص الكامل: يعيد الخروق والإحصاءات. */
export function checkLabelVocabulary(repoRoot) {
  const labels = extractDomainLabels(repoRoot);
  const labelsByValue = new Map();
  for (const [key, value] of Object.entries(labels)) {
    labelsByValue.set(value, [...(labelsByValue.get(value) ?? []), key]);
  }
  const violations = [];
  let scanned = 0;
  let pinnedLive = 0;
  for (const full of listClientProductionFiles(repoRoot)) {
    const rel = path.relative(path.join(repoRoot, CLIENT_SRC), full).split(path.sep).join("/");
    scanned += 1;
    const content = fs.readFileSync(full, "utf8");
    const hits = labelLiteralsIn(full, content, labelsByValue);
    const pinned = PINNED_LABEL_LITERALS[rel] ?? {};
    for (const hit of hits) {
      if (!(hit.text in pinned)) {
        violations.push({
          rule: "unclassified-domain-label-literal",
          key: `${rel}:${hit.line} — «${hit.text}» == domain ${hit.domainKeys.join("/")} (${hit.kind})`,
        });
      } else {
        pinnedLive += 1;
      }
    }
  }
  for (const [rel, literals] of Object.entries(PINNED_LABEL_LITERALS)) {
    for (const literal of Object.keys(literals)) {
      const full = path.join(repoRoot, CLIENT_SRC, rel);
      if (!fs.existsSync(full)) {
        violations.push({ rule: "pinned-file-stale", key: rel });
        continue;
      }
      const hits = labelLiteralsIn(full, fs.readFileSync(full, "utf8"), labelsByValue);
      if (!hits.some(hit => hit.text === literal)) {
        violations.push({ rule: "pinned-literal-stale", key: `${rel} — «${literal}»` });
      }
    }
  }
  const pinnedEntries = Object.values(PINNED_LABEL_LITERALS).reduce(
    (sum, m) => sum + Object.keys(m).length,
    0,
  );
  return {
    ok: violations.length === 0,
    violations,
    stats: {
      domainLabels: Object.keys(labels).length,
      scanned,
      pinnedEntries,
      pinnedLive,
    },
  };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error("label-vocabulary: USAGE: node scripts/check-label-vocabulary.mjs [repoRoot]");
    process.exit(2);
  }
  const { ok, violations, stats } = checkLabelVocabulary(repoRoot);
  if (!ok) {
    console.error(`label-vocabulary: FAIL — ${violations.length} خرقًا:`);
    for (const v of violations) console.error(`  [${v.rule}] ${v.key}`);
    process.exit(1);
  }
  console.log(
    `label-vocabulary: PASS — ${stats.domainLabels} تسمية دومين كنونية؛ ${stats.scanned} ملف إنتاج زُرع؛ ${stats.pinnedEntries} مدخلًا مثبتًا مصنفًا يغطي ${stats.pinnedLive} موضعًا حيًّا (owner-gated/variant — راتشة OD-LABEL: التكرار الجديد يُرفض حتى يصنف)` +
      `؛ مستهلك طبقة التطبيق الوحيد المحايد (agreementPresentation) حُذف بملفه في جرد الحذف M6.1 (2026-11-28) فلا مستهلك تطبيقي حيًّا لمعجم المجال اليوم — القاموس الدوميني باقٍ مصدرًا كنونيًّا كما هو`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
