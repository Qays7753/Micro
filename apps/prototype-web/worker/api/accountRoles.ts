/**
 * Account role lifecycle (Post-Group 6 continuous completion — WS-251/DOC-041,
 * owner order 7593b9c4 §4 G01): the role-removal and draft-cancellation
 * behavior stated verbatim in the 2026-11-21 final decisions (ب — دورة الدور
 * Q5):
 *
 *   «كل دور يبدأ مسودة. … الإضافة من «حسابي» في أي وقت. إلغاء المسودة
 *   فوري. إزالة دور مفعّل بطلب: السائق لا يُزال دوره وعنده حجز جارٍ.
 *   المورد تُخفى إعلاناته فورًا وتُؤرشف. … السجلات المنتهية التي تخص
 *   الطرف الآخر تبقى باسم «مستخدم سابق».»
 *
 * Boundaries (owner order §4 G01 — hard):
 *  - NON-DESTRUCTIVE ONLY: a removal moves the profile to 'removed' and the
 *    supplier's listings to the pre-existing 'archived' status — no financial
 *    or history row is ever deleted; draft cancellation deletes rows that
 *    never left the owner's account (a draft profile/listing/evidence has no
 *    public or counterparty record).
 *  - The project-owner export/delete flow is NOT here: its destructive data
 *    boundary is unspecified, stays DEFERRED, and blocks nothing else.
 *  - Re-adding a role after removal is an unspecified recovery semantic: the
 *    save/submit paths refuse a removed profile honestly (409 role_removed).
 */

import { audit } from "../audit.ts";
import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { withDbTransaction } from "../db/db.ts";
import { LIVE_BOOKING_STATUSES_SQL } from "../application/delivery/driverStateViews.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 2: التبديل): دور المورد صار
 * من mk_*. mk_vendor بلا عمود دورة حياة — المسودة تُشتق من الإعلانات
 * (vendorStatus في authorization.ts): الصف وحده بلا إعلان غير مسودة =
 * مسودة «لم تكتمل بعد» (رحلة S-03/S-05 في الطريق)، وأول إعلان يُرسَل
 * (pending فما فوق) يفعّل الدور. */

/** ملف مورد الهوية في السوق الجديد — 404 حين لا صف. */
async function requireVendorRow(db: Db, identityId: string): Promise<{ id: string; went_live: boolean }> {
  const row = await db
    .prepare(
      "SELECT v.id, EXISTS(SELECT 1 FROM mk_listing l WHERE l.vendor_id = v.id AND l.status != 'draft') AS went_live " +
        "FROM mk_vendor v WHERE v.identity_id = ? LIMIT 1",
    )
    .bind(identityId)
    .first<{ id: string; went_live: number }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "no_supplier_profile" });
  return { id: String(row.id), went_live: Number(row.went_live) === 1 };
}

