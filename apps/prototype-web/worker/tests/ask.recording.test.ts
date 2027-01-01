/**
 * من الجملة إلى القيد (أمر «اسأل مايكرو» 31/12/2026، ف7): الجملة تُفهم، وتُخطَّط كتاباتها،
 * وتُحفظ بدوال الشاشات نفسها على خادم وقاعدة حقيقيين، ثم يُقرأ أثرها على الصناديق والذمم.
 * يمسك ما لا يمسكه اختبار المدخلات: حقلاً لا يقبله الخادم، أو قبضاً يُسجَّل ديناً.
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  understandMessage,
  type AskDraftCheck,
  type AskNamesResponse,
} from "../../../../src/domain/ask/index.js";
import { saveManageRecord } from "../../client/src/application/manage/api/index.js";
import { planDraftWrites, saveDraftWrites } from "../../client/src/application/ask/recording/index.js";
import { ammanDateString } from "../clock.ts";
import { apiGet, apiPost, signInAs, startWorker, type WorkerInstance } from "./harness.ts";
import { boxBalance, fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { seedAskProject, type AskSeed } from "./ask.figures.seed.js";

const net = vi.hoisted(() => ({
  fetch: null as null | ((path: string, body: unknown, key: string) => Promise<unknown>),
}));
vi.mock("@/application/network", () => ({
  apiFetch: (path: string, init: { body: string }, options: { idempotencyKey: string }) =>
    net.fetch!(path, JSON.parse(init.body), options.idempotencyKey),
  newIdempotencyKey: () => crypto.randomUUID(),
}));

let worker: WorkerInstance;
let sql: postgres.Sql;
let cookie = "";
let seed: AskSeed;
const today = ammanDateString(Date.now());
const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  worker = await startWorker();
  sql = scopedClient(await fileSqlUrl(worker));
  cookie = (await signInAs(worker, { sub: "ask-rec", email: "ask-rec@example.test" })).cookieHeader;
  const rows =
    (await sql`SELECT id::text AS id FROM network_identity WHERE google_sub = 'ask-rec'`) as Array<{
      id: string;
    }>;
  seed = await seedAskProject(sql, { owner: rows[0]!.id });
  net.fetch = async (path, body, key) => {
    const response = await apiPost(worker, cookie, path, body, { "idempotency-key": key });
    const json = (await response.json()) as Record<string, unknown>;
    if (!response.ok) throw new Error(`${path} ${response.status} ${JSON.stringify(json)}`);
    return json;
  };
});
afterAll(async () => {
  await sql.end();
  await worker.close();
});

let key = 0;
/** الجملة كاملة حتى الحفظ، كما ستفعل الشاشة بعد «تأكيد». */
async function record(text: string) {
  const names = (await (await apiGet(worker, cookie, "/api/ask/names")).json()) as AskNamesResponse;
  const got = understandMessage({ text, today, names, openDraft: null, lastAnswer: null });
  const draft = got.operations[0];
  if (!draft) throw new Error(`no draft: ${text}`);
  const checked = (await (
    await apiPost(worker, cookie, "/api/ask/draft-check", { operations: [draft] })
  ).json()) as { checks: AskDraftCheck[] };
  key += 1;
  const plan = planDraftWrites(draft, `t${key}`, { ...names, today }, checked.checks[0]?.dueSchedule ?? null);
  if ("blocked" in plan) throw new Error(`${text}: blocked ${plan.blocked}`);
  const saved = await saveDraftWrites(plan.writes, saveManageRecord);
  if (saved.failed) throw saved.failed.error;
  const again = await saveDraftWrites(plan.writes, saveManageRecord);
  expect(again.done.map(done => done.outcome.outcome)).toEqual(plan.writes.map(() => "replay"));
  return saved.done;
}

async function boxes() {
  return {
    cash: await boxBalance(sql, seed.projectId, "cash"),
    account: await boxBalance(sql, seed.projectId, "account"),
  };
}

/** أثر الجملة على الصندوقين. */
async function moved(text: string) {
  const before = await boxes();
  const done = await record(text);
  const after = await boxes();
  return { done, cash: after.cash - before.cash, account: after.account - before.account };
}

async function lastOperation() {
  const rows = await sql`
    SELECT kind, effective_on::text AS on FROM operation
    WHERE project_id = ${seed.projectId} ORDER BY created_at DESC LIMIT 1`;
  return rows[0];
}

