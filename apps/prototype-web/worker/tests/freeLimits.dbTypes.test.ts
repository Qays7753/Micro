/**
 * أمر «حدود الخطة المجانية» (البند 3): ما يستعمله كل طلب ولا يحتاجه.
 *
 * العامل يفتح اتصال PostgreSQL جديداً لكل طلب (قيد workerd)، وكان postgres.js
 * يجلب مع كل اتصال كل أنواع المصفوفات من pg_type — استعلام إضافي ونحو 380
 * صفاً لا يقرأها أحد — فيدفع كل طلب يلامس القاعدة ثمنها معالجًا وصفوفًا.
 *
 * الاختباران:
 *  1. GET /api/health يستعمل استعلاماً واحداً ويعيد صفًا واحدًا (SELECT 1 فقط).
 *  2. أعمدة المصفوفات في مخطط مايكرو (INT[] وTEXT[]) تُفسَّر تمامًا كما كانت
 *     تُفسَّر قبل التعطيل — القيم المتوقعة هنا هي ناتج postgres.js نفسه قبل
 *     التغيير (محفوظة حرفيًا)، فلا يتغير جواب السوق ولا أي عميل.
 *  3. حراسة المخطط: لا نوع مصفوفة في الترحيلات إلا النوعان المغطيان.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dbOf, endDb } from "../db/db.ts";
import { apiGet, fileDatabaseUrl } from "./harness.ts";
import { startCountedWorker, type CountedWorker } from "./freeLimits.helpers.ts";

const workerRoot = path.join(import.meta.dirname, "..");

describe("free-limits: no per-request pg_type fetch", () => {
  let counted: CountedWorker;

  beforeAll(async () => {
    counted = await startCountedWorker();
  });

  afterAll(async () => {
    await counted.close();
  });

  it("GET /api/health runs exactly one query returning one row", async () => {
    const { queries, rows, result } = await counted.count(() => apiGet(counted.worker, null, "/api/health"));
    expect(result.status).toBe(200);
    // Before: 2 queries (the pg_type array-type fetch + SELECT 1), 381 rows.
    expect(queries).toBe(1);
    expect(rows).toBe(1);
  });

  it("INT[] and TEXT[] columns parse exactly as postgres.js parsed them before", async () => {
    const connectionString = process.env.MICRO_TEST_PG_CONNECTION;
    if (connectionString === undefined) throw new Error("MICRO_TEST_PG_CONNECTION is not set");
    const db = dbOf({ DB: { connectionString } });
    try {
      const { results } = await db
        .prepare(
          "SELECT array[1,2,3]::int[] AS a, array['x,y', E'p\"q', NULL]::text[] AS b, '{}'::int[] AS c, " +
            "'{{1,2},{3,4}}'::int[] AS d, NULL::int[] AS e, array[NULL]::int[] AS f, " +
            "array[E'a\\\\b', 'c d']::text[] AS g, array[2,1]::int[] AS h",
        )
        .all<Record<string, unknown>>();
      const row = results[0]!;
      /* القيم المتوقعة = ناتج postgres.js قبل التغيير (نفس الاستعلام على
       * قاعدة الاختبار): a=[1,2,3]، b=["x,y","p\"q","NULL"]، c=[]،
       * d=[[1,2],[3,4]]، e=null، f=[NaN] (العنصر NULL في مصفوفة أعداد يصير
       * NaN بعدد postgres.js +x كما كان)، g=["a\\b","c d"]، h=[2,1]. */
      expect(row.a).toEqual([1, 2, 3]);
      expect(row.b).toEqual(["x,y", 'p"q', "NULL"]);
      expect(row.c).toEqual([]);
      expect(row.d).toEqual([
        [1, 2],
        [3, 4],
      ]);
      expect(row.e).toBeNull();
      expect(Array.isArray(row.f)).toBe(true);
      expect((row.f as number[]).length).toBe(1);
      expect(Number.isNaN((row.f as number[])[0])).toBe(true);
      expect(row.g).toEqual(["a\\b", "c d"]);
      expect(row.h).toEqual([2, 1]);
    } finally {
      await endDb(db);
    }
  });

  it("array parameters (ANY($n)) serialize as PostgreSQL array literals", async () => {
    // The same shape as correct.ts / saleDraftRead.ts: `id = ANY(${ids})`
    // with a one-element JS array — postgres.js serialized it through the
    // array types it used to fetch; the explicit serializers keep that.
    const db = dbOf({ DB: { connectionString: await fileDatabaseUrl() } });
    const sql = (db as unknown as { sqlClient: () => import("postgres").Sql }).sqlClient();
    try {
      const rows = await sql`
        SELECT ${[crypto.randomUUID()]}::uuid[] AS one,
               ${["a,b", 'c"d', null]}::text[] AS texts,
               ${[1, 2]}::int[] AS ints,
               ${[]}::int[] AS empty,
               (SELECT count(*)::int AS n FROM operation WHERE id = ANY(${[crypto.randomUUID()]})) AS none`;
      expect(rows[0]!.one).toHaveLength(1);
      expect(rows[0]!.texts).toEqual(["a,b", 'c"d', "NULL"]);
      expect(rows[0]!.ints).toEqual([1, 2]);
      expect(rows[0]!.empty).toEqual([]);
      expect(rows[0]!.none).toBe(0);
    } finally {
      await endDb(db);
    }
  });

  it("the schema uses only the two covered array types (INT[] and TEXT[])", () => {
    const dir = path.join(workerRoot, "db", "migrations-pg");
    const used = new Set<string>();
    for (const file of readdirSync(dir).filter(name => name.endsWith(".sql"))) {
      const text = readFileSync(path.join(dir, file), "utf8");
      for (const line of text.split("\n")) {
        if (line.trimStart().startsWith("--")) continue;
        const match = /\b(INT|INTEGER|TEXT|BIGINT|VARCHAR|NUMERIC|JSONB|BOOLEAN|SMALLINT)\[\]/.exec(line);
        if (match !== null) used.add(match[1]!);
      }
    }
    expect([...used].sort()).toEqual(["INT", "TEXT"]);
  });
});
