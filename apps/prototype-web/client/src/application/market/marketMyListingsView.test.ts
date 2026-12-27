/**
 * اختبار مشتقات عرض إعلاناتي النقية (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 3): «ملف نقي مختبَر لمشتقات العرض» —
 * التبويب والمجموعة والافتراضي والـmeta بحسب الحالة وجدول أزرار الصف
 * (3.1) كاملاً حرفياً: الزر السريع واحد لكل حالة والباقي في «⋯» بالترتيب
 * المذكور و«احذف» آخره، ولا أزرار للموقوف إدارياً.
 */
import { describe, expect, it } from "vitest";
import {
  defaultTab,
  metaLinesOf,
  moreActionsOf,
  quickActionOf,
  rowOpensEditor,
  statusKeyOf,
  statusToneOf,
  tabOfStatus,
  type MyListingsAction,
} from "./marketMyListingsView";
import type { MyListingRowDto } from "./marketMyListings";

const row = (status: string): MyListingRowDto => ({
  id: "lst_1",
  listingNo: 20931,
  title: "كراتين شحن مضلعة",
  status,
  revisionStatus: "none",
  priceMode: "fixed",
  price: "12.500",
  showFrom: false,
  unitId: "carton",
  unitOther: null,
  coverUrl: null,
  reason: null,
  hiddenAt: null,
  hideInDays: null,
  updatedAt: 1,
  stats30: { views: 0, contacts: 0 },
});

