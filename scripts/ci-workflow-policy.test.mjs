/**
 * الخطوة ٤ (برنامج تصحيح ما بعد المسح لPR #316 — 2026-10-06): تحقق ثابت
 * (static) من سياسة أحداث/فروع سير عمل CI — سلوك الأحداث المقصود يصبح
 * قابلًا للفحص بدل افتراضه.
 *
 * السلوك المقصود المثبت هنا (من بطاقة الخطوة ٤ + تصويب R4-A4 المؤرخ):
 *  1) pull_request بلا مرشح فروع → CI على كل PR (بوابة الدمج الإلزامية)؛
 *  2) الدفع إلى main يشغّل CI (تحقق ما بعد الدمج على main)؛
 *  3) الوسوم v* تشغّل الفحوص نفسها (سياسة المجموعة ٦ AR-01/AR-03/AR-10)؛
 *  4) تنفيذ يدوي (workflow_dispatch) متاح ولا يشغّل نفسه؛
 *  5) لا سير عمل موازٍ مكرر — قائمة ملفات workflows محصورة بالاسم
 *     حصرًا: ci.yml وحده يملك الفحوص (بوابة الدمج)، وhistory-secret-scan.yml
 *     (R11 W1b-5 / OD-SEC، قرار المالك A_PLUS_C — NON_BLOCKING_RECURRING)
 *     مسموح بالاسم لأنه ماسح تاريخ مجدول لا يعمل على PRs ولا الدفع
 *     أبدًا — مسنود أدناه بتثبيت آلي لأحداثه (لا pull_request/push).
 *
 * R4-A4 [تصويب مؤرخ 2026-10-08 — إغلاق R3-N5]: حُذف سطر فرع التنفيذ
 * المخصص المتقاعد refactoring/post-scan-structural-completion-20261005
 * بموجب قرار المالك المفوض في أمر R4 — الفرع غير موجود على origin فكان
 * المحفز لا يمكن أن يشتعل أبدًا؛ موجتا R2/R3 اتبعتا نمط PR-first ولم
 * تضيفا فروعهما. أي فرع تنفيذ مستقبلي يحتاج شهادة CI على رؤوسه قبل فتح
 * PR يضيف سطره المسمى حصرًا بقرار مالك موثق في نفس الـPR (لا توسيع
 * لـrefactoring/** ولا أنماط نجمة).
 * التحليل نصي مقصود (بدل تبعية YAML parser جديدة): الملف محروس
 * بهذا الاختبار نفسه — أي إعادة تشكيل للصيغة تكسر الاختبار فتُراجَع عمدًا.
 *
 * أمر دفعة السيرفر 30/12/2026 (س8 — تسريع فحص GitHub): أُعيد هيكل
 * سير العمل إلى وظائف متوازية (static + app-tests-1..3) ثم وظيفة تجميع
 * checks (الاسم لا يتغير — الدمج يعتمد عليها). التحديث هنا بلا أي إضعاف:
 * كل التثبيتات القديمة باقية (الصلاحيات قراءة فقط، الإجراءات بالبصمة
 * الكاملة، persist-credentials: false في كل checkout، fetch-depth كامل
 * للفحوص التي تحتاجه، node الدقيق) — وأُضيف تثبيت سلسلة pnpm check
 * كاملة (لا يُحذف فحص: كل أمر من سلسلة الفحص المحلية يبقى قائمًا في CI
 * — prototype:test انتقل حصرًا إلى الأجزاء الثلاثة) وتثبيت أن فشلًا
 * مزروعًا في أي وظيفة يجعل checks حمراء (يُثبت بتنفيذ سكربت التجميع
 * المستخرج من ملف الإعداد نفسه على نتائج مزروعة — لا بـcommit فاشل).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CI_PATH = path.join(REPO_ROOT, ".github", "workflows", "ci.yml");
const WORKFLOWS_DIR = path.join(REPO_ROOT, ".github", "workflows");

function readCi() {
  return fs.readFileSync(CI_PATH, "utf8");
}

describe("ci-workflow-policy (Step 4 — intended event/branch behavior)", () => {
  it("pull_request has no branch filter — CI runs for every PR (merge-gate evidence)", () => {
    const ci = readCi();
    expect(ci).toMatch(/^  pull_request:\s*$/m);
  });

  it("push triggers exactly main + v* tags — retired dedicated branch removed with its owner decision (R4-A4)", () => {
    const ci = readCi();
    const pushBlock = ci.split("on:")[1].split("permissions:")[0];
    expect(pushBlock).toContain("- main");
    /* لا توسيع لأنماط الفروع: أي نجم أو نمط مثل refactoring/** ممنوع. */
    expect(pushBlock).not.toMatch(/-\s+.*\*/);
    expect(pushBlock).toContain('tags: ["v*"]');
    /* الفرع المخصص المتقاعد لا يعود (قرار المالك R4-A4 — إغلاق R3-N5). */
    expect(pushBlock).not.toContain("post-scan-structural-completion-20261005");
  });

  it("manual execution is supported via workflow_dispatch", () => {
    const ci = readCi();
    expect(ci).toMatch(/^  workflow_dispatch:\s*$/m);
  });

  it("the workflows directory is exactly the two named files (single checks workflow + the OD-SEC scheduled history scanner)", () => {
    const files = fs.readdirSync(WORKFLOWS_DIR).filter(f => f.endsWith(".yml") || f.endsWith(".yaml"));
    /* R11 W1b-5: قائمة محصورة بالاسم — لا ملف ثالث يظهر بصمت؛ ci.yml
     * يبقى سير عمل الفحوص الوحيد، وhistory-secret-scan.yml هو ماسح
     * التاريخ المجدول المعتمد (A_PLUS_C) فقط. */
    expect(files.sort()).toEqual(["ci.yml", "history-secret-scan.yml"]);
  });

  it("history-secret-scan never triggers on PRs or pushes (OD-SEC A_PLUS_C non-blocking, machine-pinned)", () => {
    const scan = fs.readFileSync(path.join(WORKFLOWS_DIR, "history-secret-scan.yml"), "utf8");
    /* اقتطاع سطري المرساة (^…$m) — «cron:» و«runs-on:» يحتويان «on:»
     * حرفيًا كنص جزئي، فالاقتطاع البسيط على «on:» يقطع الكتلة مبكرًا. */
    const onBlock = scan.split(/^on:$/m)[1].split(/^permissions:$/m)[0];
    expect(onBlock).not.toMatch(/pull_request|push/);
    expect(onBlock).toContain("schedule:");
    expect(onBlock).toContain("workflow_dispatch:");
    /* نفس عقد least-privilege المفروض على ci.yml أعلاه ينطبق هنا. */
    expect(scan).toContain("persist-credentials: false");
    const permBlock = scan.split(/^permissions:$/m)[1].split(/^concurrency:$/m)[0];
    expect(permBlock).toContain("contents: read");
    expect(permBlock.match(/:\s*(write|admin)/g) ?? []).toEqual([]);
    /* ومرجع الـaction الوحيد مثبت بالبصمة الكاملة نفسها المعتمدة في ci.yml. */
    const uses = [...scan.matchAll(/uses:\s*(\S+)/g)].map(match => match[1]);
    expect(uses.length).toBeGreaterThanOrEqual(1);
    for (const ref of uses) {
      expect(ref, `المرجع ${ref} يجب أن يكون بصمة كاملة`).toMatch(/^[^@]+@[0-9a-f]{40}(#.*)?$/);
    }
  });

  it("the audit step calls the fixed, testable script (Step 2 wiring pin)", () => {
    const ci = readCi();
    expect(ci).toMatch(/run: bash scripts\/ci-audit-step\.sh/);
    /* النمط المعيب القديم لا يعود: حلقة inline تلقط الخرج بعد fi (بلا else). */
    expect(ci).not.toContain("for attempt in 1 2 3");
    expect(ci).not.toMatch(/fi\s*\n\s*code=\$\?/);
  });

  it("checkout keeps full history (PR whitespace check needs merge base)", () => {
    const ci = readCi();
    expect(ci).toContain("fetch-depth: 0");
  });

  /* R10-B5/F-025 (2026-10-13): تكلفة سلسلة التوريد — كلمات المرور الثابتة.
   * أي رجوع إلى وسم عائم أو اعتماد محفوظ يكسر هذه الاختبارات عمدًا. */
  it("every action use is SHA-pinned to a full 40-hex commit (no floating tags)", () => {
    const ci = readCi();
    const uses = [...ci.matchAll(/uses:\s*(\S+)/g)].map(match => match[1]);
    expect(uses.length).toBeGreaterThanOrEqual(4);
    for (const ref of uses) {
      expect(ref, `المرجع ${ref} يجب أن يكون بصمة كاملة`).toMatch(/^[^@]+@[0-9a-f]{40}(#.*)?$/);
    }
  });

  it("checkout does not persist credentials past the step (RV4-N10)", () => {
    const ci = readCi();
    const checkoutBlock = ci.split("- name: Checkout")[1].split("- name:")[0];
    expect(checkoutBlock).toContain("persist-credentials: false");
  });

  it("node-version is an exact pinned minor matching the anchored github-actions toolchain (v22.23.3)", () => {
    const ci = readCi();
    expect(ci).toMatch(/node-version:\s*22\.23\.3\s*$/m);
    /* لا رجوع إلى رقم رئيسي عائم — القياسات المرساة تعتمد الإصدار الدقيق. */
    expect(ci).not.toMatch(/node-version:\s*22\s*$/m);
  });

  it("workflow permissions stay least-privilege (contents and pull-requests read only)", () => {
    const ci = readCi();
    const permBlock = ci.split("permissions:")[1].split("concurrency:")[0];
    const scopes = [...permBlock.matchAll(/^\s{2}([a-z-]+):\s*(read|write|none|admin)\s*$/gm)].map(
      match => `${match[1]}: ${match[2]}`,
    );
    expect(scopes).toEqual(["contents: read", "pull-requests: read"]);
    expect(permBlock).not.toMatch(/read-all|write-all/);
    expect(permBlock.match(/:\s*(write|admin)/g) ?? []).toEqual([]);
  });

  it("only the PR-only Control validation step receives GH_TOKEN; the static verify step stays isolated", () => {
    const ci = readCi();
    const prStep =
      ci.split("- name: Verify Operations Control PR metadata (read-only)")[1]?.split(/\n      - name:/)[0] ??
      "";
    expect(prStep).not.toBe("");
    expect(prStep).toContain("if: github.event_name == 'pull_request'");
    expect(prStep).toContain("GH_TOKEN: ${{ github.token }}");
    expect(prStep).toContain("run: pnpm operations-control:check");
    expect(ci.match(/^\s*GH_TOKEN:\s*.*$/gm) ?? []).toHaveLength(1);

    const staticVerify =
      ci
        .split("- name: Verify domain and prototype (static checks and build)")[1]
        ?.split(/\n      - name:/)[0] ?? "";
    expect(staticVerify).not.toBe("");
    expect(staticVerify).not.toContain("GH_TOKEN");
  });
});

describe("س8 (أمر دفعة السيرفر 30/12/2026) — سلسلة pnpm check كاملة بلا حذف", () => {
  it("كل أمر في سلسلة pnpm check المحلية ما زال يعمل في CI؛ prototype:test وحده انتقل إلى الأجزاء الثلاثة", () => {
    const ci = readCi();
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    const chain = pkg.scripts.check
      .split("&&")
      .map(piece => piece.trim())
      .filter(piece => piece.length > 0);
    expect(chain.length).toBeGreaterThanOrEqual(10);
    const staticVerify =
      ci
        .split("- name: Verify domain and prototype (static checks and build)")[1]
        ?.split(/\n      - name:/)[0] ?? "";
    /* كل أمر من السلسلة (عدا prototype:test) يعمل حرفيًا في الخطوة
     * الساكنة — لا يُحذف فحص ولا يُبدَّل أمر بمرادف أضعف. */
    for (const command of chain) {
      if (command === "pnpm prototype:test") continue;
      expect(staticVerify, `الأمر «${command}» يجب أن يعمل في الخطوة الساكنة`).toContain(command);
    }
    /* والانتقال الوحيد: prototype:test خرج من الخطوة الساكنة… */
    expect(staticVerify).not.toContain("prototype:test");
    /* …إلى الأجزاء الثلاثة المتوازية (نفس أمر اختبار التطبيق الداخلي
     * مع تقسيم shard) — الاعتماد على أمر التطبيق نفسه لا أمر مرادف. */
    const appPkg = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, "apps", "prototype-web", "package.json"), "utf8"),
    );
    expect(appPkg.scripts.test).toBe("vitest run");
    for (let n = 1; n <= 3; n += 1) {
      const shardRun =
        ci.split(`- name: Run app tests (shard ${n} of 3)`)[1]?.split(/(?:\n  [a-z]|\n  checks)/)[0] ?? "";
      expect(shardRun, `الجزء ${n} يجب أن يشغّل vitest run --shard=${n}/3`).toContain(
        `vitest run --shard=${n}/3`,
      );
    }
  });
});

