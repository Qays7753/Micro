import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  CLASSIFIED_DIALOG_SURFACES,
  checkA11yDialogSurfaces,
  declaredDialogSurfaces,
} from "./check-a11y-dialog-surfaces.mjs";
import { ROOT } from "./check-runtime-cycles.mjs";

/* R11 W4-0 (موجة المتابعة 2026-10-15): اختبار حارس نماذج التفاعل نفسه —
 * يثبت أنه يمر على الشجرة الحية بالسجل المصنف، ويرفض سطحًا حواريًا جديدًا
 * غير مصنف، ويرفض انجراف الدور أو aria-modal عن السجل، ويرفض التسجيل
 * المتقادم، ويستخرج التصريحات من JSX كافة (نصية وتعبيرية). */

const CLIENT_SRC = path.join("apps", "prototype-web", "client", "src");

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a11y-dialog-guard-"));
  fs.mkdirSync(path.join(dir, CLIENT_SRC, "pages"), { recursive: true });
  return dir;
}

function writeClientFile(dir, rel, content) {
  const target = path.join(dir, CLIENT_SRC, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, "utf8");
}

function runCli(repoRoot) {
  return execFileSync(
    process.execPath,
    [path.join(ROOT, "scripts", "check-a11y-dialog-surfaces.mjs"), repoRoot],
    { encoding: "utf8" },
  );
}

