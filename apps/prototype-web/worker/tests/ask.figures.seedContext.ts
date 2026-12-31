/**
 * أدوات بذر مشروع «اسأل مايكرو» الثابت (أمر 31/12/2026 — DOC-076): إنشاء
 * المشروع ومنتجاته، وبيع مسلَّم بالتخطيط الحقيقي (planSaleCreate + planDeliver)،
 * وسوابق الذمم، والبحث عن سطر دين. جدول عمليات المشروع الثابت في رأس
 * `ask.figures.seed.ts`. كل عملية بتخطيطها الحقيقي؛ لا كتابة مباشرة.
 */
import type postgres from "postgres";
import { resultOf, runPlan, setupProject } from "./manage.v2.helpers.ts";
import { saveProduct } from "../application/manage/products.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

/** «اليوم» في اختبارات الأرقام (عمّان). */
export const ASK_TODAY = "2027-01-15";

/** نتيجة العملية المخزَّنة كما يحتاجها البذر: معرّفها وبياناتها الخاصة. */
export interface AskApplied {
  operationId: string;
  data?: Record<string, unknown>;
}

export interface AskSeedContext {
  projectId: string;
  owner: string;
  /** تطبيق مخطط والتحقق أنه طُبِّق. */
  applied: (make: () => unknown) => Promise<AskApplied>;
  rid: () => string;
  ctx: { projectId: string; createdByAccountId: string };
  /** معرّفات المنتجات الثلاثة (UUID عشوائية لكل بذر — المعرّف فريد عالمياً). */
  P: { chocolate: string; vanilla: string; nocost: string };
}

/**
 * المنتجات: كيك شوكولاتة (سعر 2.500، مكوناته دقيق 300 + سكر 200 = 500)، كيك
 * فانيليا (2.000، دقيق 300 + فانيليا 100 = 400)، كيك بدون تكلفة (1.500، بلا
 * مكوّنات = مجهول).
 */
export async function beginAskSeed(
  sql: postgres.Sql,
  options: { boxes?: SetupBoxSlot[]; startOn?: string; owner?: string } = {},
): Promise<AskSeedContext> {
  const projectId = crypto.randomUUID();
  /* المالك حساب وهمي، أو حساب جلوس حقيقي (اختبارات المسارات: identityId). */
  const owner = options.owner ?? `ask-owner-${crypto.randomUUID().slice(0, 8)}`;
  const boxes: SetupBoxSlot[] = options.boxes ?? [
    { kind: "cash", opening: { openingFils: 100_000 } },
    { kind: "account", opening: { openingFils: 40_000 } },
  ];
  const startOn = options.startOn ?? "2026-11-01";
  await setupProject(sql, { projectId, owner, today: startOn, boxes });
  /* وقت إنشاء المشروع ثابت (لا مخطط له: تحديث عمود) حتى تكون «مطابقة
   * مستحقة» (7 أيام منذ الإنشاء) محسوباً لا تابعاً لساعة الجهاز. */
  await sql`UPDATE project SET created_at = ${`${startOn} 06:00:00+00`} WHERE id = ${projectId}`;
  const applied = async (make: () => unknown): Promise<AskApplied> =>
    resultOf(await runPlan(sql, () => make() as never), "applied");
  const rid = () => crypto.randomUUID();
  const ctx = { projectId, createdByAccountId: owner };
  const P = { chocolate: crypto.randomUUID(), vanilla: crypto.randomUUID(), nocost: crypto.randomUUID() };

  /* المنتجات — قبل أي بيع حتى تأخذ بنوده تكلفتها لقطة. */
  await saveProduct(sql, {
    projectId,
    productId: P.chocolate,
    name: "كيك شوكولاتة",
    unitPriceFils: 2_500,
    components: [
      { name: "دقيق", costFils: 300 },
      { name: "سكر", costFils: 200 },
    ],
  });
  await saveProduct(sql, {
    projectId,
    productId: P.vanilla,
    name: "كيك فانيليا",
    unitPriceFils: 2_000,
    components: [
      { name: "دقيق", costFils: 300 },
      { name: "فانيليا", costFils: 100 },
    ],
  });
  await saveProduct(sql, { projectId, productId: P.nocost, name: "كيك بدون تكلفة", unitPriceFils: 1_500 });
  return { projectId, owner, applied, rid, ctx, P };
}

/** بيع مسلَّم: إنشاء ثم تسليم (بلا تحصيل أو بتحصيل فوري). يعيد معرّف الطلب. */
export async function deliverAskSale(
  c: AskSeedContext,
  input: {
    day: string;
    customer: string;
    product: string;
    quantity: number;
    price: number;
    collection?: { amountFils: number; box: "cash" | "account" };
  },
): Promise<string> {
  const created = await c.applied(() =>
    planSaleCreate({
      ...c.ctx,
      requestId: c.rid(),
      today: input.day,
      lines: [
        {
          description: "كيك",
          productId: input.product,
          quantityMilli: input.quantity * 1000,
          unitPriceFils: input.price,
        },
      ],
      plannedDeliveryOn: input.day,
      finalPriceFils: input.price * input.quantity,
      customerName: input.customer,
    }),
  );
  const saleId = String((created.data as { saleId: string } | undefined)?.saleId);
  await c.applied(() =>
    planDeliver({
      ...c.ctx,
      requestId: c.rid(),
      today: input.day,
      saleId,
      ...(input.collection ? { collection: input.collection } : {}),
    }),
  );
  return saleId;
}

/**
 * سوابق 2026-11-10: لنا «خالد» 3.000 (منذ 10-20)، علينا «مخبز الحكيم» 4.000
 * (منذ 11-01). يعيد معرّف سطر دين المخبز (يستحق 2027-01-20 في البذر).
 */
export async function addAskPriorBalances(c: AskSeedContext, sql: postgres.Sql): Promise<string> {
  await c.applied(() =>
    planAddPriorBalance({
      ...c.ctx,
      requestId: c.rid(),
      today: "2026-11-10",
      direction: "to_me",
      counterpartyName: "خالد",
      amountFils: 3_000,
      originOn: "2026-10-20",
    }),
  );
  await c.applied(() =>
    planAddPriorBalance({
      ...c.ctx,
      requestId: c.rid(),
      today: "2026-11-10",
      direction: "by_me",
      counterpartyName: "مخبز الحكيم",
      amountFils: 4_000,
      originOn: "2026-11-01",
    }),
  );
  const priorLines = (await sql`SELECT id, counterparty_name FROM balance_line
    WHERE project_id = ${c.projectId} AND kind IN ('prior_receivable', 'prior_payable')`) as Array<{
    id: string;
    counterparty_name: string;
  }>;
  return String(priorLines.find(l => l.counterparty_name === "مخبز الحكيم")!.id);
}

/** معرّف أول سطر دين من نوعه لطلب. */
export async function lineOf(
  sql: postgres.Sql,
  projectId: string,
  saleId: string,
  kind: string,
): Promise<string> {
  const rows =
    (await sql`SELECT id FROM balance_line WHERE project_id = ${projectId} AND sale_id = ${saleId} AND kind = ${kind} LIMIT 1`) as Array<{
      id: string;
    }>;
  return String(rows[0]!.id);
}
