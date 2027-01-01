/**
 * ح3 (أمر «شاشة اسأل مايكرو» 31/12/2026 — DOC-079/WS-277): السطر المهم من
 * الخادم الفعلي. طلبات البداية الستة في نداء واحد على مشروع الاختبار، ثم
 * يُصاغ السطر من صفوف الخادم نفسها — فتُثبت صيغة الصفوف (تسمية الموعد
 * وتاريخه ومبلغه) التي تفترضها الشاشة، لا أنبوبة اختبار.
 *
 * البذر (`ask.figures.seed.ts`، «اليوم» 2027-01-15): دين «خالد» 3.000 منذ
 * 20/10 ولم يُحصَّل (عمره 87 يوماً)؛ فأول أولوية لها نص دين قديم. وصفيقات
 * المواعيد تحمل اسم الموعد وتاريخ استحقاقه («مخبز الحكيم» 20/01).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { seedAskProject } from "./ask.figures.seed.js";
import { ASK_TODAY } from "./ask.figures.seedContext.ts";
import { ASK_REPORT_ROW_KEYS, type AskFigureAnswer } from "../../../../src/domain/ask/index.js";
import { importantLine, startRequests } from "../../client/src/application/ask/askStart.js";

let worker: WorkerInstance;
let dbUrl = "";

beforeAll(async () => {
  worker = await startWorker();
  dbUrl = await fileSqlUrl(worker);
});
afterAll(async () => {
  await worker.close();
});

describe("ح3 — السطر المهم من صفوف الخادم الفعلية", () => {
  it("نداء البداية يُقبل (6 طلبات)، وأولوياته من مفاتيح العقد، والسطر المهم يُصاغ من صفوف الخادم", async () => {
    const sub = `ask-screen-start-${Date.now()}`;
    const cookie = (await signInAs(worker, { sub, email: `${sub}@example.test` })).cookieHeader;
    const sql = scopedClient(dbUrl);
    try {
      const identity = await sql`SELECT id::text AS id FROM network_identity WHERE google_sub = ${sub}`;
      await seedAskProject(sql, { owner: String(identity[0]!.id) });
    } finally {
      await sql.end();
    }

    const requests = startRequests(ASK_TODAY);
    expect(requests).toHaveLength(6);
    const response = await apiPost(worker, cookie, "/api/ask/figures", { requests });
    expect(response.status).toBe(200);
    const { answers } = (await response.json()) as { answers: AskFigureAnswer[] };
    expect(answers).toHaveLength(6);
    for (const row of answers[0]!.rows) {
      expect(ASK_REPORT_ROW_KEYS.priorities).toContain(row.key);
    }

    /* صفوف المواعيد: تسميتها اسم الموعد وتاريخها يوم الاستحقاق؛ وصف الديون
     * القديمة: تسميته اسم الشخص وتاريخه أصل دينه. */
    expect(answers[0]!.rows.map(row => row.key)).toEqual([
      "receivable_old",
      "refund_due",
      "reconciliation_due",
      "products_without_cost",
    ]);
    expect(answers[2]!.rows[0]).toMatchObject({ label: "مخبز الحكيم", on: "2027-01-20" });
    expect(answers[4]!.rows[0]).toMatchObject({ label: "خالد", on: "2026-10-20" });

    /* نص القسم 8 «سطر مهم: دين قديم» بقالبه، وكل حقل من صف الخادم. */
    expect(importantLine(answers, ASK_TODAY)).toEqual({
      text: "على خالد 3.000 منذ شهران.",
      page: "/manage/balances?tab=to_me",
    });
  });
});
