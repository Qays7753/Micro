#!/usr/bin/env node
/**
 * R11 W4-0 (موجة المتابعة 2026-10-15 — OD-A11Y الخيار B): حارس نماذج
 * التفاعل — يفرض تصنيف كل سطح حواري في كود العميل قبل تغييره وبعده.
 *
 * يمسح AST لكل ملفات إنتاج العميل بحثًا عن أسطح الحوار المعلنة:
 * role="dialog" / role="alertdialog" / aria-modal — وكل سطح يجب أن يكون في
 * السجل المصنف CLASSIFIED_DIALOG_SURFACES (الملف + الدور + aria-modal +
 * نموذج التفاعل + صنف عقد التركيز). أي سطح حواري جديد غير مصنف يُرفض
 * حتى يصنف في نفس الـPR؛ وأي صف مسجل يغادر الشجرة أو تغير تصريحه
 * (الدور أو aria-modal) يُرفض (تغيير التصريح تعديل مقصود يحدّث السجل
 * بنفس الـPR بتوثيق).
 *
 * التصنيف المعتمد (W4-0 — قبل أي تغيير D-14/D-13):
 *  - TRUE_MODAL: القفل والبوابات الأمنية وحوار عدم الحفظ — عقد التركيز
 *    الكامل ساري (غطاء + احتواء + استعادة)؛ فخ التركيز قانوني هنا فقط.
 *  - NON_MODAL: أوراق/ألواح معلنة aria-modal="false" أو بلا تصريح —
 *    لا فخ تركيز إطلاقًا (قرار OD-A11Y الصريح).
 *  - NESTED_CONFIRM: تأكيد داخل سطح قائم — غير تطبيقي-المودال.
 *
 * الاستخدام: node scripts/check-a11y-dialog-surfaces.mjs [repoRoot].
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
const SOURCE_EXT = new Set([".ts", ".tsx"]);

/** السجل المصنف — كل سطح حواري معلن في كود الإنتاج يجب أن يكون هنا. */
export /* EX-D21 (Phase B — 2026-11-14): أُزيل بند AppHeader.tsx من السجل — لوحة
 * «قريبًا» أُزيلت مع تحول «اسأل Micro» إلى مدخل حقيقي إلى /ask؛ لا حوار
 * في AppHeader بعد الآن (السجل للأسطح المعلنة فقط — قاعدة الحارس نفسها). */