describe("الجملة تُحفظ كما تحفظها شاشتها", () => {
  it("بيع كاش: يدخل الصندوق ولا يصير ديناً، والمفتاح نفسه لا يكرره", async () => {
    expect(await moved("بعت كيك شوكولاتة 15 كاش")).toMatchObject({ cash: 15_000, account: 0 });
    expect(await moved("بعت ب 20 للحساب")).toMatchObject({ cash: 0, account: 20_000 });
  });

  it("بيع بالدين أو بعضه: المقبوض وحده يدخل، والباقي على الاسم", async () => {
    expect(await moved("بعت كيك شوكولاتة لرنا 15 بالدين")).toMatchObject({ cash: 0, account: 0 });
    expect(await moved("بعت كيك شوكولاتة لرنا 15 ودفعت 5 كاش")).toMatchObject({ cash: 5_000 });
  });

  it("بيع أمس: يُسلَّم بتاريخ أمس", async () => {
    const { done } = await moved("بعت كيك شوكولاتة امبارح 12 كاش");
    const rows = await sql`SELECT effective_on::text AS on, amount_minor::int AS amount FROM operation
      WHERE kind = 'OP-DELIVER' AND sale_id = ${done[0]!.outcome.result.data!.saleId!}`;
    expect(rows).toEqual([{ on: yesterday, amount: 12_000 }]);
  });

  it("مصروف، وشراء بالدين، وتحويل أمس", async () => {
    expect(await moved("سجل مصروف كهربا 20 كاش")).toMatchObject({ cash: -20_000 });
    expect(await moved("اشتريت طحين 10 من مخبز الحكيم بالدين")).toMatchObject({ cash: 0, account: 0 });
    expect(await moved("حولت 10 من الكاش للحساب امبارح")).toMatchObject({ cash: -10_000, account: 10_000 });
    expect(await lastOperation()).toMatchObject({ kind: "OP-TRANSFER", on: yesterday });
  });

  it("تحصيل وسداد وسحب وإيداع", async () => {
    expect(await moved("حصلت 5 من رنا كاش")).toMatchObject({ cash: 5_000 });
    expect(await moved("سددت مخبز الحكيم 2 كاش")).toMatchObject({ cash: -2_000 });
    expect(await moved("سحبت 3 كاش لنفسي")).toMatchObject({ cash: -3_000 });
    expect(await moved("اودعت 4 كاش من جيبي")).toMatchObject({ cash: 4_000 });
  });

  it("طلب جديد: سعره ووقته محفوظان", async () => {
    const { done } = await moved("طلب جديد لرنا كيك شوكولاتة بكرا الساعة 5 مساء ب 18 دينار");
    const rows =
      await sql`SELECT final_price_minor::int AS price, planned_time_minutes AS at, customer_name AS name
      FROM sale WHERE id = ${done[0]!.outcome.result.data!.saleId!}`;
    expect(rows[0]).toEqual({ price: 18_000, at: 1020, name: "رنا" });
  });

  it("دفع موعد: تُغلق الدفعة المفتوحة بتاريخ استحقاقها", async () => {
    expect((await moved("دفعت اشتراك إنترنت كاش")).cash).toBe(-1_000);
  });
});

describe("التكرار بلا تاريخ", () => {
  it("مصروف مسجّل اليوم ثم مثله بلا ذكر التاريخ: يُنبَّه إلى التكرار", async () => {
    /* حساب ثانٍ: حد الطلبات في الدقيقة لكل حساب. */
    const other = await signInAs(worker, { sub: "ask-rec-2", email: "ask-rec-2@example.test" });
    const [row] = (await sql`
      SELECT id::text AS id FROM network_identity WHERE google_sub = 'ask-rec-2'`) as Array<{ id: string }>;
    await seedAskProject(sql, { owner: row!.id });
    cookie = other.cookieHeader;
    await record("دفعت 7.250 بنزين كاش");
    const again = {
      type: "expense",
      amountFils: 7_250,
      paidFils: null,
      personName: null,
      itemName: null,
      box: "cash",
      effectiveOn: null,
    };
    const reply = await apiPost(worker, cookie, "/api/ask/draft-check", { operations: [again] });
    const { checks } = (await reply.json()) as { checks: AskDraftCheck[] };
    expect(checks[0]?.duplicateOf).toMatchObject({ operationId: expect.any(String) });
  });
});
