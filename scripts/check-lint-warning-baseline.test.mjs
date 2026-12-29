/**
 * R11 W1A-1 / D-05: اختبارات نقطة استقصاء تحذيرات lint — حتمية بلا شبكة.
 *
 * المنهج: المقارن يُختبر اصطناعيًا (مصفوفات أعداد وقواعد تركيبية) فلا
 * تشغيل eslint حقيقي داخل الاختبارات (يعمل مرة واحدة في سلسلة guards
 * عبر pnpm check — وحدة القياس الحية هي تشغيل الحارس نفسه). تغطي:
 *  +1 و-1 برسالتين مميزتين، وتبديل توزيع القواعد عند ثبات المجموع،
 *  والتطابق التام يمر، وتحليل JSON (أخطاء/تحذيرات/تجميع قواعد)، وسلوك
 *  CLI على مسار غير مستودع (استخدام خاطئ = 2).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LINT_TARGETS,
  LINT_WARNING_BASELINE_BY_RULE,
  LINT_WARNING_BASELINE_TOTAL,
  lintWarningViolations,
  parseEslintJsonWarnings,
} from "./check-lint-warning-baseline.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url).replace(
  /check-lint-warning-baseline\.test\.mjs$/,
  "check-lint-warning-baseline.mjs",
);

const baselineMix = { ...LINT_WARNING_BASELINE_BY_RULE };

describe("lint warning tripwire comparator (synthetic drills — D-05 / OD-GUARD Option A)", () => {
  /* M6.1 (المرحلة ٦ — جرد الحذف): الأساس صفر بعد حذف حاملات التحذيرات —
   * التمارين التركيبية تمرر أساسًا افتراضيًا (2/قاعدة واحدة) لتبقى فروع
   * المقارن الثلاثة مغطاة كما كانت عند 35. */
  it("the baseline is exactly 5 = 2 max-lines-per-function + 3 complexity (29/12/2026 re-anchor — customer-debt-name)", () => {
    /* M6.1 (المرحلة ٦): كان الأساس صفراً بعد حذف حاملات التحذيرات.
     * إعادة إرساء 26/12/2026 (المرحلة 2-أ — أمر المالك DOC-049، بند #4):
     * التحذيران الجديدان في src/domain/manage/operations/correct.ts
     * (planCorrect ‏91 سطراً وrevisionEntries تعقيد 22) هما نمو إصلاح #4
     * نفسه — تحديث سطر التصحيح من subPlan.write داخل المعاملة بأمر
     * المالك الحرفي — فأُرسيا موثقين لا خُفضا بتفكيك منطق مالي محروس.
     * إعادة إرساء 27/12/2026 (المرحلة 2-ب — أمر المالك DOC-050، بند
     * #40): التحذير الثالث في src/domain/manage/operations/
     * priceCorrection.ts (buildCorrectedQ5 ‏62 سطراً) هو نمو حل M-27
     * المعتمد الذي يغلب نص البند نفسه — منطق مالي واحد متسلسل محروس
     * باختباراته الخضراء لا يُفكك لخفض عدّاد.
     * إعادة إرساء 27/12/2026 (المرحلة 2-ج — أمر المالك DOC-051): ثلاثة
     * تحذيرات complexity جديدة (سهم cancelOperation.ts:147 تعقيد 13 من
     * #11+#23، وloadOriginal في correct.ts تعقيد 15 وsubInputsOf تعقيد
     * 17 من #12 مع #5) — كلٌّ منها منطق مالي محروس باختباراته الخضراء
     * لا يُفكك لخفض عدّاد؛ فالأساس 6 = 4 complexity + 2 max-lines.
     * التوكيد هنا يثبت أن الأساس المسجل يطابق الإرساء المعتمد حرفياً. */
    expect(LINT_WARNING_BASELINE_TOTAL).toBe(5);
    expect(LINT_WARNING_BASELINE_BY_RULE).toEqual({ "max-lines-per-function": 2, complexity: 3 });
    /* إعادة إرساء 29/12/2026 (أمر المالك — customer-debt-name، DOC-061):
     * خفضٌ لا زيادة — تحذير سهم cancelOperation.ts:147 (تعقيد 13) زال
     * بتفكيك س5 نفسه إلى دوال صغيرة، وplanDeliver في deliver.ts (نمو س1/س3)
     * فُكِّك كذلك بلا أي تغيير سلوكي واختباراته خضراء؛ فالأساس 5 = 3
     * complexity + 2 max-lines. */
  });

  it("exact match passes (no violations)", () => {
    /* إعادة إرساء 26/12/2026: التمرين كان يركب الأساس الافتراضي حين كان
     * صفراً — صار صريحاً كبقية التمارين التركيبية فيغطي المقارن نفسه
     * أياً كان الأساس الحي المعتمد (لا تخفيف: التطابق التام بلا انتهاكات). */
    expect(lintWarningViolations(0, {}, 0, {})).toEqual([]);
  });

  it("+1 drill: increase fails with WARNING_COUNT_INCREASED and per-rule detail", () => {
    const violations = lintWarningViolations(3, { complexity: 3 }, 2, { complexity: 2 });
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("WARNING_COUNT_INCREASED");
    expect(violations[0].detail).toContain("3 > 2");
    expect(violations[0].detail).toContain("complexity=3");
  });

  it("-1 drill: decrease fails with the distinct WARNING_COUNT_DECREASED message (no banking)", () => {
    const violations = lintWarningViolations(1, { complexity: 1 }, 2, { complexity: 2 });
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("WARNING_COUNT_DECREASED");
    expect(violations[0].detail).toContain("1 < 2");
    expect(violations[0].detail).toContain("رصيد");
  });

  it("rule-mix drill: same total, different distribution fails with RULE_MIX_CHANGED", () => {
    const violations = lintWarningViolations(2, { "max-lines-per-function": 1, complexity: 1 }, 2, {
      "max-lines-per-function": 2,
    });
    expect(violations.length).toBeGreaterThanOrEqual(1);
    expect(violations.every(v => v.rule === "RULE_MIX_CHANGED")).toBe(true);
    expect(violations.some(v => v.detail.includes("max-lines-per-function"))).toBe(true);
    expect(violations.some(v => v.detail.includes("complexity"))).toBe(true);
  });

  it("a brand-new warning rule fails (unknown rule in the mix)", () => {
    const violations = lintWarningViolations(2, { "no-new-warnings": 1, complexity: 1 }, 2, {
      complexity: 2,
    });
    expect(violations.some(v => v.rule === "RULE_MIX_CHANGED" && v.detail.includes("no-new-warnings"))).toBe(
      true,
    );
  });

  it("increase outranks mix reporting: a higher total with a swapped mix reports INCREASED (single headline)", () => {
    const violations = lintWarningViolations(3, { "max-lines-per-function": 2, complexity: 1 }, 2, {
      "max-lines-per-function": 1,
      complexity: 1,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe("WARNING_COUNT_INCREASED");
  });

  it("eslint JSON parsing separates errors from warnings and aggregates by rule", () => {
    const json = JSON.stringify([
      {
        filePath: "/repo/src/a.ts",
        messages: [
          { severity: 1, ruleId: "complexity", line: 1 },
          { severity: 1, ruleId: "complexity", line: 2 },
          { severity: 2, ruleId: "no-unused-vars", line: 3 },
        ],
      },
      { filePath: "/repo/src/b.ts", messages: [{ severity: 1, ruleId: "no-explicit-any", line: 9 }] },
      { filePath: "/repo/src/clean.ts", messages: [] },
    ]);
    const parsed = parseEslintJsonWarnings(json);
    expect(parsed.warnings).toHaveLength(3);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.byRule).toEqual({ complexity: 2, "no-explicit-any": 1 });
  });

  it("the lint targets are exactly the pnpm lint targets", () => {
    expect(LINT_TARGETS).toEqual(["src", "tests", "apps/prototype-web/client/src", "tools"]);
  });

  it("CLI usage error exits 2 on a non-repo path", () => {
    const run = spawnSync("node", [SCRIPT_PATH, "/definitely-not-a-repo"], { encoding: "utf8" });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("USAGE");
  });
});