const CLASSIFIED_DIALOG_SURFACES = [
  /* الموجة 3 (سوق Micro — أمر docs/market/orders/wave-3.md الخطوة 2،
   * نفس-الـPR): معرض ملء الشاشة M-10 (GalleryViewer) — سطح حوار تطبيقي-
   * المودال مصنف في الـPR نفسه الذي أدخله (قاعدة الحارس): role="dialog"
   * وaria-modal مصرحان في المصدر، الإغلاق بزر «✕» ورجوع النظام (يستهلك
   * أثر تاريخ واحداً — نمط MarketSheet)، والتركيز على زر الإغلاق أول عنصر
   * قابل للتركيز في DOM، والسحب الأفقي مغناطيسي بين الصور. */
  {
    file: "components/market/GalleryViewer.tsx",
    role: "dialog",
    ariaModal: true,
    model: "TRUE_MODAL",
    focusContract:
      "close button first focusable + system-back consumes one history entry (MarketSheet pattern) + horizontal snap swipe; no programmatic trap (OD-A11Y scope: focus-in on open is the browser default for the first element)",
  },
  /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): حُذفت خمسة أسطح من الشجرة مع
   * ملفاتها في موجة حذف الإدارة القديمة (لوحة «وظائف المالية» FinanceFunctionsBoard،
   * ولوحات الرئيسية Home، وورقة الإجراءات السريعة QuickActionSheet، وأقسام
   * تفاصيل المصروف الدوري RecurringExpenseDetail بعد أن صارت regions، ولوحة
   * حالة دفع المصروف في Finance) — إزالتها من السجل المصنف نتيجة موثقة
   * لجرد الحذف لا تخفيفًا للحارس؛ الأسطح الحية كلها ما زالت مصنفة ومفحوصة
   * كما هي، وأي سطح حواري جديد يُرفض حتى يصنف في نفس الـPR (القاعة قائمة). */
  /* S02-B (SH-04 — UNIT-042، إلغاء المالك 2026-10-24): أسطح القفل الثلاثة
   * (AppLockGate وDataActionPinGate وprotectionBlocked في الإعدادات) حُذفت
   * مع مكوّناتها — لا غطاء قفل ولا بوابة رمز بعد اليوم؛ إزالتها من السجل
   * المصنف نتيجة موثقة للإلغاء المعتمد لا تخفيفًا للحارس (الأسطح الحية
   * كلها ما زالت مصنفة ومفحوصة كما هي). */
  {
    /* أمر ما قبل الإطلاق 6.7 (SYS-50، نفس-الـPR 23/12/2026): أوراق التوصيل
     * تصرح بحوارها في السطح نفسه (D-002: لا نقل للمكتبة) — ورقتا G-08
     * في هذا الملف: الإنشاء (يغلق بـonClose) والقسم المفتوح (Esc يطرح
     * تأكيد الرفض الداخلي وحده — لا إجابة ضمنية). التركيز الأولي على
     * الورقة وعودة التركيز بعد الإغلاق؛ بلا فخ Tab (OD-A11Y). */
    file: "components/delivery/ProposalSheet.tsx",
    role: "dialog",
    ariaModal: true,
    model: "TRUE_MODAL",
    focusContract:
      "create sheet: initial focus on the sheet + Escape closes via onClose + focus return on unmount; open proposal section: Escape dismisses the inline reject confirmation only (no implicit answer); no Tab-cycle trap (OD-A11Y)",
  },
  {
    /* أمر ما قبل الإطلاق 6.7 (SYS-50، نفس-الـPR 23/12/2026): ورقة «بلّغ
     * الإدارة» G-06 المشتركة للطرفين — نفس عقد أوراق التوصيل. */
    file: "components/delivery/ExecutionSheetsShared.tsx",
    role: "dialog",
    ariaModal: true,
    model: "TRUE_MODAL",
    focusContract:
      "report sheet: initial focus on the sheet + Escape closes via onClose + focus return on unmount; no Tab-cycle trap (OD-A11Y)",
  },
  {
    file: "components/forms/UnsavedChangesGuard.tsx",
    role: "dialog",
    ariaModal: true,
    model: "TRUE_MODAL",
    focusContract: "conformant pre-existing — focus-in + Tab-cycle trap + Escape + restore",
  },
  /* إصلاح الإنتاج 2026-12-01 (قرار المالك — إزالة شاشة /setup): حُذف سطح
   * حوار «معلومات الإعداد» (SetupInfoDialog داخل pages/Setup.tsx) مع
   * الملف كله — إزالته من السجل نتيجة موثقة للحذف المعتمد لا تخفيفًا
   * للحارس (نمط موجة M6.1 نفسها)؛ الأسطح الحية كلها ما زالت مصنفة
   * ومفحوصة، وأي سطح حواري جديد يُرفض حتى يصنف في نفس الـPR. */
  {
    /* الاستكمال المستمر (DOC-041/WS-251 — أمر المالك 7593b9c4 §4 G01، 2026-11-22):
     * صناديق تأكيد إزالة الدور/إلغاء المسودة داخل قسم «أدوارك» في الملف — أربعة
     * أسطح inline بنمط micro-confirm-box القائم: role="alertdialog" مصرحة بلا
     * aria-modal (تأكيد داخل سطح قائم — غير تطبيقي-المودال)، أزرار تراجع/تنفيذ
     * متاحة دائمًا، ولا فخ تركيز بقرار OD-A11Y لغير المودال؛ مصنفة بنفس الـPR
     * الذي أدخلها (قاعدة الحارس). */
    file: "components/profile/RolesSection.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — صناديق تأكيد inline داخل قسم الأدوار (نمط QuickActionSheet)؛ غير تطبيقي-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    /* 4j (Launch requirement - account deletion, same-PR 08/12/2026): confirmation box
     * for account deletion inside the Account section of the Profile — a single inline surface
     * with the same existing micro-confirm-box pattern: role="alertdialog" declared
     * without aria-modal (confirmation inside an existing surface - non-application-modal),
     * always-available rollback/execute buttons and the typed phrase gates the destructive
     * one, and no focus trap per the OD-A11Y decision for non-modals; classified in the
     * same PR that introduced it (guard rule). */
    file: "components/profile/DeleteAccountSection.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design - inline account-deletion confirmation box (micro-confirm-box pattern); non-application-modal so no aria-modal and no focus trap (OD-A11Y)",
  },
  /* لوحة الإدارة — الخطوة 4 (أ.13، نفس-الـPR 12/12/2026): صفحتا نتائج بحث
   * المشرف وطلب الإلغاء الإداري للحجز غادرتا الشجرة مع استبدال لوحة /admin
   * القديمة بـ«بانتظارك» — البحث والإيقاف والإلغاء يعودان في البحث وصفحة
   * الشخص (أ.6، الخطوة 5)؛ صفّا الجرد أُزيلا في نفس الـPR (قاعدة الحارس). */
  /* ديليفري v2 — الجزء 3أ من خطة التسليم (نفس-الـPR 06/12/2026): أوراق
   * تأكيد وأوراق شكل مصغرة داخل أسطح ديليفري v2 (micro-dl-sheet) — أوراق
   * inline غير تطبيقية-المودال بنمط micro-confirm-box القائم (RolesSection):
   * role="alertdialog" مصرحة بلا aria-modal، أزرار رجوع/تنفيذ متاحة دومًا،
   * وبلا فخ تركيز بقرار OD-A11Y لغير المودال. الشكل الكامل (aria-modal
   * وفخ التركيز وح38) مع خط مكتبة التصميم لاحقًا وفق §0.1 — المنطق
   * كامل الآن. مصنفة بنفس الـPR الذي أدخلها (قاعدة الحارس). */
  {
    file: "pages/delivery/DriverApplicationPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة خروج التقديم D-02 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)؛ الشكل مع مكتبة التصميم (§0.1)",
  },
  {
    file: "pages/delivery/DriverProfilePage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقتا إيقاف الاستقبال وتعديل المنطقة D-13 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/DriverPricesPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة إضافة سعر D-14 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/DriverRoutePage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة تأكيد حذف الخط D-15 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/AdminDriverReviewPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقتا قبول السائق ورفض التقديم A-03 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/AdminProfileChangePage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة رفض التعديل A-04 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/AdminDriverLogPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقتا التنبيه A-16 وإعادة التفعيل A-06 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/delivery/AdminSuspendDriverPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة تأكيد الإيقاف A-07 inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  } /* لوحة الإدارة — الخطوة 5 (أ.6، 12/12/2026): ورقة سبب قرارات إيقاف صفحة الشخص
   * بنمط الورقات القائمة نفسه (تطابق بايت أوراق A-03/A-04/A-07)؛
   * صنّفت في نفس-الـPR الذي أدخلها (قاعدة الحارس). */,
  /* لوحة الإدارة — ثغورة الخطوة 5 (أ.6 — Q129، 12/12/2026): ورقة إلغاء
   * الحجز الجاري في عرض الحجز — نمط الأوراق القائمة نفسه؛ صنّفت في نفس-الـPR (قاعدة الحارس). */
  {
    file: "pages/admin/AdminBookingViewPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة إلغاء الحجز الجاري (أ.6 — ثغورة الخطوة 5) inline (نمط micro-confirm-box ونمط أوراق A-03/A-04/A-07 القائمة نفسه)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    file: "pages/admin/AdminPersonPage.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة سبب قرارات إيقاف صفحة الشخص أ.6 inline (نمط micro-confirm-box ونمط أوراق A-03/A-04/A-07 القائمة نفسه)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282، البند 1، نفس-الـPR): ورقة
     * «غيّر {الاسم}؟» لتأكيد تغيير إعداد داخل صفحة /admin/control — سطح
     * inline واحد بنمط micro-confirm-box القائم: role="alertdialog" مصرحة بلا
     * aria-modal، وزرا تراجع/تنفيذ متاحان دائمًا، ولا فخ تركيز بقرار OD-A11Y
     * لغير المودال. */
    file: "components/controlCenter/ControlSettingSheet.tsx",
    role: "alertdialog",
    ariaModal: null,
    model: "NESTED_CONFIRM",
    focusContract:
      "none by design — ورقة تأكيد تغيير إعداد مركز التحكم inline (نمط micro-confirm-box)؛ غير تطبيقية-المودال فلا aria-modal ولا فخ تركيز (OD-A11Y)",
  },
  {
    /* أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (DOC-072، نفس-الـPR):
       ورقة الرسالة المشتركة في مانج — تصرح بحوارها في السطح نفسها (role/aria-modal)
       فوق غطاء micro-dialog-overlay القائم؛ التركيز يدخلها عند الفتح وEscape يغلقها
       عبر onClose ويعود التركيز إلى الزر الذي فتحها (خطاف أوراق التوصيل القائم)؛
       بلا فخ Tab (OD-A11Y). لا إرسال تلقائي: إغلاقها يلغي تعديل النص. */
    file: "components/manage/MessageSheet.tsx",
    role: "dialog",
    ariaModal: true,
    model: "TRUE_MODAL",
    focusContract:
      "message sheet: initial focus on the sheet + Escape closes via onClose + focus return on unmount to the opener; no Tab-cycle trap (OD-A11Y)",
  },
];