/** POST /api/account/roles/supplier/cancel-draft — «إلغاء المسودة فوري». */
export async function cancelSupplierDraft(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const now = nowMs();
  /* M-09 (أمر 26/12/2026): معاملة واحدة (withDbTransaction) تقفل صف المورد
   * FOR UPDATE أولاً، ثم تعيد فحص أنه مسودة (نشر إعلان متزامن يفعّل الدور
   * فلا يُمسح مورد حي)، ثم تمسح، ثم تكتب سطر التدقيق داخلها — إفشال أي
   * خطوة يترك البيانات كما كانت بلا حذف ناقص. */
  await withDbTransaction(db(ctx), async tx => {
    /* القفل أولاً بعبارة مجردة (لا فحص فرعي داخلها — لقطة العبارة نفسها
     * قد تعجز عن رؤية ما ارتُكب أثناء انتظار القفل)، ثم إعادة الفحص
     * بعبارة جديدة بعد القفل: نشر متزامن يفعّل الدور فيُرفض 409 قبل أي
     * حذف، فلا يُمسح مورد حي ولا إعلان منشور. */
    const locked = await tx
      .prepare("SELECT id FROM mk_vendor WHERE identity_id = ? LIMIT 1 FOR UPDATE")
      .bind(auth.identityId)
      .first<Record<string, unknown>>();
    if (locked === null) throw new HttpError(404, "not_found", { reason: "no_supplier_profile" });
    const vendor = await requireVendorRow(tx, auth.identityId);
    if (vendor.went_live) {
      // مكتمل وذهب للسوق يوماً — ليس مسودة؛ المسار الصادق هو إزالة الدور، لا
      // مسح صامت (نفس 409 القديم بالحالة المشتقة 'active').
      throw new HttpError(409, "conflict", { reason: "supplier_draft_required_status_active" });
    }
    /* صفوف مسودة وحدها: لم تترك الحساب قط (لا إعلان عام ولا سجل طرف آخر —
     * بلاغات السوق تستهدف إعلانات منشورة). يُمسح المحتوى بأبنائه ثم صفوف
     * المورد: أرقامه (إن كتبت يوماً) فصف mk_vendor نفسه. */
    const vendorId = vendor.id;
    await tx
      .prepare(
        "DELETE FROM mk_listing_media WHERE listing_id IN (SELECT id FROM mk_listing WHERE vendor_id = ? AND status = 'draft')",
      )
      .bind(vendorId)
      .run();
    await tx
      .prepare(
        "DELETE FROM mk_listing_option WHERE listing_id IN (SELECT id FROM mk_listing WHERE vendor_id = ? AND status = 'draft')",
      )
      .bind(vendorId)
      .run();
    await tx
      .prepare(
        "DELETE FROM mk_listing_tier WHERE listing_id IN (SELECT id FROM mk_listing WHERE vendor_id = ? AND status = 'draft')",
      )
      .bind(vendorId)
      .run();
    await tx
      .prepare(
        "DELETE FROM mk_listing_property_value WHERE listing_id IN (SELECT id FROM mk_listing WHERE vendor_id = ? AND status = 'draft')",
      )
      .bind(vendorId)
      .run();
    await tx.prepare("DELETE FROM mk_listing WHERE vendor_id = ? AND status = 'draft'").bind(vendorId).run();
    await tx.prepare("DELETE FROM mk_vendor_phone WHERE vendor_id = ?").bind(vendorId).run();
    await tx.prepare("DELETE FROM mk_vendor WHERE id = ?").bind(vendorId).run();
    await audit(
      tx,
      {
        actorIdentityId: auth.identityId,
        action: "supplier_draft_cancelled",
        objectType: "mk_vendor",
        objectId: vendorId,
        result: "success",
      },
      now,
    );
  });
  return jsonResponse({ ok: true, cancelled: "supplier_draft" });
}

