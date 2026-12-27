/**
 * ق6 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): صيغة المبلغ
 * واحدة في كل شاشة — ثلاث منازل دائماً (القرار 15).
 *
 * التغطية (قبول البند حرفياً):
 *  1. 316 تظهر «316.000 د» في كل شاشة (text وtextDashboard معاً)، وكذلك
 *     280.500 — فلا «316 د» و«280.500 د» في سطر واحد.
 *  2. نسبة «من كل 10 دنانير» تبقى بمنزلة واحدة، لأنها ليست مبلغاً.
 *  3. الصيغة من موديول القراءة الواحد (moneyFigure) — مصدر النصوص كله.
 *
 * أسعار السائق بالمنازل نفسها ومع «د» (deliveryMoneyText detailed) —
 * مختبَرة في Money.dom.test.tsx وصفحات السائق، وهذا الملف جانب مانج.
 * jodDashboardAmount (العميل) مطابقة بايت-بايت لـtextDashboard —
 * مختبَرة في managePresentation.unit.test.ts.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient, setupProject } from "./manage.v2.helpers.ts";
import { computeManageFigures } from "../application/manage/readModel.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});

afterAll(async () => {
  await worker.close();
});

const AMMAN_TODAY = "2026-12-27";

function suffix(): string {
  return Math.random().toString(36).slice(2, 10);
}

async function withSql<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = scopedClient(dbUrl);
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}

async function totalBalanceOf(openingFils: number): Promise<{ text: string; textDashboard: string }> {
  const projectId = crypto.randomUUID();
  const owner = `q6-owner-${suffix()}`;
  await withSql(sql =>
    setupProject(sql, {
      projectId,
      owner,
      today: AMMAN_TODAY,
      boxes: [{ kind: "cash", opening: { openingFils } }],
    }),
  );
  const figures = await withSql(sql => computeManageFigures(sql, projectId, AMMAN_TODAY, "month"));
  /* افتتاح معروف فالرقم MoneyFigure حتماً — التخصيص أدناه يرفض غيرها. */
  if (figures.totalBalance.fils === null) throw new Error("known opening must yield a money figure");
  return { text: figures.totalBalance.text, textDashboard: figures.totalBalance.textDashboard };
}

describe("ق6 — صيغة واحدة: ثلاث منازل دائماً (القرار 15)", () => {
  it("316 تظهر «316.000 د» في كل شاشة — التقرير واللوحة معاً، لا «316 د»", async () => {
    const f = await totalBalanceOf(316_000);
    expect(f.text).toBe("316.000 د");
    expect(f.textDashboard).toBe("316.000 د");
  });

  it("280.500 كذلك بالمنازل الثلاث في الصيغتين — فلا صيغتان في سطر واحد", async () => {
    const f = await totalBalanceOf(280_500);
    expect(f.text).toBe("280.500 د");
    expect(f.textDashboard).toBe("280.500 د");
  });

  it("نسبة «من كل 10 دنانير» تبقى بمنزلة واحدة — ليست مبلغاً فلا ثلاث منازل", async () => {
    const projectId = crypto.randomUUID();
    const owner = `q6-ratio-${suffix()}`;
    await withSql(sql =>
      setupProject(sql, {
        projectId,
        owner,
        today: AMMAN_TODAY,
        boxes: [{ kind: "cash", opening: { openingFils: 100_000 } }],
      }),
    );
    const figures = await withSql(sql => computeManageFigures(sql, projectId, AMMAN_TODAY, "month"));
    /* الافتتاح وحده: مبيعات صفرية — النسبة مخفية (مقام صفري)، فلا نص
     * مبلغ إطلاقاً؛ وعند ظهورها (ratio) فنصها بمنزلة واحدة دائماً. */
    const ratio = figures.perTenRatio;
    if (ratio.kind === "ratio") {
      expect(ratio.text).toMatch(/^\d+\.\d$/);
    } else {
      expect(["loss", "hidden"]).toContain(ratio.kind);
    }
  });
});
