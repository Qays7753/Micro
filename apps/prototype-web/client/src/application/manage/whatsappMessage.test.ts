/*
 * أمر «تذكير الدين وملخص الطلب على واتساب» 30/12/2026 (و2): دالة بناء نص
 * التذكير النقية — نص الأمر حرفياً بحالات الحذف الأربع (بلا اسم، بلا طلب،
 * عنوان فارغ)، والمبلغ نص الخادم بعملة واحدة، ولا «•••» ولو كانت المبالغ
 * مخفية.
 */
import { afterEach, describe, expect, it } from "vitest";
import { buildDebtReminder } from "@/application/manage/whatsappMessage";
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
      "مرحباً أبو أحمد، تذكير بالمبلغ الباقي: 30.000 د من طلب «2 × مقلوبة». شكراً لك.\nمطبخ أم ليث",
    );
  });

  it("بلا اسم: «مرحباً، …» ولا يُكتب «بدون اسم»", () => {
    const text = buildDebtReminder({ ...base, counterpartyName: null });
    expect(text).toBe("مرحباً، تذكير بالمبلغ الباقي: 30.000 د من طلب «2 × مقلوبة». شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("بدون اسم");
    expect(buildDebtReminder({ ...base, counterpartyName: "" })).not.toContain("بدون اسم");
  });

  it("دين بلا طلب: يُحذف «من طلب …»", () => {
    const text = buildDebtReminder({ ...base, saleTitle: null });
    expect(text).toBe("مرحباً أبو أحمد، تذكير بالمبلغ الباقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
    expect(text).not.toContain("من طلب");
  });

  it("عنوان الطلب فارغ: يُحذف مع «من طلب»", () => {
    const text = buildDebtReminder({ ...base, saleTitle: "" });
    expect(text).toBe("مرحباً أبو أحمد، تذكير بالمبلغ الباقي: 30.000 د. شكراً لك.\nمطبخ أم ليث");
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
