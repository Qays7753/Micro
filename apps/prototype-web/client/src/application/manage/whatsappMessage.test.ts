/*
 * أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (و2/و3): دالتا بناء
 * النص النقيتان — تذكير الدين (و2: نص الأمر حرفياً بحالات الحذف الأربع،
 * والمبلغ نص الخادم بعملة واحدة، ولا «•••» ولو كانت المبالغ مخفية) وملخص
 * الطلب (و3: سطراً سطراً والسطر بلا قيمة يُحذف، ولا شيء من المحظورات).
 */
import { afterEach, describe, expect, it } from "vitest";
import { buildDebtReminder, buildSaleSummary } from "@/application/manage/whatsappMessage";
import { setAmountsHidden } from "@/lib/moneyVisibility";

const base = {
  counterpartyName: "أبو أحمد",
  outstandingText: "30.000 د",
  saleTitle: "2 × مقلوبة",
  projectName: "مطبخ أم ليث",
};

afterEach(() => setAmountsHidden(false));

describe("و2 — نص تذكير الدين (buildDebtReminder)", () => {
  it("بالاسم وبالطلب: نص الأمر حرفياً — التحية والتذكير سطراً واسم المشروع سطراً", () => {
    expect(buildDebtReminder(base)).toBe(
      "مرحباً أبو أحمد، تذكير بالمبلغ المتبقي: 30.000 د من طلب «2 × مقلوبة». شكراً لك.\nمطبخ أم ليث",
    );
  });

  it("بلا اسم: «مرحباً، …» ولا يُكتب «بدون اسم»", () => {
    const text = buildDebtReminder({ ...base, counterpartyName: null });
    expect(text).toBe("مرحباً، تذكير بالمبلغ المتبقي: 30.000 د من طلب «2 × مقلوبة». شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("بدون اسم");
    expect(buildDebtReminder({ ...base, counterpartyName: "" })).not.toContain("بدون اسم");
  });

  it("دين بلا طلب: يُحذف «من طلب …»", () => {
    const text = buildDebtReminder({ ...base, saleTitle: null });
    expect(text).toBe("مرحباً أبو أحمد، تذكير بالمبلغ المتبقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("من طلب");
  });

  it("عنوان الطلب فارغ: يُحذف مع «من طلب»", () => {
    const text = buildDebtReminder({ ...base, saleTitle: "" });
    expect(text).toBe("مرحباً أبو أحمد، تذكير بالمبلغ المتبقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("من طلب");
  });

  it("المبلغ نص الخادم بعملة واحدة لا مكررة — ولو كانت المبالغ مخفية فلا «•••» في الرسالة", () => {
    setAmountsHidden(true);
    const text = buildDebtReminder(base);
    expect(text).toContain("30.000 د");
    expect(text).not.toContain("30.000 د د");
    expect(text).not.toContain("•••");
  });
});

const summaryBase = {
  projectName: "مطبخ أم ليث",
  orderNo: 1001,
  lines: [
    { description: "مقلوبة", quantityMilli: 2000, unitLabel: "صينية" },
    { description: "كيكة", quantityMilli: 1500, unitLabel: null },
  ],
  finalPriceText: "36.000 د",
  paidFils: 10_000,
  remainingText: "26.000 د",
  deliveredOn: null,
  plannedDeliveryOn: "2026-11-29",
  plannedTimeMinutes: 14 * 60 + 30,
};

describe("و3 — نص ملخص الطلب (buildSaleSummary)", () => {
  it("سطراً سطراً كنص الأمر: العنوان والرقم والبنود والسعر والمدفوع والباقي وموعد التسليم بتاريخه ووقته", () => {
    expect(buildSaleSummary(summaryBase)).toBe(
      [
        "ملخص طلبك من مطبخ أم ليث",
        "رقم الطلب: 1001",
        "- مقلوبة: 2.000 صينية",
        "- كيكة: 1.500",
        "السعر: 36.000 د",
        "المدفوع: 10.000 د",
        "المتبقي: 26.000 د",
        "موعد التسليم: 29/11/2026، 14:30",
      ].join("\n"),
    );
  });

  it("طلب بلا سعر: لا سطر «السعر» ولا «الباقي» ولا «0»؛ والمدفوع صفر يُحذف سطره", () => {
    const text = buildSaleSummary({ ...summaryBase, finalPriceText: null, paidFils: 0, remainingText: null });
    expect(text).not.toContain("السعر:");
    expect(text).not.toContain("الباقي:");
    expect(text).not.toContain("المدفوع:");
    expect(text).not.toContain("0.000");
    expect(text.split("\n")).toEqual([
      "ملخص طلبك من مطبخ أم ليث",
      "رقم الطلب: 1001",
      "- مقلوبة: 2.000 صينية",
      "- كيكة: 1.500",
      "موعد التسليم: 29/11/2026، 14:30",
    ]);
  });

  it("طلب مُسلَّم: «تم التسليم: {التاريخ الفعلي}» بدل سطر الموعد؛ والباقي نص الخادم", () => {
    const text = buildSaleSummary({
      ...summaryBase,
      deliveredOn: "2026-11-28",
      paidFils: 20_000,
      remainingText: "16.000 د",
    });
    expect(text).toContain("تم التسليم: 28/11/2026");
    expect(text).not.toContain("موعد التسليم");
    expect(text).toContain("المتبقي: 16.000 د");
  });

  it("سطر بلا قيمة يُحذف كاملاً: بلا رقم طلب، وبلا وقت، وبلا باقي", () => {
    const text = buildSaleSummary({
      ...summaryBase,
      orderNo: null,
      plannedTimeMinutes: null,
      remainingText: null,
    });
    expect(text).not.toContain("رقم الطلب");
    expect(text).toContain("موعد التسليم: 29/11/2026");
    expect(text).not.toContain("،");
    expect(text).not.toContain("الباقي:");
  });

  it("الدالة تستقبل الحقول المسموحة وحدها: لا تكلفة ولا ربح ولا ملاحظة ولا روابط في النص", () => {
    const text = buildSaleSummary(summaryBase);
    for (const forbidden of [
      "تكلفة",
      "ربح",
      "ملاحظة",
      "توصيل",
      "صندوق",
      "http",
      "/manage/",
      "s1",
      "OP-",
      "فاتورة",
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });
});
