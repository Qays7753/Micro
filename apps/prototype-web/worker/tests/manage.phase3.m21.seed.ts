/**
 * M-21 acceptance seed (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): بذر
 * بيانات قبول متنوعة حتمية (إلغاء طلبات وعمليات، تصحيح مصروف وسعر،
 * مرتجعات، ديون وسوابق، افتتاحي مجهول، تحويل وشطب وسحب/إيداع) — يستعمله
 * اختبار القبول manage.phase3.m21.test.ts.
 */
import type postgres from "postgres";

import { resultOf, runPlan, setupProject } from "./manage.v2.helpers.ts";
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

/** مولد حتمي (LCG) — البيانات نفسها في كل تشغيل فتصلح المقارنة الحرفية. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

interface SeededProject {
  projectId: string;
  owner: string;
}

/** بذر مشروع متنوع: إلغاء طلبات وعمليات، تصحيح مصروف وسعر، مرتجعات،
 * ديون وسوابق، افتتاحي مجهول في الصندوق الثاني، تحويل وشطب وسحب/إيداع.
 * يستقبل اتصال قاعدة مفتوحاً (النداء يدير دورته). */
export async function seedDiverse(sql: postgres.Sql, scale: number, seed: number): Promise<SeededProject> {
  const projectId = crypto.randomUUID();
  /* مالك فريد لكل نداء (قيد فريد في القاعدة) — الاسم خارج الأرقام فلا
   * يكسر الحتمية. */
  const owner = `m21-${scale}-${seed}-${crypto.randomUUID().slice(0, 8)}`;
  const rand = lcg(seed);
  await setupProject(sql, {
    projectId,
    owner,
    today: "2026-11-01",
    boxes: [
      { kind: "cash", opening: { openingFils: 500_000 } },
      { kind: "account", opening: { unknown: true } },
    ],
  });
  await (async () => {
    const plan = <T>(make: () => T) => runPlan(sql, () => make() as never);
    const applied = async <T>(make: () => T) => resultOf(await plan(make), "applied");

    /* سوابق: دين لنا ودين علينا — معرفا السطرين للشطب والسداد لاحقاً. */
    await applied(() =>
      planAddPriorBalance({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-11-01",
        direction: "to_me",
        counterpartyName: "زبون سابق",
        amountFils: 40_000,
        originOn: "2026-10-20",
      }),
    );
    await applied(() =>
      planAddPriorBalance({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-11-01",
        direction: "by_me",
        counterpartyName: "مورد سابق",
        amountFils: 25_000,
        originOn: "2026-10-21",
      }),
    );
    /* معرفا سطري السابق من القاعدة (الخطة لا تعيدهما في resultData). */
    const priorLines = (await sql`SELECT id, direction FROM balance_line
      WHERE project_id = ${projectId} AND kind IN ('prior_receivable', 'prior_payable')`) as Array<{
      id: string;
      direction: string;
    }>;
    const priorToMeLine = String(priorLines.find(l => l.direction === "to_me")!.id);
    const priorByMeLine = String(priorLines.find(l => l.direction === "by_me")!.id);

    for (let i = 0; i < scale; i += 1) {
      const day = `2026-11-${String((i % 26) + 1).padStart(2, "0")}`;
      const plannedDay = `2026-12-${String((i % 27) + 1).padStart(2, "0")}`;
      const price = 10_000 + (i % 7) * 3_500 + (i % 3) * 355;
      const created = await applied(() =>
        planSaleCreate({
          projectId,
          createdByAccountId: owner,
          requestId: crypto.randomUUID(),
          today: day,
          lines: [
            {
              description: i % 5 === 0 ? `كيك ${i}` : "كيك",
              quantityMilli: 1000 + (i % 3) * 500,
              unitPriceFils: price,
            },
            ...(i % 4 === 0
              ? [{ description: `تغليف ${i}`, quantityMilli: 500, unitPriceFils: 1_250 } as const]
              : []),
          ],
          plannedDeliveryOn: plannedDay,
          finalPriceFils: price + (i % 4 === 0 ? 1_250 : 0),
          /* س1 (أمر المالك 29/12/2026 — customer-debt-name): كان الثلثان
           * بلا اسم؛ التسليم الذي يترك ديناً صار يرفض البيع بلا اسم،
           * والأرقام الحرفية كلها لا تعتمد على الاسم — فصار كل طلب باسمه
           * لتبقى القيم المثبتة نفسها تماماً. */
          customerName: `زبون ${i}`,
          ...(i % 5 === 0 ? { title: `طلب حفلة ${i}` } : {}),
        }),
      );
      const saleId = String((created.data as { saleId: string }).saleId);
      const mode = i % 4;
      if (mode === 0) {
        /* تسليم بتحصيل جزئي — دين. */
        await applied(() =>
          planDeliver({
            projectId,
            createdByAccountId: owner,
            requestId: crypto.randomUUID(),
            today: day,
            saleId,
            collection: { amountFils: Math.floor(price / 2), box: "cash" },
          }),
        );
        if (i % 8 === 0) {
          /* مرتجع جزئي على بعض المسلَّمة. */
          await applied(() =>
            planReturn({
              projectId,
              createdByAccountId: owner,
              requestId: crypto.randomUUID(),
              today: day,
              saleId,
              amountFils: 2_500,
              refund: { mode: "later" },
            }),
          );
        }
      } else if (mode === 1) {
        /* تسليم كامل التحصيل — مكتمل؛ وبعضها تصحيح سعر لاحق. */
        await applied(() =>
          planDeliver({
            projectId,
            createdByAccountId: owner,
            requestId: crypto.randomUUID(),
            today: day,
            saleId,
            collection: { amountFils: price + (i % 4 === 0 ? 1_250 : 0), box: "cash" },
          }),
        );
        if (i % 12 === 1) {
          await applied(() =>
            planPriceCorrection({
              projectId,
              createdByAccountId: owner,
              requestId: crypto.randomUUID(),
              today: "2026-12-20",
              saleId,
              newPriceFils: price - 1_000,
            }),
          );
        }
      } else if (mode === 2) {
        /* تسليم بلا تحصيل — بانتظار الدفع؛ وبعضها تحصيل لاحق على سطر
         * المتبقي. */
        await applied(() =>
          planDeliver({
            projectId,
            createdByAccountId: owner,
            requestId: crypto.randomUUID(),
            today: day,
            saleId,
          }),
        );
        /* سطر المتبقي من القاعدة (resultData لا يحمله). */
        const remainder = (await sql`SELECT id FROM balance_line
          WHERE project_id = ${projectId} AND sale_id = ${saleId} AND kind = 'sale_remainder' LIMIT 1`) as Array<{
          id: string;
        }>;
        const remainderLineId = remainder[0]?.id ?? null;
        if (i % 16 === 2 && remainderLineId !== null) {
          await applied(() =>
            planCollect({
              projectId,
              createdByAccountId: owner,
              requestId: crypto.randomUUID(),
              today: "2026-12-21",
              balanceLineId: remainderLineId,
              amountFils: 3_000,
              box: "cash",
            }),
          );
        }
      } else if (i % 20 === 3) {
        /* مجدول يُلغى. */
        await applied(() =>
          planCancelSale({
            projectId,
            createdByAccountId: owner,
            requestId: crypto.randomUUID(),
            today: "2026-12-22",
            saleId,
          }),
        );
      }
      /* mode === 3 الباقية تبقى مجدولة/متأخرة كما هي. */
    }

    /* مصاريف بتصنيفات — بعضها يُصحَّح وبعضها يُلغى. */
    const expenseIds: string[] = [];
    for (let i = 0; i < Math.max(12, Math.floor(scale / 8)); i += 1) {
      const category = (["gas", "materials_packaging", "equipment", "other"] as const)[i % 4];
      const appliedOp = await applied(() =>
        planExpense({
          projectId,
          createdByAccountId: owner,
          requestId: crypto.randomUUID(),
          today: `2026-12-${String((i % 26) + 1).padStart(2, "0")}`,
          amountFils: 5_000 + (i % 5) * 2_500,
          category,
          payment: { type: "full" },
          source: "cash",
        }),
      );
      expenseIds.push(appliedOp.operationId);
    }
    if (expenseIds.length > 2) {
      await applied(() =>
        planCorrect({
          projectId,
          createdByAccountId: owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-23",
          operationId: expenseIds[0]!,
          inputs: { amountFils: 7_500, category: "gas", payment: { type: "full" }, source: "cash" },
        }),
      );
      await applied(() =>
        planCancelOperation({
          projectId,
          createdByAccountId: owner,
          requestId: crypto.randomUUID(),
          today: "2026-12-24",
          operationId: expenseIds[1]!,
        }),
      );
    }

    /* سحب وإيداع وتحويل وشطب وسداد دين. */
    await applied(() =>
      planOwnerWithdrawal({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-12-10",
        amountFils: 20_000,
        type: { type: "personal" },
        box: "cash",
      }),
    );
    await applied(() =>
      planOwnerDeposit({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-12-11",
        amountFils: 30_000,
        source: { type: "personal" },
        box: "cash",
      }),
    );
    await applied(() =>
      planTransfer({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-12-12",
        fromBox: "cash",
        toBox: "account",
        amountFils: 5_000,
      }),
    );
    await applied(() =>
      planWriteOff({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-12-13",
        balanceLineId: priorToMeLine,
        amountFils: 1_500,
      }),
    );
    await applied(() =>
      planPay({
        projectId,
        createdByAccountId: owner,
        requestId: crypto.randomUUID(),
        today: "2026-12-14",
        balanceLineId: priorByMeLine,
        amountFils: 10_000,
        box: "cash",
      }),
    );
    void rand; /* الحتمية بالفهرس أساساً — المولد احتياط موثق */
  })();
  return { projectId, owner };
}
