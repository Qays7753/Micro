#!/usr/bin/env node
/**
 * R11 ARCH-010 (موجة المتابعة 2026-10-15): حارس تخزين التشخيص المخصص —
 * فاشل-المغلق، مسجل-البنود — يرفض أي وصول إنتاجي جديد لمفاتيح تخزين
 * المتصفح (`localStorage`/`sessionStorage`) في كود العميل كله (طبقات
 * التطبيق والتخزين والصفحات والمكونات وجذر التركيب وPWA وغيرها)، ولا
 * يقبل إلا المواضع المسجلة بالضبط — لا قائمة `localStorage` عامة ولا
 * استثناء مجهول.
 *
 *  - الكشف AST (محلل TypeScript نفسه) لا نصًا: يلتقط المرجع المجرد
 *    (`localStorage.getItem`)، والوصول الخاص بجذر window/globalThis/self
 *    (`globalThis.localStorage` مع `?.` أو بدونه)، والوصول المحسوب الحرفي
 *    (`globalThis["localStorage"]`)، وتفكيك الكائن
 *    (`const {localStorage: ls} = globalThis` و`const {localStorage} = …`)،
 *    وربط الاستيراد/التصدير بالاسمين. التعليقات لا تُحتسب (ليست عقدًا).
 *  - الموضع المسجل حرفيًا (واحد فقط):
 *    `storage/diagnostics/browserDiagnosticStorage.ts` — مهايئ تشخيص
 *    المتصفح (الحد الجذري لـ R11-W1A-NF-001)؛ ويتحقق الحارس إضافيًا أنه
 *    لا يستورد من `@/storage/local` (قرار العقد: لا توجيه للتشخيص عبر
 *    منفذ التخزين المالية/المحلية أبدًا).
 *    R11 ARCH-012 (2026-10-15 — تقاعد مؤرخ): الاستثناء التراثي الثاني
 *    (application/drafts/legacyFormDraftMigration.ts — R11-ARCH010-NF-001)
 *    أُزيل مع تقاعد الترحيل بقرار المالك الموثق؛ عودة أي مهايئ مسودات
 *    تراثي = خرق غير مسجل يُرفض فورًا (القرار والإثبات في
 *    r11-arch012-20261015/evidence/).
 *  - موضع مسجل غادر الشجرة = فشل (تسجيل متقادم).
 *
 * لا يثبت (حدود موثقة):
 *  1) الوصول المحسوب بدمج نصي (`globalThis["local"+"Storage"]`) خارج الكشف
 *     الحرفي — نفس حد كل حراس AST في هذا المستودع؛ الحارس يجعل الاندراف
 *     مرئيًا لا مستحيلًا.
 *  2) `indexedDB` ليس نطاق هذا الحارس — له بنية مسجلة قائمة
 *     (`storage/local/indexedDbLifecycle.ts`) وحراسها.
 *
 * الاستخدام: node scripts/check-diagnostics-storage.mjs [repoRoot].
 * الخروج: 0 = نظيف؛ 1 = أي خرق؛ 2 = خطأ استخدام.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ROOT } from "./check-runtime-cycles.mjs";

const CLIENT_SRC = path.join("apps", "prototype-web", "client", "src");
const TEST_PAT =
  /\.(test|spec|dom\.test|ui\.test|contract\.test|characterization\.test|mutation\.test)\.[cm]?[jt]sx?$/;
const SOURCE_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const WEB_STORAGE_KEYS = new Set(["localStorage", "sessionStorage"]);
const GLOBAL_RECEIVERS = new Set(["window", "globalThis", "self", "global"]);

/** المدخل المسجل حرفيًا (registered-entry) — لا اجتهاد في العدّ.
 * R11 ARCH-012 (2026-10-15): المدخل التراثي الثاني أُزيل بتقاعد الترحيل. */
