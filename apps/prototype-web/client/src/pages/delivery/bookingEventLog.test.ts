/**
 * 4ج (الجزء 15 «النصوص» — 2.2.4/13.5): اختبار تحويل أحداث الحجز إلى
 * أسطر السجل الدائم الحرفية — كل نوع حدث يعيد جملته من الكتالوج
 * (log.*) بمتغيراته (الطرف/السعر/الوقت/السبب/المبلغ/الملاحظة): أسطر
 * 13.5 الحرفية، وأسطر 3ج المولودة مع أحداثها، والنوع المجهول يبقى
 * رمزه الخام الصادق.
 */
import { describe, expect, it } from "vitest";
import { bookingEventLine } from "./bookingEventLog";

const names = { driverName: "أحمد الخطيب", projectName: "ورشة النجارة" };

function event(
  eventType: string,
  actorKind: string,
  detail: Record<string, unknown> | null,
): { id: number; actorKind: string; eventType: string; detailJson: string | null; createdAt: number } {
  return {
    id: 1,
    actorKind,
    eventType,
    detailJson: detail === null ? null : JSON.stringify(detail),
    createdAt: 1,
  };
}

describe("bookingEventLog — أسطر السجل الدائم (13.5)", () => {
  it("أفعال الأزرار بجمل 13.5 الحرفية ومتغيراتها", () => {
    expect(bookingEventLine(event("request_sent", "owner", null), names)).toBe("أُرسل الطلب");
    expect(bookingEventLine(event("request_modified", "owner", { by: "owner" }), names)).toBe(
      "عدّل ورشة النجارة الطلب",
    );
    expect(
      bookingEventLine(event("driver_approved", "driver", { priceMinor: "4500", pickupAt: 3 }), names),
    ).toContain("وافق أحمد الخطيب مقابل 4.500 د، والجلب");
    expect(bookingEventLine(event("driver_apologized", "driver", { reason: "لست متاحاً" }), names)).toBe(
      "اعتذر أحمد الخطيب: لست متاحاً",
    );
    expect(bookingEventLine(event("price_approved", "owner", { priceMinor: "4000" }), names)).toBe(
      "وافق ورشة النجارة على 4.000 د",
    );
    expect(bookingEventLine(event("price_rejected", "owner", {}), names)).toBe("رفض ورشة النجارة السعر");
    expect(bookingEventLine(event("request_cancelled", "owner", {}), names)).toBe("ألغى ورشة النجارة الطلب");
    expect(
      bookingEventLine(
        event("booking_cancelled", "driver", { by: "driver", reasonKey: "car_broke_down" }),
        names,
      ),
    ).toBe("ألغى أحمد الخطيب الحجز: تعطّلت السيارة");
    expect(
      bookingEventLine(
        event("booking_cancelled", "owner", { by: "owner", reasonKey: "customer_cancelled" }),
        names,
      ),
    ).toBe("ألغى ورشة النجارة الحجز: ألغى الزبون الطلب");
  });

  it("خطوات التنفيذ والمال والأسباب بمساراتها (ومتغيّر اليوم الكامل)", () => {
    expect(bookingEventLine(event("driver_picked_up", "driver", {}), names)).toBe("استلم أحمد الخطيب الغرض");
    expect(bookingEventLine(event("driver_delivered", "driver", {}), names)).toBe("سلّم أحمد الخطيب الغرض");
    expect(bookingEventLine(event("driver_delivered", "driver", { receivedMinor: "3500" }), names)).toBe(
      "سلّم أحمد الخطيب الغرض، واستلم 3.500 د",
    );
    expect(
      bookingEventLine(event("driver_failed_delivery", "driver", { reasonKey: "customer_refused" }), names),
    ).toBe("تعذّر التسليم: رفض الزبون الاستلام");
    expect(
      bookingEventLine(
        event("driver_failed_delivery", "driver", { reasonKey: "customer_refused", fullDay: true }),
        names,
      ),
    ).toBe("تعذّر إكمال اليوم: رفض الزبون الاستلام");
    expect(bookingEventLine(event("driver_returned_goods", "driver", {}), names)).toBe(
      "أرجع أحمد الخطيب الغرض",
    );
    expect(bookingEventLine(event("driver_handed_money", "driver", { amountMinor: "2000" }), names)).toBe(
      "سجّل أحمد الخطيب أنه سلّم 2.000 د",
    );
    expect(bookingEventLine(event("owner_confirmed_money", "owner", { amountMinor: "2000" }), names)).toBe(
      "أكّد ورشة النجارة أنه استلم 2.000 د",
    );
    expect(bookingEventLine(event("owner_recorded_no_show", "owner", {}), names)).toBe(
      "سجّل ورشة النجارة أن السائق لم يحضر",
    );
    expect(bookingEventLine(event("driver_objected_no_show", "driver", {}), names)).toBe("اعترض أحمد الخطيب");
    expect(bookingEventLine(event("booking_rating_objected", "driver", {}), names)).toBe("اعترض أحمد الخطيب");
    expect(bookingEventLine(event("owner_confirmed_completion", "owner", {}), names)).toBe(
      "أكّد ورشة النجارة أن التوصيل اكتمل",
    );
    expect(bookingEventLine(event("owner_confirmed_arrival", "owner", {}), names)).toBe(
      "أكّد ورشة النجارة أن الغرض وصل",
    );
    expect(bookingEventLine(event("owner_confirmed_arrival", "owner", { receivedMinor: "500" }), names)).toBe(
      "أكّد ورشة النجارة أن الغرض وصل، وسجّل أن الزبون دفع 0.500 د",
    );
    expect(bookingEventLine(event("booking_rated", "owner", { stars: 5 }), names)).toBe(
      "قيّم ورشة النجارة السائق",
    );
    expect(
      bookingEventLine(event("owner_reported_problem", "owner", { reasonKey: "very_late" }), names),
    ).toBe("سجّل ورشة النجارة مشكلة: وصل متأخراً كثيراً");
    expect(
      bookingEventLine(
        event("owner_reported_not_arrived", "owner", { reasonKey: "customer_says_not_received" }),
        names,
      ),
    ).toBe("سجّل ورشة النجارة أن الغرض لم يصل: أفاد الزبون بأنه لم يستلم");
  });

  it("الانتقالات المحسومة بأسطر 3ج المولودة مع أحداثها، وقرار الإدارة وأحكامه", () => {
    expect(bookingEventLine(event("request_expired", "system", {}), names)).toBe("انتهى الطلب بلا رد");
    expect(bookingEventLine(event("auto_closed_completed", "system", {}), names)).toBe(
      "أُغلق الحجز تلقائيًا «مكتمل»",
    );
    expect(bookingEventLine(event("stale_not_completed", "system", {}), names)).toBe(
      "لم يُسجَّل أي إجراء حتى نهاية المهلة",
    );
    expect(bookingEventLine(event("moved_to_admin_stuck", "system", { reason: "stuck" }), names)).toBe(
      "انتقل الحجز إلى الإدارة (عالق)",
    );
    expect(bookingEventLine(event("no_show_settled", "system", {}), names)).toBe("ثبتت «لم يحضر»");
    expect(
      bookingEventLine(
        event("cancelled_by_project_suspension", "admin", { reason: "project_delivery_suspended" }),
        names,
      ),
    ).toBe("أُلغي الحجز لإيقاف حجز التوصيل");
    expect(
      bookingEventLine(event("booking_cancelled_driver_suspended", "admin", { reason: "بلاغ متكرر" }), names),
    ).toBe("أُلغي لإيقاف السائق: بلاغ متكرر");
    expect(
      bookingEventLine(
        event("proposal_dropped", "system", { fromSide: "driver", cause: "booking_closed" }),
        names,
      ),
    ).toBe("سقط اقتراح أحمد الخطيب لإغلاق الحجز");
    expect(
      bookingEventLine(event("admin_closed_booking", "admin", { note: "اتصل الطرفان وحُسم" }), names),
    ).toBe("قرار الإدارة: اتصل الطرفان وحُسم");
    expect(
      bookingEventLine(
        event("admin_no_show_decision", "admin", { decision: "uphold", note: "بعد تحقق" }),
        names,
      ),
    ).toBe("ثبّتت الإدارة «لم يحضر»");
    expect(
      bookingEventLine(event("admin_no_show_decision", "admin", { decision: "cancel", note: "خطأ" }), names),
    ).toBe("ألغت الإدارة «لم يحضر»");
  });

  it("الحدث المجهول يبقى رمزه الخام الصادق", () => {
    expect(bookingEventLine(event("future_kind", "driver", {}), names)).toBe("future_kind");
  });
});
