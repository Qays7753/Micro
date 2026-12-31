/**
 * بذر مشروع الاختبار الثابت لأرقام «اسأل مايكرو» (أمر 31/12/2026 — DOC-076،
 * البنود أ2 وأ3 وأ5). كل عملية بالتخطيط الحقيقي (planX + runPlan)؛ لا كتابة
 * مباشرة إلا حيث لا يوجد مخطط (تاريخ استحقاق سطر دين).
 *
 * «اليوم» في الاختبارات 2027-01-15 (عمّان). المشروع يبدأ 2026-11-01.
 * كل المبالغ بالفلس. المبيعات بأسعار بنودها، والتكلفة لقطة من المنتج.
 *
 *  التاريخ   العملية                                      القيود (الحية)
 *  11-01  صندوقان: كاش 100.000، حساب 40.000               BOX +100.000 / +40.000
 *  11-10  سوابق: لنا «خالد» 3.000 (منذ 10-20)، علينا «مخبز الحكيم» 4.000
 *  12-01  إيجار 2.500 كاش ثم صُحح 12-02 إلى 2.000          EXP 2.000، BOX −2.000
 *  12-05  بيع س1 «رنا»: 2×كيك شوكولاتة = 5.000 محصَّل كاش   REV +5.000، BOX +5.000
 *  12-10  بنزين 3.000 كاش (E1)؛ وأُلغيت 12-11 بنزين 10.000 (E6)
 *  12-15  بيع س8 «سارة»: 2×كيك فانيليا = 4.000 بالدين، وصُحح سعره 12-16
 *         إلى 3.500 (خصم 500)                               REV 3.500، AR 3.500
 *  12-20  بيع س2 «سارة»: 3×فانيليا = 6.000 محصَّل حساب     REV +6.000، BOX(حساب) +6.000
 *         طلب س10 «عمر» 5.000 أُلغي 12-21 (بلا قيود)
 *  12-22  أدوات 800 من المال الخاص (E4)                    EXP 800، OWN_IN 800
 *  12-28  بيع س3 «رنا»: 1×شوكولاتة = 2.500 بالدين          REV +2.500، AR +2.500
 *  01-01  إيداع 3.000 كاش                                  OWN_IN +3.000، BOX +3.000
 *  01-02  رواتب 1.200: 500 كاش و700 دين «عامل» (E5)       EXP 1.200، BOX −500، AP 700
 *  01-03  بيع س4 «ليان»: 2×كيك بدون تكلفة = 3.000 كاش     REV +3.000، BOX +3.000
 *  01-04  تحويل 4.000 كاش → حساب                           BOX −4.000 / +4.000 (تحويل)
 *  01-05  «كهرباء» 2.000 كاش باسم (E2)؛ سداد 1.500 لمخبز   EXP 2.000، BOX −2.000؛ AP −1.500، BOX −1.500
 *  01-06  بيع س9 «رنا»: 1×فانيليا = 2.000 كاش؛ 01-07 مرتجع   REV +2.000، BOX +2.000؛ REV −500، AP 500 (رد لزبون)
 *         500 بردّ لاحق
 *  01-08  بيع س5 «رنا»: 4×فانيليا = 8.000، دفع 5.000 كاش  REV +8.000، BOX +5.000، AR +3.000
 *  01-09  سحب شخصي 2.000 كاش                               OWN_OUT +2.000، BOX −2.000
 *  01-10  شطب 500 من دين س3؛ دفعة مقدمة 1.000 لس7 «هلا»   REV −500 (شطب)، AR −500؛ PRE +1.000، BOX +1.000
 *  01-12  تحصيل 1.000 من س3 كاش                            AR −1.000، BOX +1.000
 *  01-13  تحصيل 3.500 من س8 إلى الحساب                    AR −3.500، BOX(حساب) +3.500
 *  01-14  تغليف 1.500 بالدين من «بكداش» (E3)              EXP 1.500، AP 1.500
 *  01-15  بيع س6 «سارة»: 1×شوكولاتة = 2.500 كاش (اليوم)    REV +2.500، BOX +2.500
 *  مواعيد: «اشتراك إنترنت» 1.000 شهرياً من 01-10 (اشتراكات)؛ «رخصة» 15.000 مرة
 *          واحدة 01-25 (أخرى). دين «مخبز الحكيم» (2.500) يستحق 2027-01-20.
 *
 * المنتجات: كيك شوكولاتة (سعر 2.500، مكوناته دقيق 300 + سكر 200 = 500)، كيك
 * فانيليا (2.000، دقيق 300 + فانيليا 100 = 400)، كيك بدون تكلفة (1.500، بلا
 * مكوّنات = مجهول).
 */