describe("check-a11y-dialog-surfaces (R11 W4-0 interaction-model census guard)", () => {
  it("passes on the live repository tree with the classified registry", { timeout: 15_000 }, () => {
    const stdout = runCli(ROOT);
    expect(stdout).toContain("PASS");
    /* UNIT-001 (r11-unit001-20261018): حوار معلومات الإعداد في Setup صُنف في
     * نفس الـPR — السجل صار 8 أسطح (7 ملفات بتصريح حي).
     * S02-B (SH-04 — UNIT-042، إلغاء المالك 2026-10-24): أسطح القفل الثلاثة
     * (AppLockGate وDataActionPinGate وprotectionBlocked في الإعدادات) حُذفت
     * مع مكوّناتها — السجل صار 5 أسطح (4 ملفات بتصريح حي)؛ إعادة إرساء
     * موثقة نفس-الـPR (راجع تقرير S02).
     * S15 (DOC-024 / UNIT-013 — تنفيذ S15 بالأمر الموحد، نفس-الـPR): لوحة
     * «وظائف المالية» (FinanceFunctionsBoard — dialog غير مودال: focus-in
     * على زر الإغلاق + Escape + استعادة التركيز لزر الفتح عند onClose) —
     * السجل صار 6 أسطح (5 ملفات بتصريح حي)؛ تصنيف موثق نفس-الـPR. */
    /* S16 (UNIT-003): لوحات الرئيسية الأربع مصنفة — 6 -> 7 أسطح (ملف Home جديد في السجل).
     * F-002/UXR-03 (أمر W02 — نفس-الـPR، 2026-11-06): سؤال حالة دفع المصروف
     * في Finance.tsx (dialog غير مودال بنمط لوحات الرئيسية: focus-in +
     * Escape/إلغاء/خلفية + استعادة التركيز لمشغّله) — السجل صار 8 أسطح
     * (7 ملفات بتصريح حي)؛ تصنيف موثق نفس-الـPR. */
    /* EX-D21 (Phase B 2026-11-14): لوحة «قريبًا» في AppHeader أُزيلت مع تحول
     * «اسأل Micro» إلى مدخل حقيقي إلى /ask — السجل صار 7 أسطح (6 ملفات
     * بتصريح حي)؛ إزالة موثقة نفس-الـPR. */
    /* الاستكمال المستمر (DOC-041/WS-251 — أمر المالك 7593b9c4 §4 G01+G02،
     * نفس-الـPR 2026-11-22): +3 ملفات بتصريح حي — صناديق تأكيد الأدوار
     * (RolesSection.tsx) وتأكيد إيقاف الهوية في بحث المشرف (AdminUserSearch.tsx)
     * وتأكيد الإلغاء الإداري (AdminCancelBooking.tsx)، كلها alertdialog
     * غير مودال بنمط micro-confirm-box القائم؛ السجل صار 10 أسطح (9 ملفات
     * بتصريح حي)؛ تصنيف موثق نفس-الـPR (قاعدة الحارس). */
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): خمسة أسطح حُذفت مع ملفاتها
     * في موجة حذف الإدارة القديمة (FinanceFunctionsBoard وHome و
     * QuickActionSheet وRecurringExpenseDetail وFinance) — السجل صار 5
     * أسطح (5 ملفات بتصريح حي)؛ إزالة موثقة نفس-الـPR (راجع ملاحظة M6.1
     * في السجل داخل الحارس).
     * إصلاح الإنتاج 2026-12-01 (قرار المالك — إزالة شاشة /setup): حوار
     * «معلومات الإعداد» حُذف مع ملفه (pages/Setup.tsx) — السجل صار 4 أسطح
     * (4 ملفات بتصريح حي)؛ إزالة موثقة نفس-الـPR (راجع الملاحظة المؤرخة
     * في السجل داخل الحارس).
     * ديليفري v2 — الجزء 3أ من خطة التسليم (نفس-الـPR 06/12/2026):
     * +8 أوراق تأكيد ديليفري (D-02/D-13/D-14/D-15 وA-03/A-04/A-06/A-07)
     * كلها بنموذج NESTED_CONFIRM الموثق — السجل صار 12 سطحًا (12 ملفًا
     * بتصريح حي)؛ تصنيف موثق نفس-الـPR وفق بروتوكول الحارس.
     * ديليفري v2 — الجزء 4ج من خطة التسليم (نفس-الـPR 08/12/2026):
     * +1 حوار تأكيد «حذف الحساب» في components/profile/DeleteAccountSection.tsx
     * بنموذج NESTED_CONFIRM الموثق (كلمة «حذف حسابي» الحرفية والتصدير
     * قبل الحذف) — السجل صار 11 سطحًا (11 ملفًا بتصريح حي)؛ تصنيف (نفس-الـPR 12/12/2026): صفحتا بحث المشرف
     * وطلب الإلغاء الإداري غادرتا الشجرة مع استبدال لوحة /admin القديمة
     * بـ«بانتظارك» (تعودان في البحث وصفحة الشخص — أ.6/الخطوة 5) فصار
     * السجل 11 سطحًا؛ إزالة الصفين موثقة في نفس-الـPR (قاعدة الحارس).
     * موثق نفس-الـPR وفق بروتوكول الحارس. */
    expect(stdout).toMatch(
      /18 سطحًا حواريًا مصنفًا/ /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 17→18 — ورقة «غيّر {الاسم}؟» في مركز التحكم (components/controlCenter/ControlSettingSheet.tsx) سطح inline جديد بنمط micro-confirm-box، مصنفة في نفس الـPR. */ /* أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (DOC-072): 16→17 — ورقة الرسالة المشتركة components/manage/MessageSheet.tsx مصنفة بنفس الـPR. */ /* أمر ما قبل الإطلاق 6.7 (23/12/2026): 14→16 — ورقتا G-08 وورقة G-06 مصنفتان بنفس الـPR (SYS-50). */,
    ); /* ثغرة الخطوة 5 (نفس-الـPR 12/12/2026): 12→13 — ورقة إلغاء الحجز الجاري في عرض الحجز (أ.6/Q129) بنمط الأوراق القائمة. */ /* لوحة الإدارة — الخطوة 5 (نفس-الـPR 12/12/2026): 11→12 — ورقة سبب قرارات صفحة الشخص (أ.6) صنفت بنمط أوراق A-03/A-04/A-07 القائمة نفسها. */
    const { ok, stats } = checkA11yDialogSurfaces(ROOT);
    expect(ok).toBe(true);
    expect(stats.classified).toBe(
      18,
    ); /* مركز التحكم (أمر 2/1/2027 — DOC-084/WS-282): 17→18 — ورقة «غيّر {الاسم}؟» في مركز التحكم (ControlSettingSheet.tsx) سطح inline جديد بنمط micro-confirm-box، مصنفة في نفس الـPR. */ /* أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (DOC-072): 16→17 — ورقة الرسالة المشتركة components/manage/MessageSheet.tsx. */ /* أمر ما قبل الإطلاق 6.7 (23/12/2026): 14→16 — ورقتا G-08 وG-06 (SYS-50). */ /* الموجة 3 (سوق Micro — أمر wave-3.md الخطوة 2، نفس-الـPR 16/12/2026): 13→14 — معرض ملء الشاشة M-10 (GalleryViewer) بتصنيف الحارس نفسه. */ /* ثغرة الخطوة 5 (نفس-الـPR 12/12/2026): 12→13 — ورقة إلغاء الحجز الجاري في عرض الحجز. */ /* الخطوة 5 (نفس-الـPR 12/12/2026): 11→12 — ورقة سبب قرارات صفحة الشخص (أ.6) بنمط الأوراق القائمة. */ /* الخطوة 4 (نفس-الـPR 12/12/2026): 13→11 — صفحتا المشرف المحذوفتان مع استبدال لوحة /admin. */
  });

  it("extracts string and expression dialog declarations from JSX", () => {
    const surfaces = declaredDialogSurfaces(
      "probe.tsx",
      [
        "export function P({ label }) {",
        "  return (",
        '    <div role="dialog" aria-modal="true" aria-label={label}>x</div>',
        "  );",
        "}",
        "",
      ].join("\n"),
    );
    expect(surfaces).toHaveLength(2);
    expect(surfaces.find(s => s.kind === "role")?.value).toBe("dialog");
    expect(surfaces.find(s => s.kind === "aria-modal")?.value).toBe("true");
  });

  it("rejects a NEW unclassified dialog surface (must be classified in the same PR)", () => {
    const dir = tempRepo();
    writeClientFile(
      dir,
      "pages/Probe.tsx",
      'export const P = () => <div role="alertdialog" aria-modal="true">x</div>;\n',
    );
    const { ok, violations } = checkA11yDialogSurfaces(dir);
    expect(ok).toBe(false);
    expect(
      violations.some(v => v.rule === "unclassified-dialog-surface" && v.key.includes("pages/Probe.tsx")),
    ).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects role drift against the registry (intended change updates the registry in-PR)", () => {
    const dir = tempRepo();
    /* EX-D21 (Phase B): بند AppHeader غادر السجل مع إزالة لوحة «قريبًا» —
     * هدف اختبار انجراف الدور ينتقل لسطح حوار حي قائم (كان لوحة وظائف
     * المالية).
     * M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): FinanceFunctionsBoard حُذف
     * مع الإدارة القديمة — الهدف انتقل لحوار حي قائم (معلومات الإعداد).
     * إصلاح الإنتاج 2026-12-01 (إزالة شاشة /setup): حوار معلومات الإعداد
     * حُذف مع ملفه — الهدف ينتقل لسطح الحوار الحي القائم الوحيد
     * (UnsavedChangesGuard). */
    const target = CLASSIFIED_DIALOG_SURFACES.find(
      s => s.role === "dialog" && s.file.includes("UnsavedChangesGuard"),
    );
    writeClientFile(
      dir,
      target.file,
      'export const P = () => <div role="alertdialog" aria-modal="false">x</div>;\n',
    );
    const { ok, violations } = checkA11yDialogSurfaces(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.rule === "dialog-role-drift")).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects aria-modal drift against the registry", () => {
    const dir = tempRepo();
    /* M6.1 (المرحلة ٦ — جرد الحذف، 2026-11-28): QuickActionSheet حُذف مع
     * الإدارة القديمة — الهدف ينتقل لسطح alertdialog حي لا يصرح بمودال
     * (صناديق تأكيد الأدوار). */
    const target = CLASSIFIED_DIALOG_SURFACES.find(s => s.file.includes("RolesSection"));
    writeClientFile(
      dir,
      target.file,
      'export const P = () => <div role="alertdialog" aria-modal="true">x</div>;\n',
    );
    const { ok, violations } = checkA11yDialogSurfaces(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.rule === "unexpected-aria-modal")).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects a stale classified file (left the tree)", () => {
    const dir = tempRepo();
    writeClientFile(dir, "pages/Unrelated.tsx", "export const x = 1;\n");
    const { ok, violations } = checkA11yDialogSurfaces(dir);
    expect(ok).toBe(false);
    expect(violations.some(v => v.rule === "classified-file-stale")).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("the region-regression probe activates only after D-13 executes (INLINE_MISDECLARED retires)", () => {
    /* اليوم السجل يحمل INLINE_MISDECLARED فلا يعمل مسبار الارتداد؛ بعد D-13
     * يتقاعد الصنف ويعمل المسبار — تثبيت الصلة السببية نفسها. */
    const hasMisdeclared = CLASSIFIED_DIALOG_SURFACES.some(s => s.model === "INLINE_MISDECLARED");
    const dir = tempRepo();
    writeClientFile(dir, "pages/RecurringExpenseDetail.tsx", 'export const x = <div role="dialog" />;\n');
    const { violations } = checkA11yDialogSurfaces(dir);
    if (hasMisdeclared) {
      expect(violations.some(v => v.rule === "inline-region-regression")).toBe(false);
    } else {
      expect(violations.some(v => v.rule === "inline-region-regression")).toBe(true);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