function listClientProductionFiles(repoRoot) {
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

/** كل أسطح الحوار المعلنة في ملف واحد: مواضع role/aria-modal مع قيمها. */
export function declaredDialogSurfaces(fileName, content) {
  const sf = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true);
  const surfaces = [];
  const valueOf = attr =>
    ts.isStringLiteral(attr.initializer) ? attr.initializer.text : `<expr:${attr.initializer.getText(sf)}>`;
  const visit = node => {
    if (ts.isJsxAttribute(node)) {
      const name = node.name.text;
      if (
        name === "role" &&
        node.initializer &&
        (ts.isStringLiteral(node.initializer) || ts.isJsxExpression(node.initializer))
      ) {
        const value = ts.isStringLiteral(node.initializer)
          ? node.initializer.text
          : `<expr:${node.initializer.getText(sf)}>`;
        if (value === "dialog" || value === "alertdialog") {
          surfaces.push({
            line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            kind: "role",
            value,
          });
        }
      } else if (name === "aria-modal" && node.initializer) {
        surfaces.push({
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          kind: "aria-modal",
          value: valueOf(node),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return surfaces;
}

/** الفحص الكامل: يعيد الخروق والإحصاءات. */
export function checkA11yDialogSurfaces(repoRoot) {
  const violations = [];
  const registry = new Map(CLASSIFIED_DIALOG_SURFACES.map(s => [s.file, s]));
  const liveDialogFiles = new Set();
  let scanned = 0;
  for (const full of listClientProductionFiles(repoRoot)) {
    const rel = path.relative(path.join(repoRoot, CLIENT_SRC), full).split(path.sep).join("/");
    scanned += 1;
    const content = fs.readFileSync(full, "utf8");
    const surfaces = declaredDialogSurfaces(full, content);
    const dialogRoles = surfaces.filter(s => s.kind === "role");
    const ariaModals = surfaces.filter(s => s.kind === "aria-modal");
    if (dialogRoles.length > 0 || ariaModals.length > 0) {
      liveDialogFiles.add(rel);
      const classified = registry.get(rel);
      if (!classified) {
        violations.push({
          rule: "unclassified-dialog-surface",
          key: `${rel} — ${dialogRoles.map(s => `${s.kind}="${s.value}"@${s.line}`).join(", ") || "aria-modal only"}`,
        });
        continue;
      }
      for (const role of dialogRoles) {
        if (role.value !== classified.role) {
          violations.push({
            rule: "dialog-role-drift",
            key: `${rel}:${role.line} — role="${role.value}" لكن السجل يقول "${classified.role}" (تحديث مقصود؟ حدّث السجل بنفس الـPR بتوثيق)`,
          });
        }
      }
      const modalValues = ariaModals.map(s => s.value);
      const expectedModal = classified.ariaModal === null ? null : String(classified.ariaModal);
      for (const value of modalValues) {
        if (expectedModal === null) {
          violations.push({
            rule: "unexpected-aria-modal",
            key: `${rel} — aria-modal="${value}" لكن السجل لا يصرح بمودال (تحديث مقصود؟)`,
          });
        } else if (value !== expectedModal) {
          violations.push({
            rule: "aria-modal-drift",
            key: `${rel} — aria-modal="${value}" لكن السجل يقول "${expectedModal}"`,
          });
        }
      }
      if (classified.ariaModal !== null && modalValues.length === 0 && classified.role !== "region") {
        violations.push({
          rule: "missing-declared-aria-modal",
          key: `${rel} — السجل يصرح بـaria-modal=${expectedModal} ولا وجود للتصريح في الشجرة`,
        });
      }
    }
  }
  for (const classified of CLASSIFIED_DIALOG_SURFACES) {
    if (!fs.existsSync(path.join(repoRoot, CLIENT_SRC, classified.file))) {
      violations.push({ rule: "classified-file-stale", key: classified.file });
      continue;
    }
    if (!liveDialogFiles.has(classified.file) && classified.role !== "region") {
      /* ملف مسجل بلا أي دور حواري حي — تقادم تسجيل (استثناء region: الدور
       * الإقليمي لا يمر بفلتر الحوار أعلاه عمدًا؛ وجوده يثبته فحص الدور
       * المباشر أدناه). */
      violations.push({ rule: "classified-surface-stale", key: classified.file });
    }
  }
  /* D-13 (بعد التنفيذ): الأقسام الإقليمية داخل RecurringExpenseDetail يجب
   * أن تبقى regions لا dialogs — يفحص فقط بعد أن ينفذ D-13 (انقراض
   * INLINE_MISDECLARED من السجل). */
  const recurring = path.join(repoRoot, CLIENT_SRC, "pages/RecurringExpenseDetail.tsx");
  const stillMisdeclared = CLASSIFIED_DIALOG_SURFACES.some(
    s => s.file === "pages/RecurringExpenseDetail.tsx" && s.model === "INLINE_MISDECLARED",
  );
  if (!stillMisdeclared && fs.existsSync(recurring)) {
    const content = fs.readFileSync(recurring, "utf8");
    const regionCount = (content.match(/role="region"/g) ?? []).length;
    if (regionCount < 3) {
      violations.push({
        rule: "inline-region-regression",
        key: `pages/RecurringExpenseDetail.tsx — ${regionCount}/3 role="region" (ارتداد D-13؟)`,
      });
    }
    if (content.includes('role="dialog"')) {
      violations.push({
        rule: "inline-region-regression",
        key: 'pages/RecurringExpenseDetail.tsx — role="dialog" عاد بعد تصحيح D-13',
      });
    }
  }
  return {
    ok: violations.length === 0,
    violations,
    stats: { scanned, classified: CLASSIFIED_DIALOG_SURFACES.length, liveDialogFiles: liveDialogFiles.size },
  };
}

function main() {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : ROOT;
  if (!fs.existsSync(path.join(repoRoot, "package.json"))) {
    console.error("a11y-dialog-surfaces: USAGE: node scripts/check-a11y-dialog-surfaces.mjs [repoRoot]");
    process.exit(2);
  }
  const { ok, violations, stats } = checkA11yDialogSurfaces(repoRoot);
  if (!ok) {
    console.error(`a11y-dialog-surfaces: FAIL — ${violations.length} خرقًا:`);
    for (const v of violations) console.error(`  [${v.rule}] ${v.key}`);
    process.exit(1);
  }
  console.log(
    `a11y-dialog-surfaces: PASS — ${stats.scanned} ملف إنتاج زُرع؛ ${stats.classified} سطحًا حواريًا مصنفًا (${stats.liveDialogFiles} ملفًا يحمل تصريح حوار حيًا)؛ أي سطح حوار جديد يُرفض حتى يصنف في نفس الـPR (W4-0/OD-A11Y)؛ فخ التركيز قانوني للـTRUE_MODAL وحده`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