describe("مشتقات عرض إعلاناتي (S-01 جدول 3.1)", () => {
  it("المجموعة والافتراضي: «تحتاج إجراء» إن لم يكن صفراً وإلا «منشورة»", () => {
    expect(tabOfStatus("published")).toBe("published");
    expect(tabOfStatus("needs_edit")).toBe("action");
    expect(tabOfStatus("rejected")).toBe("action");
    expect(tabOfStatus("needs_confirm")).toBe("action");
    expect(tabOfStatus("hidden")).toBe("action");
    expect(tabOfStatus("pending")).toBe("review");
    expect(tabOfStatus("draft")).toBe("drafts");
    expect(tabOfStatus("paused")).toBe("paused");
    expect(tabOfStatus("admin_suspended")).toBe("paused");
    expect(defaultTab({ needsAction: 0 })).toBe("published");
    expect(defaultTab({ needsAction: 3 })).toBe("action");
  });

  it("تسميات الحالات ونغمات الشارات (2.1.10)", () => {
    expect(statusKeyOf("draft")).toBe("mk.ml.status_draft");
    expect(statusKeyOf("admin_suspended")).toBe("mk.ml.status_admin");
    expect(statusKeyOf("published")).toBe("mk.ml.status_published");
    expect(statusToneOf("draft")).toBe("neutral");
    expect(statusToneOf("pending")).toBe("info");
    expect(statusToneOf("needs_edit")).toBe("waiting");
    expect(statusToneOf("rejected")).toBe("problem");
    expect(statusToneOf("published")).toBe("done");
    expect(statusToneOf("needs_confirm")).toBe("waiting");
    expect(statusToneOf("hidden")).toBe("waiting");
    expect(statusToneOf("paused")).toBe("neutral");
    expect(statusToneOf("admin_suspended")).toBe("problem");
  });

  it("الزر السريع واحد لكل حالة (3.1) — ولا شيء لقيد المراجعة والإدارة", () => {
    expect(quickActionOf("published")).toBe<MyListingsAction>("quick_update");
    expect(quickActionOf("needs_confirm")).toBe<MyListingsAction>("confirm");
    expect(quickActionOf("hidden")).toBe<MyListingsAction>("republish");
    expect(quickActionOf("needs_edit")).toBe<MyListingsAction>("edit_resend");
    expect(quickActionOf("rejected")).toBe<MyListingsAction>("edit_resend");
    expect(quickActionOf("draft")).toBe<MyListingsAction>("complete");
    expect(quickActionOf("paused")).toBe<MyListingsAction>("restore");
    expect(quickActionOf("pending")).toBeNull();
    expect(quickActionOf("admin_suspended")).toBeNull();
  });

  it("قائمة «⋯» بالترتيب المذكور و«احذف» آخرها — وبلا أزرار للإدارة", () => {
    expect(moreActionsOf("published")).toEqual(["confirm", "edit", "share", "pause", "delete"]);
    expect(moreActionsOf("needs_confirm")).toEqual(["quick_update", "edit", "pause", "delete"]);
    expect(moreActionsOf("hidden")).toEqual(["edit", "delete"]);
    expect(moreActionsOf("pending")).toEqual(["edit", "withdraw", "delete"]);
    expect(moreActionsOf("needs_edit")).toEqual(["delete"]);
    expect(moreActionsOf("rejected")).toEqual(["delete"]);
    expect(moreActionsOf("draft")).toEqual(["delete"]);
    expect(moreActionsOf("paused")).toEqual(["edit", "delete"]);
    expect(moreActionsOf("admin_suspended")).toEqual([]);
    for (const actions of ["published", "needs_confirm", "pending", "paused"].map(moreActionsOf)) {
      expect(actions[actions.length - 1]).toBe("delete");
    }
  });

  it("meta بحسب الحالة (2.1.9): الإحصاء للمنشور والمحتاج تأكيداً والعداد والسبب", () => {
    expect(metaLinesOf(row("published")).map(line => line.kind)).toEqual(["stats"]);
    expect(metaLinesOf(row("needs_confirm")).map(line => line.kind)).toEqual(["stats", "hide_in"]);
    expect(metaLinesOf(row("hidden")).map(line => line.kind)).toEqual(["hidden_at"]);
    expect(metaLinesOf(row("needs_edit")).map(line => line.kind)).toEqual(["reason"]);
    expect(metaLinesOf(row("rejected")).map(line => line.kind)).toEqual(["reason"]);
    expect(metaLinesOf(row("admin_suspended")).map(line => line.kind)).toEqual(["reason"]);
    expect(metaLinesOf(row("draft")).map(line => line.kind)).toEqual(["edited"]);
    expect(metaLinesOf(row("pending"))).toHaveLength(0);
  });

  it("ضغط الصف: المحرر للمسودة والتفاصيل بعرض المالك لما عداها", () => {
    expect(rowOpensEditor("draft")).toBe(true);
    expect(rowOpensEditor("published")).toBe(false);
    expect(rowOpensEditor("hidden")).toBe(false);
  });

  /* سوق-68 (أمر باقي السوق 27/12/2026): اختبار بجدول على كل الحالات —
   * الأفعال الظاهرة (السريع وقائمة «⋯») مطابقة لجدول 3.1 [قرار 11]. */
  it("سوق-68: جدول 3.1 — الزر السريع وأفعال «⋯» لكل حالة", () => {
    expect(quickActionOf("published")).toBe("quick_update");
    expect(quickActionOf("needs_confirm")).toBe("confirm");
    expect(quickActionOf("hidden")).toBe("republish");
    expect(quickActionOf("needs_edit")).toBe("edit_resend");
    expect(quickActionOf("rejected")).toBe("edit_resend");
    expect(quickActionOf("draft")).toBe("complete");
    expect(quickActionOf("paused")).toBe("restore");
    expect(quickActionOf("pending")).toBeNull();
    expect(quickActionOf("admin_suspended")).toBeNull();
    expect(moreActionsOf("published")).toEqual(["confirm", "edit", "share", "pause", "delete"]);
    expect(moreActionsOf("needs_confirm")).toEqual(["quick_update", "edit", "pause", "delete"]);
    expect(moreActionsOf("hidden")).toEqual(["edit", "delete"]);
    expect(moreActionsOf("pending")).toEqual(["edit", "withdraw", "delete"]);
    expect(moreActionsOf("needs_edit")).toEqual(["delete"]);
    expect(moreActionsOf("rejected")).toEqual(["delete"]);
    expect(moreActionsOf("draft")).toEqual(["delete"]);
    expect(moreActionsOf("paused")).toEqual(["edit", "delete"]);
    /* الموقوف من الإدارة: بلا أفعال والسبب ظاهر في الصف. */
    expect(moreActionsOf("admin_suspended")).toEqual([]);
  });
});
