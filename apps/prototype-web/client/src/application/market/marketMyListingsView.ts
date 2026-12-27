/**
 * مشتقات عرض إعلاناتي النقية (سوق Micro — الموجة 5، أمر
 * docs/market/orders/wave-5.md الخطوة 3): «ملف نقي مختبَر لمشتقات
 * العرض: التبويب والمجموعة والـmeta بحسب الحالة (جدول أزرار الصف 3.1)،
 * والافتراضي "تحتاج إجراء" إن لم يكن صفراً وإلا "منشورة"» — مدخل نقية
 * بلا JSX ولا HTTP ولا تخزين؛ اختبارها المباشر في ملفها.
 */

import type { MyListingRowDto, MyListingsTabId } from "./marketMyListings.ts";
import { t, tf } from "./strings";

/** سوق-67 (أمر باقي السوق): صيغة الأيام — 1 «يوم واحد»، 2 «يومين»،
 * 3-10 «{N} أيام»، 11+ «{N} يوماً»، والمئات الصحيحة «يوم» (100 يوم). */
export function formatMarketDays(count: number): string {
  /* trunc لا floor: العدّ الصحيح للأيام (الموجبة دوماً) بلا Math.floor المحظور. */
  const n = Math.max(1, Math.trunc(count));
  if (n === 1) return t("mk.ml.days_one");
  if (n === 2) return t("mk.ml.days_two");
  const lastTwo = n % 100;
  if (lastTwo === 0) return t("mk.ml.days_hundred");
  if (lastTwo >= 3 && lastTwo <= 10) return tf("mk.ml.days_few", { N: String(n) });
  return tf("mk.ml.days_many", { N: String(n) });
}

/** سوق-67: الكميات بلا أصفار كسر زائدة («10» و«2.5») — الكميات وحدها
 * لا الأسعار (12.500 د صحيح كما هو). */
export function formatMarketQuantity(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (Number.isInteger(value)) return String(value);
  return String(value).replace(/0+$/, "").replace(/\.$/, "");
}

import type { MkStringKey } from "./strings";

/** معرّف فعل الصف/القائمة — الأزرار نفسها التي تختارها الصفحة. */
export type MyListingsAction =
  | "confirm"
  | "quick_update"
  | "republish"
  | "restore"
  | "edit_resend"
  | "complete"
  | "edit"
  | "withdraw"
  | "share"
  | "pause"
  | "delete"
  | "add";

/** التبويب الذي يجمع الحالة (3.1 — المواصفة الجزء 7). */
export function tabOfStatus(status: string): MyListingsTabId {
  if (status === "published") return "published";
  if (status === "needs_edit" || status === "rejected" || status === "needs_confirm" || status === "hidden") {
    return "action";
  }
  if (status === "pending") return "review";
  if (status === "draft") return "drafts";
  return "paused";
}

/** التبويب الافتراضي: «تحتاج إجراء» إن لم يكن صفراً، وإلا «منشورة» (S-01). */
export function defaultTab(tabs: { needsAction: number }): MyListingsTabId {
  return tabs.needsAction > 0 ? "action" : "published";
}

/** مفتاح تسمية الحالة (3.1). */
export function statusKeyOf(status: string): MkStringKey {
  return (
    {
      draft: "mk.ml.status_draft",
      pending: "mk.ml.status_pending",
      needs_edit: "mk.ml.status_needs_edit",
      rejected: "mk.ml.status_rejected",
      published: "mk.ml.status_published",
      needs_confirm: "mk.ml.status_needs_confirm",
      hidden: "mk.ml.status_hidden",
      paused: "mk.ml.status_paused",
      admin_suspended: "mk.ml.status_admin",
    } as Record<string, MkStringKey>
  )[status];
}

/** نغمة شارة الحالة (2.1.10): neutral/info/waiting/problem/done. */
export function statusToneOf(status: string): "neutral" | "info" | "waiting" | "problem" | "done" {
  if (status === "draft") return "neutral";
  if (status === "pending") return "info";
  if (status === "needs_edit") return "waiting";
  if (status === "rejected") return "problem";
  if (status === "published") return "done";
  if (status === "needs_confirm") return "waiting";
  if (status === "hidden") return "waiting";
  if (status === "paused") return "neutral";
  return "problem"; // admin_suspended
}