describe("س8 — وظيفة checks النهائية (الاسم الذي يعتمد عليه الدمج)", () => {
  it("الاسم checks باقٍ، وتعمل دائمًا (if: always()) وتحتاج الوظائف الأربع كلها", () => {
    const ci = readCi();
    expect(ci).toMatch(/^  checks:\s*$/m);
    const checksBlock = ci.split("  checks:")[1];
    expect(checksBlock).toContain("if: always()");
    expect(checksBlock).toMatch(/needs:\s*\[static, app-tests-1, app-tests-2, app-tests-3\]/);
  });

  it("لكل جزء قاعدة PostgreSQL خاصة به (ثلاث حاويات مثبتة بالبصمة) ومتغير الاتصال", () => {
    const ci = readCi();
    for (let n = 1; n <= 3; n += 1) {
      const job = ci.split(`  app-tests-${n}:`)[1].split(/\n  app-tests-|\n  checks:/)[0];
      expect(job, `الجزء ${n} يجب أن يملك حاوية postgres`).toMatch(/postgres:\s*$/m);
      expect(job).toContain(
        "postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328",
      );
      expect(job).toContain("MICRO_TEST_PG_CONNECTION: postgres://postgres@localhost:5432/postgres");
    }
    expect(ci.match(/MICRO_TEST_PG_CONNECTION:/g) ?? []).toHaveLength(3);
  });

  it("persist-credentials: false في كل checkout بلا استثناء (عدد الخطوات = عدد الأعلام)", () => {
    const ci = readCi();
    const checkouts = [...ci.matchAll(/uses: actions\/checkout@\S+/g)];
    const flags = ci.match(/^\s+persist-credentials: false\s*$/gm) ?? [];
    expect(checkouts.length).toBeGreaterThanOrEqual(4);
    expect(flags.length).toBe(checkouts.length);
  });

  it("لا مهلة وظيفة تتجاوز 45 دقيقة (لا تُرفع مهلة اختبار)", () => {
    const ci = readCi();
    const timeouts = [...ci.matchAll(/timeout-minutes:\s*(\d+)/g)].map(match => Number(match[1]));
    expect(timeouts.length).toBeGreaterThanOrEqual(4);
    for (const minutes of timeouts) {
      expect(minutes).toBeLessThanOrEqual(45);
    }
  });

  /* القبول حرفيًا: «فشل مزروع في جزء واحد يجعل checks أحمر (أثبته باختبار
   * على ملف الإعداد، لا بـcommit فاشل على الفرع)» — سكربت التجميع
   * المستخرج من ci.yml نفسها يُنفَّذ على نتائج مزروعة: فشل واحد أو إلغاء
   * أو تخطٍّ في أي وظيفة يجعله يخرج غير الصفر، وكل النجاح وحده يخرج صفرًا. */
  it("فشل مزروع في جزء واحد يجعل checks حمراء — سكربت التجميع نفسه يُنفَّذ على نتائج مزروعة", () => {
    const ci = readCi();
    const step = ci.split("- name: Require every CI job to have succeeded")[1] ?? "";
    expect(step).not.toBe("");
    /* استخراج سكربت التجميع من ملف الإعداد نفسه (run: |): أسطر الكتلة
     * كلها بمسافة البادئة نفسها (بادئة أول سطر غير فارغ بعدها) — أول
     * سطر يخالف البادئة ينهي الكتلة. */
    const runStart = step.indexOf("run: |");
    const rawLines = step.slice(runStart).split("\n").slice(1);
    const firstContent = rawLines.find(line => line.trim().length > 0);
    expect(firstContent).toBeDefined();
    const indent = firstContent.length - firstContent.trimStart().length;
    /* أسطر الكتلة كلها بادئتها ≥ بادئة الكتلة (الأسطر الداخلية أعمق
     * بمسافة إضافية) — أول سطر ببادئة أقل ينهي الكتلة (مفتاح YAML جديد). */
    const scriptLines = [];
    for (const raw of rawLines) {
      if (raw.trim().length === 0) {
        scriptLines.push("");
        continue;
      }
      if (raw.length - raw.trimStart().length < indent) break;
      scriptLines.push(raw.slice(indent));
    }
    while (scriptLines.length > 0 && scriptLines.at(-1) === "") scriptLines.pop();
    const script = scriptLines.join("\n");
    expect(script).toContain('"$result" != "success"');
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-checks-"));
    const scriptPath = path.join(tempDir, "aggregate.sh");
    fs.writeFileSync(scriptPath, script, "utf8");

    const runWith = results => {
      try {
        execFileSync("bash", [scriptPath], {
          env: { ...process.env, RESULTS: results },
          stdio: "pipe",
        });
        return 0;
      } catch (error) {
        const status = error && typeof error === "object" && "status" in error ? error.status : 1;
        return typeof status === "number" ? status : 1;
      }
    };

    /* كل النجاح — أخضر. */
    expect(runWith("success success success success")).toBe(0);
    /* فشل مزروع في جزء واحد — أحمر. */
    expect(runWith("failure success success success")).not.toBe(0);
    expect(runWith("success failure success success")).not.toBe(0);
    expect(runWith("success success failure success")).not.toBe(0);
    expect(runWith("success success success failure")).not.toBe(0);
    /* الملغاة والمتخطاة أيضاً تجعلها حمراء (نص الأمر: ومنها الملغاة والمتخطاة). */
    expect(runWith("cancelled success success success")).not.toBe(0);
    expect(runWith("skipped success success success")).not.toBe(0);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
