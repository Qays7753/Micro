/**
 * أمر «حدود الخطة المجانية» (البند 3): «قراءة كل التاريخ لإظهار مجموع واحد».
 *
 * كانت كل نقطة أرقام (الرئيسية، الأرقام، صفوف الطلبات، سجل الحركات،
 * تفاصيل عملية أو دين أو طلب، مواعيد الدفع، المطابقة…) تحمّل كل قيود
 * المشروع ثم تجمعها في JavaScript في كل طلب. صار مسار الأرقام يجمع في SQL
 * (GROUP BY) ويقرأ مجموعات لا قيودًا. يثبت هذا الاختبار أن الجواب نفسه
 * إلى آخر فلس على ثلاثة مشاريع (صغير ومتوسط وكبير) وكل فتراتها الأربع،
 * وأن الصفوف المقروءة قلّت فعلًا.
 *
 * الطريقان: الكامل (loadSnapshot + figuresOfSnapshot — يبقى ل«اسأل مايكرو»)
 * والمجمَّع (computeManageFiguresInRange). أرقام الصيغ نفسها يحرسها ما
 * كان قبل ذلك من اختبارات الأرقام المحسوبة يدويًا (manage.v2.figures…).
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileDatabaseUrl, startWorker, type WorkerInstance } from "./harness.ts";
import { assertFiguresPathsEqual } from "./freeLimits.helpers.ts";
import { loadSnapshot } from "../application/manage/readModel.js";
import { startCountingProxy } from "../../scripts/perf/countingProxy.mjs";
import { seedProject } from "../../scripts/perf/seedPerf.ts";

const SIZES = [
  { size: "small", target: 120 },
  { size: "medium", target: 260 },
  { size: "large", target: 520 },
] as const;
const TODAY = "2027-01-02";

describe("free-limits: figures computed from SQL aggregates equal the full-snapshot path", () => {
  let worker: WorkerInstance;
  let sql: postgres.Sql;
  const projects: Array<{ size: string; projectId: string }> = [];

  beforeAll(async () => {
    worker = await startWorker();
    const url = await fileDatabaseUrl();
    sql = postgres(url, { max: 1, onnotice: () => {} });
    for (const { size, target } of SIZES) {
      const projectId = crypto.randomUUID();
      await seedProject(sql, {
        projectId,
        owner: `free-limits-${size}`,
        size,
        today: TODAY,
        target,
      });
      projects.push({ size, projectId });
    }
  });

  afterAll(async () => {
    await sql.end();
    await worker.close();
  });

  for (const { size } of SIZES) {
    it(`identical figures on the ${size} project for the four periods`, async () => {
      const project = projects.find(p => p.size === size)!;
      expect(await assertFiguresPathsEqual(sql, project.projectId, TODAY)).toBe(4);
    });
  }

  it("the figures path reads a fraction of the rows the full snapshot reads", async () => {
    const project = projects.find(p => p.size === "large")!;
    const url = new URL(await fileDatabaseUrl());
    const proxy = await startCountingProxy({
      host: url.hostname,
      port: Number(url.port || 5432),
      database: url.pathname.slice(1),
      ...(url.username === "" ? {} : { user: decodeURIComponent(url.username) }),
      ...(url.password === "" ? {} : { password: decodeURIComponent(url.password) }),
    });
    const counted = postgres(proxy.connectionString, { max: 1, onnotice: () => {} });
    try {
      proxy.reset();
      await loadSnapshot(counted, project.projectId, TODAY);
      await new Promise(resolve => setTimeout(resolve, 5));
      const fullRows = proxy.totals().rows;
      proxy.reset();
      const { computeManageFigures } = await import("../application/manage/readModel.js");
      await computeManageFigures(counted, project.projectId, TODAY, "month");
      await new Promise(resolve => setTimeout(resolve, 5));
      const figuresRows = proxy.totals().rows;
      // Before the change both paths read the same rows (every posting).
      expect(fullRows).toBeGreaterThan(0);
      expect(figuresRows).toBeLessThan(fullRows / 2);
    } finally {
      await counted.end();
      await proxy.close();
    }
  });
});