import type postgres from "postgres";
import { resultOf, runPlan, setupProject } from "./manage.v2.helpers.ts";
import { saveProduct } from "../application/manage/products.js";
import { createPaymentSchedule } from "../application/manage/paymentSchedules.js";
import { planSaleCreate } from "../../../../src/domain/manage/operations/saleCreate.js";
import { planDeliver } from "../../../../src/domain/manage/operations/deliver.js";
import { planCollect } from "../../../../src/domain/manage/operations/collect.js";
import { planExpense } from "../../../../src/domain/manage/operations/expense.js";
import { planReturn } from "../../../../src/domain/manage/operations/saleReturn.js";
import { planPriceCorrection } from "../../../../src/domain/manage/operations/priceCorrection.js";
import { planCancelSale } from "../../../../src/domain/manage/operations/cancelSale.js";
import { planCancelOperation } from "../../../../src/domain/manage/operations/cancelOperation.js";
import { planCorrect } from "../../../../src/domain/manage/operations/correct.js";
import {
  planOwnerDeposit,
  planOwnerWithdrawal,
} from "../../../../src/domain/manage/operations/ownerMoney.js";
import { planTransfer } from "../../../../src/domain/manage/operations/transfer.js";
import { planWriteOff } from "../../../../src/domain/manage/operations/writeOff.js";
import { planAddPriorBalance } from "../../../../src/domain/manage/operations/addPriorBalance.js";
import { planPay } from "../../../../src/domain/manage/operations/pay.js";
import { planPrepayment } from "../../../../src/domain/manage/operations/prepayment.js";
import type { CorrectInput } from "../../../../src/domain/manage/operations/correct.js";
import type { SetupBoxSlot } from "../../../../src/domain/manage/operations/setup.js";

export const ASK_TODAY = "2027-01-15";
/** يوم يصلح للتسجيل فيه كل تواريخ المشروع. */
const SEED_TODAY = "2027-01-15";

export interface AskSeed {
  projectId: string;
  owner: string;
  saleIds: Record<string, string>;
  /** معرّفات المنتجات الثلاثة (UUID عشوائية لكل بذر — المعرّف فريد عالمياً). */
  products: { chocolate: string; vanilla: string; nocost: string };
}