export const REGISTERED_DIAGNOSTICS_ADAPTER = path.join(
  CLIENT_SRC,
  "storage",
  "diagnostics",
  "browserDiagnosticStorage.ts",
);
export const REGISTERED_ENTRIES = [
  {
    file: REGISTERED_DIAGNOSTICS_ADAPTER,
    reason: "مهايئ تشخيص المتصفح — الحد الجذري R11-W1A-NF-001 (ARCH-010)",
  },
  /* ديليفري v2 — الجزء 3ج (نفس-الـPR 06/12/2026، OPS-014): المدخل المسجل
   * الثاني — مهايئ طابور انقطاع خطوات السائق الأربع (G-07: تُحفظ على
   * الهاتف بوقت الضغط وتُرسل وحدها عند عودة الاتصال بوقتها الأصلي). سجل
   * محلي دائم مؤقت يُفرغ بالإرسال: مسجل في persistent-entity-touchpoints
   * (localOnlyRecords: micro.delivery.outbox.v1) مع اختباره المهايئ، ولا
   * يدخل أي ملف نقل (عزل مقصود — notExportedReason في السجل). */
  {
    file: path.join(CLIENT_SRC, "storage", "delivery", "offlineOutboxStorage.ts"),
    reason: "مهايئ طابور انقطاء خطوات السائق الأربع — G-07 (ديليفري v2 الجزء 3ج، OPS-014)",
  },
  /* الموجة 1 (سوق Micro — أمر docs/market/orders/wave-1.md الخطوتان 2-4،
   * نفس-الـPR 14/12/2026): المدخل المسجل الثالث — سجل عمليات البحث
   * الأخيرة على الجهاز (M-16: ثمانية عناصر نص بحث محدود على الهاتف،
   * تُحذف فرادى ولا تُصدَّر أبداً). قراءة وكتابة localStorage مباشرة
   * بسابقة موثقة بنمط diagnostics المحلي نفسه (R11-W1A-NF-001)؛ الملف
   * قارئ نصي بمعجم حارس القراءة/الكتابة (صُنّف في جسم القراءة نفسه) —
   * موضع مسجل بقرار الموجة الموثق في docs/market/orders/wave-1.md. */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketRecentSearches.ts"),
    reason: "سجل عمليات البحث الأخيرة على الجهاز — M-16 (الموجة 1 من سوق Micro، بترخيص DOC-034)",
  },
  /* أمر باقي السوق (DOC-056، نفس-الـPR 27/12/2026): المدخل المسجل — سجل
   * «شاهدتها مؤخراً» على الجهاز (سوق-47: حتى عشرة معرفات إعلانات تُحفظ
   * عند فتح شاشة المواصفة ولا تُرسل للخادم إلا بطلب عرضها)؛ قراءة وكتابة
   * localStorage مباشرة بنمط سجل البحث نفسه (R11-W1A-NF-001). */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketRecentViewed.ts"),
    reason: "سجل شاهدتها مؤخراً على الجهاز — سوق-47 (أمر باقي السوق، بترخيص DOC-056)",
  },
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوتان 2 و4،
   * نفس-الـPR 16/12/2026): المدخل المسجل الرابع — الرقم المحفوظ على
   * الجهاز لكل إعلان بعد أول ضغطة تواصل (MK-17: يظهر سطر الرقم كلما فُتح
   * الإعلان وتظل الأزرار فعالة في الانقطاء بشرطه)؛ قراءة وكتابة
   * localStorage مباشرة بنمط سجل البحث نفسه (R11-W1A-NF-001) ولا يُصدَّر
   * أبداً — موضع مسجل بترخيص الموجة الموثق في أمرها. */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketContactPhone.ts"),
    reason: "الرقم المحفوظ على الجهاز لكل إعلان — MK-17 (الموجة 3 من سوق Micro، بترخيص DOC-034)",
  },
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 3،
   * نفس-الـPR 16/12/2026): المدخل المسجل الخامس — علامة المشاهدات لكل
   * جلسة عميل لكل إعلان (POST /view مرة لكل جلسة: العلامة تُكتب عند أول
   * تسجيل وتُقرأ في كل فتح لاحق داخل الجلسة)؛ قراءة وكتابة sessionStorage
   * مباشرة بنمط الرقم المحفوظ نفسه (R11-W1A-NF-001) — قيمة «1» وحيدة،
   * بلا تصدير للبيان، وانتهاء الجلسة يمحوها — موضع مسجل بترخيص الموجة. */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketListingViews.ts"),
    reason: "علامة مشاهدات الإعلان في الجلسة — الخطوة 3 من الموجة 3 (سوق Micro، بترخيص DOC-034)",
  },
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 4،
   * نفس-الـPR 16/12/2026): المدخلان السادس والسابع — الفعل المعلّق بعد
   * الدخول (M-12: يُخزّن في الجلسة قبل تحويلة الدخول ويُنفّذ بعد العودة
   * للشاشة نفسها — sessionStorage قيمة وحيدة تمحى بانتهاء الجلسة) وعلامة
   * ورقة «هل وصلت للمورد؟» لليوم (M-15: مرة لكل إعلان في اليوم بعمان —
   * localStorage بنمط الرقم المحفوظ نفسه)؛ كلاهما بلا تصدير للبيان أبداً
   * — نمط الرقم المحفوظ نفسه (R11-W1A-NF-001). */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketPendingAction.ts"),
    reason: "الفعل المعلّق بعد الدخول — M-12 من الخطوة 4 للموجة 3 (سوق Micro، بترخيص DOC-034)",
  },
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketReachability.ts"),
    reason: "علامة ورقة الوصول لليوم لكل إعلان — M-15 من الخطوة 4 للموجة 3 (سوق Micro، بترخيص DOC-034)",
  },
  /* الموجة 4 (سوق Micro — أمر docs/market/orders/wave-4.md الخطوة 2،
   * نفس-الـPR 16/12/2026): المدخل الثامن — مسودة المحرر عند الانقطاع
   * (S-06/§20: حالة الخطوات والحقول والصور غير المرفوعة تُحفظ على هذا
   * الجهاز وترتفع عند عودة الاتصال)؛ sessionStorage مسودة واحدة لكل جلسة
   * تحرير تمحى بالنشر أو الإغلاق — بلا تصدير للبيان أبداً (نمط علامة
   * مشاهدات الجلسة نفسه). */
  {
    file: path.join(CLIENT_SRC, "application", "market", "marketEditorDraftLocal.ts"),
    reason: "مسودة المحرر على الجهاز عند الانقطاع — S-06 من الخطوة 2 للموجة 4 (سوق Micro، بترخيص DOC-034)",
  },
  /* المرحلة 1 (خ3 — أمر المالك 25/12/2026، DOC-047): المدخل العاشر — علامة
   * آخر حساب داخل على هذا الهاتف (قيمة وحيدة: بريد الحساب لغرض المقارنة
   * فقط)؛ الدخول نفسه تنقّل صفحة كامل فتموت حالة الذاكرة عند التحولة،
   * فالمقارنة تحتاج علامة تبقى بين الجلبات. تُنسى عند الخروج الناجح مع
   * مسح خ2 (لا يبقى بريد بعد الخروج)، ولا تُمسح عند انتهاء الجلسة وحده —
   * للكشف عن الدخول بحساب آخر فيمسح ما قبله أولاً. قراءة وكتابة وremoveItem
   * مباشرة بنمط مهايئ الطابور نفسه (R11-W1A-NF-001) — بلا تصدير للقيمة أبداً. */
  {
    file: path.join(CLIENT_SRC, "application", "session", "accountIdentityTransition.ts"),
    reason: "علامة آخر حساب داخل على هذا الهاتف — خ3 من المرحلة 1-أ (أمر المالك 25/12/2026، DOC-047)",
  },
  /* أمر حماية البيانات والتوصيل 26/12/2026 (M-11 — delivery-part1، DOC-053):
   * المدخل الحادي عشر — آخر اختيار «الواجهة النشطة» (owner أو driver) على
   * هذا الهاتف: قيمة عرض واحدة تُقرأ عند كل فتح وتتحقق مقابل الجلسة،
   * وتُحفظ عند التبديل (G-04: يتذكرها التطبيق)، وتُمسح عند الخروج الناجح
   * داخل دورة مسح نسخ بيانات الحساب (خ2). قراءة وكتابة وremoveItem مباشرة
   * بنمط علامة آخر حساب نفسه (R11-W1A-NF-001) — بلا تصدير للقيمة أبداً. */
  {
    file: path.join(CLIENT_SRC, "application", "session", "activeSurface.ts"),
    reason:
      "آخر اختيار الواجهة النشطة على هذا الهاتف — M-11 من أمر حماية البيانات والتوصيل (أمر المالك 26/12/2026، DOC-053)",
  },
  /* المرحلة 2-ج (أمر المالك 26/12/2026 — نماذج التعديل، DOC-051): المدخل
   * الثاني عشر — إجابات بطاقات «العودة بعد الانقطاع» (P-12/P-13 من بند
   * #31): أجاب على بطاقة ثم فتح صفحة أخرى ورجع فلا تعود البطاقة؛
   * sessionStorage مباشر بمفتاح حدث الانقطاع (startedOn لاحقةً) تُمسح
   * مفاتيحه الأخرى عند فتح صفحات العودة فانقطاع جديد يعرض بطاقاته من
   * جديد، وانتهاء الجلسة يمحوها كلياً — بنمط علامة مشاهدات الجلسة نفسه
   * (R11-W1A-NF-001) وبلا تصدير للبيان أبداً؛ فشل التخزين مغلق بصمت
   * (تعود الإجابات لحالة المكوّن كما اليوم). */
  {
    file: path.join(CLIENT_SRC, "application", "manage", "returnFlow", "returnFlowAnswers.ts"),
    reason:
      "إجابات بطاقات العودة بعد الانقطاع في الجلسة — #31 من أمر المرحلة 2-ج (أمر المالك 26/12/2026، DOC-051)",
  },
  /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282، البند 4، نفس-الـPR): المدخل
   * المسجل — علامة إغلاق رسالة المستخدمين على هذا الجهاز (قيمتها نص الرسالة
   * المُغلقة، فلا تعود الرسالة على الجهاز نفسه إلا إذا تغيّر نصها). مفتاح
   * واحد في localStorage بلا أي بيانات شخصية أو مالية، عبر خدمة Application
   * وحدها (الصفحات لا تلمس التخزين)؛ مسجل في persistent-entity-touchpoints
   * (localOnlyRecords: micro.announcement.dismissed) مع اختبار المهايئ. فشل
   * التخزين مفتوح: تظهر الرسالة ولا يُفقد شيء. */
  {
    file: path.join(CLIENT_SRC, "application", "controlCenter", "announcementDismissal.ts"),
    reason: "علامة إغلاق رسالة المستخدمين على الجهاز — مركز التحكم البند 4 (أمر 2/1/2027، DOC-084)",
  },
];

