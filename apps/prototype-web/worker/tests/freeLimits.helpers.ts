/**
 * أمر «حدود الخطة المجانية» (البندان 1 و7): عامل حقيقي خلف وسيط العدّ.
 *
 * يبدأ العامل بالقاعدة المعزولة لهذا الملف (نمط harness.ts نفسه) لكن اتصال
 * `DB` يمرّ عبر وسيط بروتوكول PostgreSQL (scripts/perf/countingProxy.mjs)،
 * فيستطيع الاختبار أن يعدّ ما يمرّ فعلاً على السلك: رسائل الاستعلام
 * (Query/Bind) ورسائل الصفوف (DataRow). العدّ لا يعتمد على الوقت، فلا يسقط
 * عشوائيًا.
 *
 * NOT a test file: vitest runs `*.test.ts` only.
 */
import type postgres from "postgres";
import { startCountingProxy, type CountingProxy } from "../../scripts/perf/countingProxy.mjs";
import { fileDatabaseUrl, startWorker, type WorkerInstance } from "./harness.ts";
import {
  computeManageFiguresInRange,
  figuresOfSnapshot,
  loadSnapshot,
} from "../application/manage/readModel.js";
import { periodRangeOf } from "../../../../src/domain/manage/figures/index.js";

export interface CountedWorker {
  worker: WorkerInstance;
  proxy: CountingProxy;
  /** يشغّل نداءً ويعدّ استعلاماته وصفوفه (تصفير قبل، قراءة بعد استقرار المقبس). */
  count<T>(fn: () => Promise<T>): Promise<{ queries: number; rows: number; result: T }>;
  /**
   * العدد الثابت لنداء: أقل عدد استعلامات في ثلاث نداءات. حدّ المعدّل
   * ينظّف نوافذه القديمة باحتمال 2% بعد النداء وبلا انتظار (ratelimit.ts
   * «cleanupExpiredWindows») فيظهر استعلام إضافي في نداء عرضًا؛ الحارس
   * يعدّ الاستعلامات الثابتة لا هذا الاستعجال، فلا يسقط عشوائيًا، وكل
   * زيادة دائمة تظهر في النداءات الثلاثة كلها.
   */
  countSteady<T>(fn: () => Promise<T>): Promise<{ queries: number; rows: number; result: T }>;
  close(): Promise<void>;
}

export async function startCountedWorker(): Promise<CountedWorker> {
  const url = new URL(await fileDatabaseUrl());
  const proxy = await startCountingProxy({
    host: url.hostname,
    port: Number(url.port || 5432),
    database: url.pathname.slice(1),
    ...(url.username === "" ? {} : { user: decodeURIComponent(url.username) }),
    ...(url.password === "" ? {} : { password: decodeURIComponent(url.password) }),
  });
  const worker = await startWorker({ dbConnectionString: proxy.connectionString });
  const counted: CountedWorker = {
    worker,
    proxy,
    async count(fn) {
      proxy.reset();
      const result = await fn();
      // The request-scoped client closes its socket after the response is
      // produced; one macrotask is enough for the proxy to see the last frame.
      await new Promise(resolve => setTimeout(resolve, 5));
      const totals = proxy.totals();
      return { queries: totals.queries, rows: totals.rows, result };
    },
    async countSteady(fn) {
      const runs = [await counted.count(fn), await counted.count(fn), await counted.count(fn)];
      const lowest = runs.reduce((best, run) => (run.queries < best.queries ? run : best));
      return { queries: lowest.queries, rows: lowest.rows, result: lowest.result };
    },
    async close() {
      await worker.close();
      await proxy.close();
    },
  };
  return counted;
}

/**
 * أمر حدود الخطة المجانية (البند 3): إثبات تطابق طريقَي الأرقام — الطريق
 * الكامل (loadSnapshot: كل القيود محمّلة ثم figuresOfSnapshot — الطريق الذي
 * ما زال يخدم «اسأل مايكرو») والطريق المجمَّع في SQL (computeManageFiguresInRange)
 * — على مشروع واحد وكل الفترات الأربع، بالفلس. يعيد عدد المقارنات؛ ويرمي
 * عند أول اختلاف مع رقم الفلس مختلف.
 */
export async function assertFiguresPathsEqual(
  sql: postgres.Sql,
  projectId: string,
  today: string,
): Promise<number> {
  const full = await loadSnapshot(sql, projectId, today);
  let compared = 0;
  for (const kind of ["week", "month", "year", "since_start"] as const) {
    const range = periodRangeOf(kind, today);
    const oldPath = figuresOfSnapshot(full, today, range);
    const newPath = await computeManageFiguresInRange(sql, projectId, today, range);
    compared += 1;
    const before = JSON.stringify(oldPath);
    const after = JSON.stringify(newPath);
    if (before !== after) {
      const at = firstDifference(before, after);
      throw new Error(
        `figures differ for period ${kind} at char ${at.index}: ${before.slice(at.index, at.index + 80)} ≠ ${after.slice(at.index, at.index + 80)}`,
      );
    }
  }
  return compared;
}

function firstDifference(a: string, b: string): { index: number } {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if (a[index] !== b[index]) return { index };
  }
  return { index: length };
}