/** مشابه لseedDiverse لكن بأرقام ثابتة قابلة للحساب يدوياً. */
export async function seedAskProject(
  sql: postgres.Sql,
  options: { boxes?: SetupBoxSlot[] } = {},
): Promise<AskSeed> {
  const projectId = crypto.randomUUID();
  const owner = `ask-owner-${crypto.randomUUID().slice(0, 8)}`;
  const boxes: SetupBoxSlot[] = options.boxes ?? [
    { kind: "cash", opening: { openingFils: 100_000 } },
    { kind: "account", opening: { openingFils: 40_000 } },
  ];
  await setupProject(sql, { projectId, owner, today: "2026-11-01", boxes });
  const applied = async <T>(make: () => T): Promise<T> =>
    resultOf(await runPlan(sql, () => make() as never), "applied") as unknown as T;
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

  /* سوابق. */
  await applied(() =>
    planAddPriorBalance({
      ...ctx,
      requestId: rid(),
      today: "2026-11-10",
      direction: "to_me",
      counterpartyName: "خالد",
      amountFils: 3_000,
      originOn: "2026-10-20",
    }),
  );
  await applied(() =>
    planAddPriorBalance({
      ...ctx,
      requestId: rid(),
      today: "2026-11-10",
      direction: "by_me",
      counterpartyName: "مخبز الحكيم",
      amountFils: 4_000,
      originOn: "2026-11-01",
    }),
  );
  const priorLines = (await sql`SELECT id, counterparty_name FROM balance_line
    WHERE project_id = ${projectId} AND kind IN ('prior_receivable', 'prior_payable')`) as Array<{
    id: string;
    counterparty_name: string;
  }>;
  const bakeryLine = String(priorLines.find(l => l.counterparty_name === "مخبز الحكيم")!.id);

  /* بيع مسلَّم: إنشاء ثم تسليم (بلا تحصيل أو بتحصيل فوري). */
  async function deliverSale(input: {
    day: string;
    customer: string;
    product: string;
    quantity: number;
    price: number;
    collection?: { amountFils: number; box: "cash" | "account" };
    plannedOn?: string;
  }): Promise<string> {
    const created = await applied(() =>
      planSaleCreate({
        ...ctx,
        requestId: rid(),
        today: input.day,
        lines: [
          {
            description: "كيك",
            productId: input.product,
            quantityMilli: input.quantity * 1000,
            unitPriceFils: input.price,
          },
        ],
        plannedDeliveryOn: input.plannedOn ?? input.day,
        finalPriceFils: input.price * input.quantity,
        customerName: input.customer,
      }),
    );
    const saleId = String((created.data as { saleId: string }).saleId);
    if (input.plannedOn !== undefined) return saleId;
    await applied(() =>
      planDeliver({
        ...ctx,
        requestId: rid(),
        today: input.day,
        saleId,
        ...(input.collection ? { collection: input.collection } : {}),
      }),
    );
    return saleId;
  }

  const s1 = await deliverSale({
    day: "2026-12-05",
    customer: "رنا",
    product: P.chocolate,
    quantity: 2,
    price: 2_500,
    collection: { amountFils: 5_000, box: "cash" },
  });
  const s8 = await deliverSale({
    day: "2026-12-15",
    customer: "سارة",
    product: P.vanilla,
    quantity: 2,
    price: 2_000,
  });
  const s2 = await deliverSale({
    day: "2026-12-20",
    customer: "سارة",
    product: P.vanilla,
    quantity: 3,
    price: 2_000,
    collection: { amountFils: 6_000, box: "account" },
  });
  const s10Data = await applied(() =>
    planSaleCreate({
      ...ctx,
      requestId: rid(),
      today: "2026-12-20",
      lines: [{ description: "كيك", productId: P.chocolate, quantityMilli: 2000, unitPriceFils: 2_500 }],
      plannedDeliveryOn: "2026-12-25",
      finalPriceFils: 5_000,
      customerName: "عمر",
    }),
  );
  await applied(() =>
    planCancelSale({
      ...ctx,
      requestId: rid(),
      today: "2026-12-21",
      saleId: String((s10Data.data as { saleId: string }).saleId),
    }),
  );
  const s3 = await deliverSale({
    day: "2026-12-28",
    customer: "رنا",
    product: P.chocolate,
    quantity: 1,
    price: 2_500,
  });
  const s4 = await deliverSale({
    day: "2027-01-03",
    customer: "ليان",
    product: P.nocost,
    quantity: 2,
    price: 1_500,
    collection: { amountFils: 3_000, box: "cash" },
  });
  const s9 = await deliverSale({
    day: "2027-01-06",
    customer: "رنا",
    product: P.vanilla,
    quantity: 1,
    price: 2_000,
    collection: { amountFils: 2_000, box: "cash" },
  });
  const s5 = await deliverSale({
    day: "2027-01-08",
    customer: "رنا",
    product: P.vanilla,
    quantity: 4,
    price: 2_000,
    collection: { amountFils: 5_000, box: "cash" },
  });
  const s7Data = await applied(() =>
    planSaleCreate({
      ...ctx,
      requestId: rid(),
      today: "2027-01-10",
      lines: [{ description: "كيك", productId: P.vanilla, quantityMilli: 2000, unitPriceFils: 2_000 }],
      plannedDeliveryOn: "2027-01-20",
      finalPriceFils: 4_000,
      customerName: "هلا",
    }),
  );
  const s6 = await deliverSale({
    day: "2027-01-15",
    customer: "سارة",
    product: P.chocolate,
    quantity: 1,
    price: 2_500,
    collection: { amountFils: 2_500, box: "cash" },
  });

  /* تصحيحات ومرتجع وشطب. */
  await applied(() =>
    planPriceCorrection({ ...ctx, requestId: rid(), today: "2026-12-16", saleId: s8, newPriceFils: 3_500 }),
  );
  await applied(() =>
    planReturn({
      ...ctx,
      requestId: rid(),
      today: "2027-01-07",
      saleId: s9,
      amountFils: 500,
      refund: { mode: "later" },
    }),
  );
  const lineOf = async (saleId: string, kind: string): Promise<string> => {
    const rows =
      (await sql`SELECT id FROM balance_line WHERE project_id = ${projectId} AND sale_id = ${saleId} AND kind = ${kind} LIMIT 1`) as Array<{
        id: string;
      }>;
    return String(rows[0]!.id);
  };
  const s3Line = await lineOf(s3, "sale_remainder");
  await applied(() =>
    planWriteOff({ ...ctx, requestId: rid(), today: "2027-01-10", balanceLineId: s3Line, amountFils: 500 }),
  );

  /* مصاريف. */
  const rentId = String(
    (
      await applied(() =>
        planExpense({
          ...ctx,
          requestId: rid(),
          today: "2026-12-01",
          amountFils: 2_500,
          category: "rent",
          payment: { type: "full" },
          source: "cash",
        }),
      )
    ).operationId,
  );
  await applied(() =>
    planCorrect({
      ...ctx,
      requestId: rid(),
      today: "2026-12-02",
      operationId: rentId,
      inputs: { amountFils: 2_000, category: "rent", payment: { type: "full" }, source: "cash" },
    } as CorrectInput),
  );
  await applied(() =>
    planExpense({
      ...ctx,
      requestId: rid(),
      today: "2026-12-10",
      amountFils: 3_000,
      category: "gas",
      payment: { type: "full" },
      source: "cash",
    }),
  );
  const cancelledGasId = String(
    (
      await applied(() =>
        planExpense({
          ...ctx,
          requestId: rid(),
          today: "2026-12-10",
          amountFils: 10_000,
          category: "gas",
          payment: { type: "full" },
          source: "cash",
        }),
      )
    ).operationId,
  );
  await applied(() =>
    planCancelOperation({ ...ctx, requestId: rid(), today: "2026-12-11", operationId: cancelledGasId }),
  );
  await applied(() =>
    planExpense({
      ...ctx,
      requestId: rid(),
      today: "2026-12-22",
      amountFils: 800,
      category: "tools",
      payment: { type: "full" },
      source: "personal",
    }),
  );
  await applied(() =>
    planExpense({
      ...ctx,
      requestId: rid(),
      today: "2027-01-02",
      amountFils: 1_200,
      category: "wages",
      payment: { type: "partial", paidFils: 500 },
      source: "cash",
      supplierName: "عامل",
    }),
  );
  await applied(() =>
    planExpense({
      ...ctx,
      requestId: rid(),
      today: "2027-01-05",
      amountFils: 2_000,
      category: "other",
      payment: { type: "full" },
      source: "cash",
      supplierName: "كهرباء",
    }),
  );
  await applied(() =>
    planExpense({
      ...ctx,
      requestId: rid(),
      today: "2027-01-14",
      amountFils: 1_500,
      category: "materials_packaging",
      payment: { type: "credit" },
      supplierName: "بكداش",
    }),
  );

  /* مال المالك، سداد، تحصيل. */
  await applied(() =>
    planOwnerDeposit({
      ...ctx,
      requestId: rid(),
      today: "2027-01-01",
      amountFils: 3_000,
      source: { type: "personal" },
      box: "cash",
    }),
  );
  await applied(() =>
    planTransfer({
      ...ctx,
      requestId: rid(),
      today: "2027-01-04",
      fromBox: "cash",
      toBox: "account",
      amountFils: 4_000,
    }),
  );
  await applied(() =>
    planPay({
      ...ctx,
      requestId: rid(),
      today: "2027-01-05",
      balanceLineId: bakeryLine,
      amountFils: 1_500,
      box: "cash",
    }),
  );
  await applied(() =>
    planOwnerWithdrawal({
      ...ctx,
      requestId: rid(),
      today: "2027-01-09",
      amountFils: 2_000,
      type: { type: "personal" },
      box: "cash",
    }),
  );
  await applied(() =>
    planPrepayment({
      ...ctx,
      requestId: rid(),
      today: "2027-01-10",
      saleId: String((s7Data.data as { saleId: string }).saleId),
      amountFils: 1_000,
      box: "cash",
    }),
  );
  await applied(() =>
    planCollect({
      ...ctx,
      requestId: rid(),
      today: "2027-01-12",
      balanceLineId: s3Line,
      amountFils: 1_000,
      box: "cash",
    }),
  );
  const s8Line = await lineOf(s8, "sale_remainder");
  await applied(() =>
    planCollect({
      ...ctx,
      requestId: rid(),
      today: "2027-01-13",
      balanceLineId: s8Line,
      amountFils: 3_500,
      box: "account",
    }),
  );

  /* مواعيد الدفع وتاريخ استحقاق دين المخبز (لا مخطط له: تحديث عمود). */
  await createPaymentSchedule(sql, {
    projectId,
    scheduleId: crypto.randomUUID(),
    name: "اشتراك إنترنت",
    amountFils: 1_000,
    firstDueOn: "2027-01-10",
    repeat: "monthly",
    category: "subscriptions",
  });
  await createPaymentSchedule(sql, {
    projectId,
    scheduleId: crypto.randomUUID(),
    name: "رخصة",
    amountFils: 15_000,
    firstDueOn: "2027-01-25",
    repeat: "none",
    category: "other",
  });
  await sql`UPDATE balance_line SET due_on = '2027-01-20' WHERE id = ${bakeryLine}`;

  return {
    projectId,
    owner,
    saleIds: {
      s1,
      s2,
      s3,
      s4,
      s5,
      s6,
      s8,
      s9,
      s7: String((s7Data.data as { saleId: string }).saleId),
      s10: String((s10Data.data as { saleId: string }).saleId),
    },
    products: P,
  };
}