/** الزر السريع الواحد بحسب الحالة (3.1) — أو لا شيء. */
export function quickActionOf(status: string): MyListingsAction | null {
  if (status === "published") return "quick_update";
  if (status === "needs_confirm") return "confirm";
  if (status === "hidden") return "republish";
  if (status === "needs_edit" || status === "rejected") return "edit_resend";
  if (status === "draft") return "complete";
  if (status === "paused") return "restore";
  return null; // pending وadmin_suspended — لا زر سريع
}

/** أفعال قائمة «⋯» بحسب الحالة بالترتيب المذكور — «احذف» آخرها (قرار 11). */
export function moreActionsOf(status: string): MyListingsAction[] {
  if (status === "published") {
    return ["confirm", "edit", "share", "pause", "delete"];
  }
  if (status === "needs_confirm") {
    return ["quick_update", "edit", "pause", "delete"];
  }
  if (status === "hidden") return ["edit", "delete"];
  if (status === "pending") return ["edit", "withdraw", "delete"];
  if (status === "needs_edit" || status === "rejected") return ["delete"];
  if (status === "draft") return ["delete"];
  if (status === "paused") return ["edit", "delete"];
  return []; // admin_suspended — لا أزرار (السبب ظاهر في الصف)
}

/** وصف أسطر الـmeta بحسب الحالة (S-01 2.1.9) — تُصاغ في الصفحة بـtf(). */
export interface MetaLine {
  /** سطر إحصاء المشاهدات/التواصل (منشور ويحتاج تأكيد التوفر). */
  kind: "stats" | "hide_in" | "hidden_at" | "reason" | "edited";
}

export function metaLinesOf(row: MyListingRowDto): MetaLine[] {
  const lines: MetaLine[] = [];
  if (row.status === "published" || row.status === "needs_confirm") {
    lines.push({ kind: "stats" });
    /* سوق-16 (أمر market-part1): سبب قرار نسخة فوق منشور — «السبب: {السبب}»
     * تحت الشارة في صف «منشورة» أيضاً (reason من الخادم لكل صف فيه سبب). */
    if (row.reason !== null) {
      lines.push({ kind: "reason" });
    }
  }
  if (row.status === "needs_confirm") {
    lines.push({ kind: "hide_in" });
  } else if (row.status === "hidden") {
    lines.push({ kind: "hidden_at" });
  } else if (row.status === "needs_edit" || row.status === "rejected" || row.status === "admin_suspended") {
    lines.push({ kind: "reason" });
  } else if (row.status === "draft") {
    lines.push({ kind: "edited" });
  }
  return lines;
}

/** المفتاح القانوني لكل تبويب (تسميته وأعداد الفارغ). */
export const TAB_KEYS: Record<MyListingsTabId, MkStringKey> = {
  published: "mk.ml.tab_published",
  action: "mk.ml.tab_action",
  review: "mk.ml.tab_review",
  drafts: "mk.ml.tab_drafts",
  paused: "mk.ml.tab_paused",
};

/** مفتاح جملة التبويب الفارغ (S-01 الحالات). */
export const TAB_EMPTY_KEYS: Record<MyListingsTabId, MkStringKey> = {
  published: "mk.ml.empty_published",
  action: "mk.ml.empty_action",
  review: "mk.ml.empty_review",
  drafts: "mk.ml.empty_drafts",
  paused: "mk.ml.empty_paused",
};

/** مفتاح كل فعل (تسمية الزر). */
export const ACTION_KEYS: Record<MyListingsAction, MkStringKey> = {
  confirm: "mk.ml.action_confirm",
  quick_update: "mk.ml.action_quick_update",
  republish: "mk.ml.action_republish",
  restore: "mk.ml.action_restore",
  edit_resend: "mk.ml.action_edit_resend",
  complete: "mk.ml.action_complete",
  edit: "mk.ml.action_edit",
  withdraw: "mk.ml.action_withdraw",
  share: "mk.ml.action_share",
  pause: "mk.ml.action_pause",
  delete: "mk.ml.action_delete",
  add: "mk.ml.action_add",
};

/** هل يفتح ضغط الصف المحرر (المسودة: S-05) أم التفاصيل بعرض المالك؟ */
export function rowOpensEditor(status: string): boolean {
  return status === "draft";
}