function listClientSourceFiles(repoRoot) {
  const out = [];
  const dir = path.join(repoRoot, CLIENT_SRC);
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

/** جذر سلسلة الوصول الخاص: `a.b.c` → معرّف `a` (أو null). */
function receiverRoot(expr) {
  let current = expr;
  while (ts.isPropertyAccessExpression(current)) current = current.expression;
  return ts.isIdentifier(current) ? current.text : null;
}

/** هل المعرّف في موقع اسم-خاصية (تعريف عضو/توقيع) لا قراءة قيمة؟ */
function isTypeMemberName(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isPropertySignature(parent) || ts.isMethodSignature(parent)) return parent.name === node;
  if (ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) return parent.name === node;
  return false;
}

/** كشف كل مواضع لمس تخزين المتصفح داخل ملف واحد (AST). */
export function webStorageAccessSites(fileName, content) {
  const sf = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true);
  const sites = [];
  const record = (node, kind) =>
    sites.push({
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      kind,
      text: node.getText(sf).slice(0, 100),
    });
  const visit = node => {
    if (ts.isPropertyAccessExpression(node)) {
      if (WEB_STORAGE_KEYS.has(node.name.text)) {
        const root = receiverRoot(node.expression);
        if (root !== null && GLOBAL_RECEIVERS.has(root)) record(node, `global-receiver property access`);
      }
    } else if (ts.isElementAccessExpression(node)) {
      if (ts.isStringLiteral(node.argumentExpression) && WEB_STORAGE_KEYS.has(node.argumentExpression.text)) {
        record(node, "computed literal access");
      }
    } else if (ts.isIdentifier(node)) {
      if (!WEB_STORAGE_KEYS.has(node.text)) {
        /* fallthrough */
      } else {
        const parent = node.parent;
        if (!parent) {
          /* orphan — treat as reference */
        } else if (isTypeMemberName(node)) {
          /* تعريف عضو نوع — ليس وصولًا */
        } else if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
          /* اسم خاصية على مستقبِل غير معروف — يُفحص أعلاه عبر الجذر فقط */
        } else if (
          (ts.isBindingElement(parent) && parent.name === node && parent.propertyName === undefined) ||
          (ts.isBindingElement(parent) && parent.propertyName === node)
        ) {
          record(node, "object binding pattern");
        } else if (
          (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent)) &&
          (parent.name === node || parent.propertyName === node)
        ) {
          record(node, "import/export binding");
        } else if (ts.isVariableDeclaration(parent) && parent.name === node) {
          /* تصريح متغير بهذا الاسم نفسه يظل مشبوهًا (تظليل) — يُسجل */
          record(node, "identifier declaration/alias");
        } else if (ts.isPropertyAssignment(parent) && parent.name === node) {
          /* مفتاح كائن حرفي بهذا الاسم (تشكيل كائن تخزين مزيف) — يُسجل */
          record(node, "object literal key");
        } else if (
          !(ts.isPropertyAccessExpression(parent) && parent.name === node) &&
          !ts.isQualifiedName(parent)
        ) {
          /* كل موقع مرجعي آخر: المستقبِل المجرد (sessionStorage.getItem) أو
           * القراءة المباشرة أو الوسيطة — يُسجل. موقع الاسم على مستقبِل غير
           * معروف يبقى لفحص الجذر أعلاه فقط. */
          record(node, "bare identifier reference");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return sites;
}

/** الفحص الكامل: يعيد الخروق والإحصاءات. */
export function checkDiagnosticsStorage(repoRoot) {
  const violations = [];
  const registered = new Map(REGISTERED_ENTRIES.map(e => [e.file, e.reason]));
  let scanned = 0;
  let accessSites = 0;
  for (const full of listClientSourceFiles(repoRoot)) {
    const rel = path.relative(repoRoot, full).split(path.sep).join("/");
    scanned += 1;
    const content = fs.readFileSync(full, "utf8");
    const sites = webStorageAccessSites(full, content);
    if (registered.has(rel)) {
      accessSites += sites.length;
      continue;
    }
    for (const site of sites) {
      violations.push({
        rule: "unregistered-web-storage-access",
        key: `${rel}:${site.line} — ${site.kind} (${site.text})`,
      });
    }
  }
  for (const entry of REGISTERED_ENTRIES) {
    if (!fs.existsSync(path.join(repoRoot, entry.file))) {
      violations.push({
        rule: "registered-entry-stale",
        key: entry.file,
      });
    }
  }
  /* فصل الحدود (قرار العقد): المهايئ المسجل لا يستورد من منفذ التخزين
   * المالية/المحلية أبدًا — التشخيص غير مالي ومحلي ومعزول عمدًا. */
  const adapterPath = path.join(repoRoot, REGISTERED_DIAGNOSTICS_ADAPTER);
  if (fs.existsSync(adapterPath)) {
    const adapterContent = fs.readFileSync(adapterPath, "utf8");
    if (/@\/storage\/local|\.\.\/local\b/.test(adapterContent)) {
      violations.push({
        rule: "diagnostics-adapter-routed-through-local-storage-port",
        key: REGISTERED_DIAGNOSTICS_ADAPTER,
      });
    }
  }
  return {
    ok: violations.length === 0,
    violations,
    stats: { scanned, registeredEntries: REGISTERED_ENTRIES.length, exemptedSites: accessSites },
  };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error("diagnostics-storage: USAGE: node scripts/check-diagnostics-storage.mjs [repoRoot]");
    process.exit(2);
  }
  const { ok, violations, stats } = checkDiagnosticsStorage(repoRoot);
  if (!ok) {
    console.error(`diagnostics-storage: FAIL — ${violations.length} خرقًا:`);
    for (const v of violations) console.error(`  [${v.rule}] ${v.key}`);
    process.exit(1);
  }
  console.log(
    `diagnostics-storage: PASS — ${stats.scanned} ملف إنتاج زُرع؛ صفر وصول غير مسجل لمفاتيح تخزين المتصفح؛ المواضع المسجلة بالضبط (${stats.registeredEntries}): مهايئ التشخيص (${REGISTERED_DIAGNOSTICS_ADAPTER} — R11-W1A-NF-001) ومهايئ طابور الانقطاع G-07 (OPS-014) وسجل عمليات البحث الأخيرة على الجهاز (الموجة 1 من سوق Micro — M-16، DOC-034)؛ الاستثناء التراثي للمسودات أُزيل بتقاعد ARCH-012 (2026-10-15)؛ ومهايئ التشخيص نظيف من منفذ التخزين المالية/المحلية (فصل الحدود سارٍ)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