/** POST /api/account/roles/driver/cancel-draft — «إلغاء المسودة فوري». */
export async function cancelDriverDraft(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const now = nowMs();
  /* M-09 (أمر 26/12/2026): معاملة واحدة (withDbTransaction) تقفل صف ملف
   * السائق FOR UPDATE أولاً، ثم تعيد فحص أنه مسودة (اعتماد متزامن يغير
   * الحالة فلا يُمسح ملف معتمد)، ثم تحذف الأدلة والمركبة والملف، ثم تكتب
   * سطر التدقيق داخلها — إفشال أي خطوة يترك البيانات كما كانت. */
  await withDbTransaction(db(ctx), async tx => {
    /* القفل أولاً بعبارة مجردة ثم إعادة قراءة الحالة بعبارة جديدة بعد
     * القفل — اعتماد متزامن يغير الحالة فيُرفض 409 قبل أي حذف. */
    const locked = await tx
      .prepare(
        "SELECT id FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE",
      )
      .bind(auth.identityId)
      .first<Record<string, unknown>>();
    if (locked === null) throw new HttpError(404, "not_found", { reason: "no_driver_profile" });
    const profile = await tx
      .prepare(
        "SELECT id, status FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      )
      .bind(auth.identityId)
      .first<Record<string, unknown>>();
    if (!profile) throw new HttpError(404, "not_found", { reason: "no_driver_profile" });
    const status = String(profile.status);
    if (status !== "draft") {
      throw new HttpError(409, "conflict", { reason: `driver_draft_required_status_${status}` });
    }
    const profileId = String(profile.id);
    // Draft-only rows: evidence/vehicle rows of a never-approved application
    // never reached any counterparty (driver surfaces require 'approved').
    await tx.prepare("DELETE FROM driver_evidence WHERE driver_profile_id = ?").bind(profileId).run();
    await tx.prepare("DELETE FROM driver_vehicle WHERE driver_profile_id = ?").bind(profileId).run();
    await tx.prepare("DELETE FROM driver_profile WHERE id = ?").bind(profileId).run();
    await audit(
      tx,
      {
        actorIdentityId: auth.identityId,
        action: "driver_draft_cancelled",
        objectType: "driver_profile",
        objectId: profileId,
        result: "success",
      },
      now,
    );
  });
  return jsonResponse({ ok: true, cancelled: "driver_draft" });
}

/** POST /api/account/roles/supplier/remove — «المورد تُخفى إعلاناته فورًا وتُؤرشف».
 *
 * سلوك الحذف نفسه على mk_* (أمر الخطوة 2 بنمط سطر accountDelete):
 * إعلاناته ← 'deleted' (الحالة النهائية الحافظة للصفوف — بديل 'archived'
 * القديم)، وحفظه (mk_saved)، وتنبيهاته (mk_user_market_state)، ورقم
 * المورد (mk_vendor_phone) تُمسح. صف mk_vendor نفسه يبقى: مفاتيح
 * الإعلانات المحذوفة تشير إليه (نفس دور شاهد القبر الذي كان لصف
 * supplier_profile المُعلّم removed) — والأثر الظاهر الموثّق انحرافًا
 * مقترحًا (MK-32): المواصفة الجديدة بلا إزالة دور مورد ولا حالة removed
 * تُشتق، فبطاقة «أدوارك» تُظهر المورد بعد الإزالة كما كانت. */
export async function removeSupplierRole(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const vendor = await requireVendorRow(db(ctx), auth.identityId);
  if (!vendor.went_live) {
    // المسودة (لا إعلان غير مسودة) — المسار الصادق لها إلغاء المسودة نفسه.
    throw new HttpError(409, "conflict", { reason: "draft_use_cancel_draft" });
  }
  const existing = await db(ctx)
    .prepare("SELECT removed_at FROM mk_vendor WHERE id = ?")
    .bind(vendor.id)
    .first<{ removed_at: number | null }>();
  if (existing !== null && existing.removed_at !== null) {
    /* M-15: الدور مُزال أصلاً — إزالة ثانية صادقة 409 (نمط السائق). */
    throw new HttpError(409, "conflict", { reason: "already_removed" });
  }
  const now = nowMs();
  const vendorId = vendor.id;
  /* M-15 (أمر market-part1): إخفاء الإعلانات (deleted — الحالة النهائية
   * الحافظة للصفوف) ومسح رقم المورد وضبط removed_at وسطر التدقيق في
   * معاملة واحدة (db.batch). المحفوظات (mk_saved) وحالة السوق للشخص
   * (mk_user_market_state — قراءة نصيحة الأمان ودعوة التثبيت) للشخص لا
   * للمورد فلا تُمسّان هنا (كانتا تُمسحان فيختفي ما حفظه كمشترٍ) — يبقى
   * مسحهما عند حذف الحساب وحده. */
  await db(ctx).batch([
    db(ctx)
      .prepare(
        "UPDATE mk_listing SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?), updated_at = ? " +
          "WHERE vendor_id = ? AND status != 'deleted'",
      )
      .bind(now, now, vendorId),
    db(ctx).prepare("DELETE FROM mk_vendor_phone WHERE vendor_id = ?").bind(vendorId),
    db(ctx).prepare("UPDATE mk_vendor SET removed_at = ? WHERE id = ?").bind(now, vendorId),
    db(ctx)
      .prepare(
        "INSERT INTO network_audit_event (actor_identity_id, action, object_type, object_id, result, created_at, meta_json) " +
          "VALUES (?, ?, ?, ?, ?, ?, NULL)",
      )
      .bind(auth.identityId, "supplier_role_removed", "mk_vendor", vendorId, "success", now),
  ]);
  return jsonResponse({ ok: true, removed: "supplier" });
}

/** POST /api/account/roles/driver/remove — «السائق لا يُزال دوره وعنده حجز جارٍ». */
/* M-14 (الأمر phase4-final): شرط مبلغ التحصيل غير المسوّى ورسالتاه —
 * ثابت واحد تستعمله إزالة دور السائق وحذف الحساب معاً (المالك 27/12):
 * السائق لا يحذف حسابه وهو ممسك مبلغاً، ومبلغ الصفر مستثنى. */
export const DRIVER_UNSETTLED_MONEY_CONDITION =
  "cod_received_minor IS NOT NULL AND cod_received_minor <> '0' AND (cod_handed_at IS NULL OR cod_confirmed_at IS NULL)";
export const DRIVER_UNSETTLED_MONEY_REMOVE_MESSAGE =
  "لا يمكنك إزالة دور السائق الآن، لأن لديك مبلغاً لم يُسلَّم أو لم يُؤكَّد استلامه. أتمم تسويته مع صاحب المشروع أولاً.";
export const DRIVER_UNSETTLED_MONEY_DELETE_MESSAGE =
  "لا يمكنك حذف حسابك الآن، لأن لديك مبلغاً لم يُسلَّم أو لم يُؤكَّد استلامه. أتمم تسويته مع صاحب المشروع أولاً.";

export async function removeDriverRole(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const now = nowMs();
  /* M-14 (أمر 26/12/2026): الفحص والإزالة في معاملة واحدة تقفل صف السائق
   * FOR UPDATE — الحالات السبع الحية والمبلغ غير المسوّى يمنعان الإزالة
   * (كانت ثلاث حالات فقط تُفحص خارج معاملة، فيفوز السائق بإزالة دوره
   * والغرض أو المال معه). الإرسال والقبول يقفلان الصف FOR SHARE من
   * الجهة الأخرى فلا يمر حجز لسائق مُزال. */
  await withDbTransaction(db(ctx), async tx => {
    const profile = await tx
      .prepare(
        "SELECT id, status FROM driver_profile WHERE identity_id = ? ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE",
      )
      .bind(auth.identityId)
      .first<Record<string, unknown>>();
    if (!profile) throw new HttpError(404, "not_found", { reason: "no_driver_profile" });
    const status = String(profile.status);
    if (status === "draft") throw new HttpError(409, "conflict", { reason: "draft_use_cancel_draft" });
    if (status === "removed") throw new HttpError(409, "conflict", { reason: "already_removed" });
    if (status !== "approved") {
      throw new HttpError(409, "conflict", { reason: `driver_approved_required_status_${status}` });
    }
    const profileId = String(profile.id);
    /* الحجز الحي بمعناه الأوسع (القائمة المشتركة نفسها التي يحرس بها حذف
     * الحساب): مع السائق أو تعذّر أو مُسلّم أو لدى الإدارة — كلها تمنع. */
    const live = await tx
      .prepare(
        `SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND status IN ${LIVE_BOOKING_STATUSES_SQL}`,
      )
      .bind(profileId)
      .first<Record<string, unknown>>();
    if (Number(live?.n ?? 0) > 0) {
      /* M-14: رمز ورسالة لكل سبب — الرسالة تُعرض للسائق (برمز مستقل لا
       * conflict عام). */
      throw new HttpError(409, "driver_has_live_booking", {
        reason: "driver_has_live_booking",
        message: "لا يمكنك إزالة دور السائق الآن: لديك حجز قائم لم يكتمل. أكمله أولاً ثم أزل دورك.",
      });
    }
    /* مبلغ تحصيل غير مسوّى — نفس شرط الإدارة (driverAdminDrivers) ويمنع
     * حتى بعد اكتمال الحجز؛ مبلغ الصفر مستثنى. M-14 (phase4): الشرط
     * والرسالة في ثابتَين مشتركَين تستعملهما إزالة الدور وحذف الحساب. */
    const unsettled = await tx
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id = ? AND " +
          DRIVER_UNSETTLED_MONEY_CONDITION,
      )
      .bind(profileId)
      .first<Record<string, unknown>>();
    if (Number(unsettled?.n ?? 0) > 0) {
      throw new HttpError(409, "driver_has_unsettled_money", {
        reason: "driver_has_unsettled_money",
        message: DRIVER_UNSETTLED_MONEY_REMOVE_MESSAGE,
      });
    }
    await tx
      .prepare(
        "UPDATE driver_profile SET status = 'removed', removed_at = ?, accepting_new = 0, updated_at = ? WHERE id = ?",
      )
      .bind(now, now, profileId)
      .run();
    await audit(
      tx,
      {
        actorIdentityId: auth.identityId,
        action: "driver_role_removed",
        objectType: "driver_profile",
        objectId: profileId,
        result: "success",
      },
      now,
    );
  });
  return jsonResponse({ ok: true, removed: "driver" });
}
