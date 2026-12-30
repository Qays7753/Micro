/**
 * M-21 acceptance (أمر المرحلة 3 المالية 27/12/2026 — DOC-055): شاشات
 * المالية تبطؤ مع كبر البيانات — المرحلة الأولى (فهارس Map بمرور واحد
 * بعد اللقطة) والخطوة 3 (قيود التصحيح بـentry_id = ANY).
 *
 * قبول البند: «نتيجة الكود الجديد مطابقة حرفياً للقديم على بيانات
 * متنوعة» — هذا الاختبار يثبّت الأرقام على بيانات قبول حتمية متنوعة
 * (إلغاء طلبات وعمليات، تصحيح مصروف وسعر، مرتجعات، ديون وسوابق، افتتاحي
 * مجهول، تحويل وشطب وسحب/إيداع)؛ وقد قورنت نتيجة الكود قبل التحسين
 * وبعده على البيانات نفسها (مقياس 100) فكانت متطابقة بايت-بايت (بعد
 * توحيد المعرفات العشوائية) — القياس الكامل (100/1000/5000) في تقرير
 * الأمر: 5000 طلب نحو 0.17 ثانية بعد التحسين (كان نحو 30 ثانية) على
 * بيئة القياس نفسها، فالمرحلة الثانية غير لازمة (شرطها بقاء الحساب فوق
 * الثانية).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, type WorkerInstance } from "./harness.ts";
import { fileSqlUrl, scopedClient } from "./manage.v2.helpers.ts";
import { computeManageFigures } from "../application/manage/readModel.js";
import { seedDiverse } from "./manage.phase3.m21.seed.ts";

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

describe("M-21 — الأرقام كما كانت على بيانات متنوعة (فهارس بمرور واحد)", () => {
  /* أمر «مواعيد الدفع» (DOC-067، 30/12/2026): مهلة صريحة لهذين الاختبارين —
   * بذر 100 طلب متنوع وحساب القراءتين مشروعًا يستغرق على عدّادات CI تحت
   * الحمل المتوازي للمجموعة الكاملة 4–16 ثانية (رُصد في CI #1770 و#1782)
   * فيسقط عند المهلة الافتراضية 5ث لا لخلل سلوكي؛ المهلة ميزانية وقت لا
   * تخفيفًا لسلوك مثبَّت — التوكيدات كما هي حرفيًا. */
  it(
    "مقياس 100 بكل التنوع: كل رقم من §8/§8.2 بقيمته الحرفية قبل التحسين وبعده",
    { timeout: 60_000 },
    async () => {
      const sql = scopedClient(dbUrl);
      try {
        const seeded = await seedDiverse(sql, 100, 42);
        const f = await computeManageFigures(sql, seeded.projectId, AMMAN_TODAY, "month");

        /* الافتتاحي المجهول في الصندوق الثاني: المجاميع الكلية مجهولة
         * صادقة — لا رصيم جزئي ولا صفر. */
        expect(f.totalBalance).toMatchObject({ fils: null, labelKey: "l.unknown_balance" });
        expect(f.netWorth).toMatchObject({ fils: null, labelKey: "l.unknown_balance" });

        /* الديون والالتزامات (سوابق + متبقيات الطلبات + شطب جزئي). */
        expect(f.receivables.fils).toBe(791_494);
        expect(f.payables.fils).toBe(24_000);
        expect(f.payablesPrepayments.fils).toBe(0);

        /* فترة الشهر (كانون الأول) — التسليمات في تشرين الثاني فمبيعاتها
         * صفر هنا، والمصاريف والمجالات الأخرى كما هي. */
        expect(f.sales.fils).toBe(0);
        expect(f.returnsAndDiscounts.fils).toBe(0);
        expect(f.netSales.fils).toBe(0);
        expect(f.netProfit.fils).toBe(-107_500);
        expect(f.expenses.fils).toBe(107_500);
        expect(f.equipment.fils).toBe(22_500);
        expect(f.personalWithdrawals.fils).toBe(20_000);
        expect(f.ownerDeposits.fils).toBe(30_000);
        expect(f.unexplained).toMatchObject({ fils: 0, shown: false });

        /* كل بند مصروف بفئته — التصحيح والإلغاء داخلين في المجاميع. */
        expect(f.expensesByCategory).toEqual([
          { category: "equipment", fils: 22_500, text: "22.500 د" },
          { category: "gas", fils: 35_000, text: "35.000 د" },
          { category: "materials_packaging", fils: 20_000, text: "20.000 د" },
          { category: "other", fils: 30_000, text: "30.000 د" },
        ]);
        expect(f.biggestExpense).toEqual({ category: "gas", fils: 35_000, text: "35.000 د" });

        /* حالات الطلبات المئة: تسليم بلا تحصيل/بتحصيل جزئي/كامل، ملغاة،
         * متأخرة — الأعداد الحرفية. */
        const statusCounts = f.salesList.reduce<Record<string, number>>((acc, sale) => {
          acc[sale.status] = (acc[sale.status] ?? 0) + 1;
          return acc;
        }, {});
        expect(statusCounts).toEqual({ delivered_unpaid: 50, completed: 25, cancelled: 5, overdue: 20 });
        expect(f.salesList).toHaveLength(100);
        expect(f.openSales).toHaveLength(20);
        expect(f.topSellers).toHaveLength(0); /* بنود نصية بلا منتج — كما بُذرت */

        /* أشرطة السنة الاثنا عشر وآخرها شهر القياس بخسارته. */
        expect(f.bars).toHaveLength(12);
        expect(f.bars[11]).toMatchObject({
          label: "12/2026",
          from: "2026-12-01",
          to: "2026-12-31",
          netProfitFils: -107_500,
        });

        /* مصادر صافي القيمة: الربح منذ البداية بقيمته الحرفية. */
        expect(f.netWorthSources).toMatchObject({
          openingFils: null,
          ownerDepositsFils: 30_000,
          ownerWithdrawalsFils: 20_000,
          netProfitSinceStartFils: 1_442_875,
          unexplainedFils: 0,
          totalFils: null,
        });
      } finally {
        await sql.end();
      }
    },
  );

  it("منذ البداية: المبيعات والمرتجعات والصافي والربح بقيمها الحرفية", { timeout: 60_000 }, async () => {
    const sql = scopedClient(dbUrl);
    try {
      const seeded = await seedDiverse(sql, 100, 42);
      const f = await computeManageFigures(sql, seeded.projectId, AMMAN_TODAY, "since_start");
      expect(f.sales.fils).toBe(1_582_875);
      expect(f.returnsAndDiscounts.fils).toBe(32_500);
      expect(f.netSales.fils).toBe(1_550_375);
      expect(f.netProfit.fils).toBe(1_442_875);
      expect(f.expenses.fils).toBe(107_500);
      expect(f.bars).toHaveLength(1);
    } finally {
      await sql.end();
    }
  });
});
