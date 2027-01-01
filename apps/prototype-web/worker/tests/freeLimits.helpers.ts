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
import { startCountingProxy, type CountingProxy } from "../../scripts/perf/countingProxy.mjs";
import { fileDatabaseUrl, startWorker, type WorkerInstance } from "./harness.ts";

export interface CountedWorker {
  worker: WorkerInstance;
  proxy: CountingProxy;
  /** يشغّل نداءً ويعدّ استعلاماته وصفوفه (تصفير قبل، قراءة بعد استقرار المقبس). */
  count<T>(fn: () => Promise<T>): Promise<{ queries: number; rows: number; result: T }>;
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
  return {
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
    async close() {
      await worker.close();
      await proxy.close();
    },
  };
}
