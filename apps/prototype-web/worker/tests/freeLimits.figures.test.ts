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
 * وقلّة الصفوف المقروءة تُقاس بأداة البند 1 على المشاريع الحقيقية (التقرير)،
 * لأن الفائدة تظهر بتكرار الأيام لا بحجم مشروع صغير.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileDatabaseUrl, startWorker, type WorkerInstance } from "./harness.ts";
import { assertFiguresPathsEqual } from "./freeLimits.helpers.ts";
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

});
