/**
 * أمر أساس قالب النماذج المشترك 2/1/2027 (DOC-085): صياغة سطر «ماذا سيتغير»
 * لطلب واحد — الحالة تُذكر حين يغيّرها الفعل فقط، وإلا فالباقي وحده.
 */
import { describe, expect, it } from "vitest";
import { effectLines } from "@/application/manage/presentation";
import { MANAGE_STRINGS_AR } from "@/application/manage/strings";
import type { ManageEffect } from "@/application/manage/api";

const base = { boxes: [], people: [], netProfit: undefined } as unknown as ManageEffect;

describe("effectLines — سطر الأثر لطلب واحد", () => {
  it("دفعة مقدمة: الباقي يزول ولا تُذكر حالة لم تتغير", () => {
    const lines = effectLines({
      ...base,
      sales: [
        {
          saleId: "s1",
          orderNo: 1004,
          remaining: { before: 60000, after: null, beforeText: "60.000 د", afterText: null },
          paid: { before: 0, after: 60000, beforeText: "0.000 د", afterText: "60.000 د" },
        },
      ],
    } as unknown as ManageEffect);
    expect(lines).toEqual([MANAGE_STRINGS_AR["fx.remaining_none"]]);
    expect(lines.join(" ")).not.toContain("الطلب يصبح");
  });

  it("طلب جديد: يُسمّى جديداً بحالته وباقيه", () => {
    const lines = effectLines({
      ...base,
      sales: [
        {
          saleId: "s2",
          orderNo: 1005,
          status: { before: "", after: "delivered_unpaid" },
          remaining: { before: null, after: 80000, beforeText: null, afterText: "80.000 د" },
        },
      ],
    } as unknown as ManageEffect);
    expect(lines).toEqual([
      `${MANAGE_STRINGS_AR["fx.new_order"]}: ${MANAGE_STRINGS_AR["st.delivered_unpaid"]}${MANAGE_STRINGS_AR["l.sep"]} ${MANAGE_STRINGS_AR["fx.remaining"].replace("{amount}", "80.000 د")}`,
    ]);
  });

  it("تغيّر الحالة يُذكر باسم الحالة الجديدة", () => {
    const lines = effectLines({
      ...base,
      sales: [{ saleId: "s3", orderNo: 1006, status: { before: "scheduled", after: "completed" } }],
    } as unknown as ManageEffect);
    expect(lines).toEqual([
      MANAGE_STRINGS_AR["fx.sale_status"].replace("{status}", MANAGE_STRINGS_AR["st.completed"]),
    ]);
  });
});
