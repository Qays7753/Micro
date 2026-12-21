/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): حذف الحساب. النمط الصادق
 * نفسه الذي يمشي عليه المستودع كله (دورة الدور + دورة حياة المشروع):
 *  - **حجز جارٍ يمنع الحذف** (حماية الطرف الآخر: لا إلغاء تلقائي أبدًا —
 *    أكمل الحجز أو صفِّه أولاً). الجاري هنا أوسع من إزالة الدور: كل حالة
 *    غير نهائية (awaiting_driver/awaiting_price_approval/confirmed/
 *    with_driver/delivery_failed/delivered/with_admin) — فالحساب أشد
 *    تدميراً من الدور فيستحق الحماية الأوسع.
 *  - **البيانات المالية لمانج الخادمية لا تُمسحت إلا بتصدير مُتحقق** —
 *    هضم تصدير حال (من GET /api/account/mange/export) يُقبل مع الطلب
 *    ويُتحقق داخل معاملة الحذف نفسها (SRV-07)؛ لا مشروع مانج → لا هضم
 *    مطلوب.
 *  - **كلمة تأكيد مكتوبة حرفياً** «حذف حسابي» — لا حذف بالخطأ أبدًا.
 *
 * ما يُحذف وما يبقى (الحدود الصادقة):
 *  - يُحذف (خاص بالمحسوب وحده): بيانات مانج المالية بجداولها كلها
 *    (deleteManageProject — المسار الوحيد المسموح له مس صفوف الدفتر)،
 *    مساحات عمله تُكتب عليها شواهد القبر (deleted_at — نفس نمط دورة حياة
 *    المشروع) وعضوياته، روابط Manage المرتبطة به، إشعاراته، اشتراكات
 *    Web Push، جلساته كلها (خروج فوري من كل جهاز)، موافقته وقيده اليومي
 *    على «اسأل Micro»، محفوظاته في السوق، عضوية الإدارة إن كان مشرفاً؛
 *    وسوقه الخاص به كذلك (أمر ما قبل الإطلاق 2.1/SYS-04): تنبيهات
 *    إعلاناته (mk_notification) وموقعه (mk_user_location).
 *  - تُقنَّع حذفُه (سجلات مشتركة تبقى للطرف الآخر): ملفات السائق كلها
 *    صار removed (قناع «مستخدم سابق» على وجه صاحب المشروع)، وإعلانات
 *    المورد تُخفى وتُؤرشف (لا تُحذف أبدًا)، وشواهد قبر مساحات العمل
 *    تُقنّع اسم المالك على وجه السائق (bookingViews)؛ وسجل وصول المورد
 *    (mk_reachability — أمر 2.1/MK-39) يبقى للطرفين إشارة جودة بلا مسح،
 *    وهوية محدثه تُقنّع «مستخدم محذوف» عند أي عرض إداري (الهوية شاهد قبر
 *    — لا اسم ولا بريد بعده).
 *  - يبقى (سجلات مشتركة/تدقيق لا تُمس): الحجوزات وأحداثها وحالات
 *    الإدارة وتقييماتها بكل ما يستشيرها، الوسائط (تستعملها السجلات
 *    المشتركة — تنظيف وسائط الإعلانات المحذوفة مهمة مجدولة بعد 30 يومًا
 *    بلا مرجع آخر، أمر 2.2)، سجل التدقيق الملحقي، بلاغات السوق (دليل
 *    إساءة)، كشوف كشف الأرقام (سجل خصوصية للطرفين)، سجل الوصولية
 *    (مشترك — أعلاه)، إيقافات الهوية، صف network_identity
 *    كشف الأرقام (سجل خصوصية للطرفين)، إيقافات الهوية، صف network_identity
 *    نفسه (شاهد القبر: مفتاح المفاتيح الأجنبية للسجلات المشتركة،
 *    وفرادة google_sub تمنع حساباً مكرراً — العائد بجوجل نفسها يعود إلى
 *    قوقعة فارغة: بلا بيانات ولا أدوار ولا جلسات ولا تنبيهات سوق ولا موقع).
 *  - بيانات الجهاز المحلية لا يمسها هذا المسار إطلاقاً — لها «ابدأ من
 *    جديد» في الإعدادات.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { rawSqlOf } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { audit } from "../audit.ts";
import { deleteManageProject } from "../application/manage/exportDelete.js";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** The explicit confirmation token — the same phrase the UI's field shows. */
export const ACCOUNT_DELETE_CONFIRM_TOKEN = "حذف حسابي";

/** كل حالة غير نهائية (المنتهية: completed, not_completed, cancelled,
 * driver_declined, expired — بقيّة الحالات الاثنتي عشرة جارية بأي معنى
 * للطرف الآخر: طلب معلق أو قرار منتظر أو تنفيذ جارٍ أو تسوية مفتوحة أو
 * بلاغ عند الإدارة). */
const LIVE_BOOKING_STATUSES =
  "('awaiting_driver','awaiting_price_approval','confirmed','with_driver','delivery_failed','delivered','with_admin')" as const;

interface DeleteCounts {
  manageProjectTables: number;
  workspacesTombstoned: number;
  projectsTombstoned: number;
  workspaceMembersRemoved: number;
  manageLinksRemoved: number;
  notificationsDeleted: number;
  pushSubscriptionsDeleted: number;
  sessionsDeleted: number;
  askConsentDeleted: number;
  askUsageDeleted: number;
  savedItemsDeleted: number;
  adminMembershipDeleted: number;
  favoritesDeleted: number;
  projectProfilesDeleted: number;
  routeRequestsDeleted: number;
  /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 2: التبديل): سلوك الحذف
   * نفسه على mk_* — إعلاناته ← deleted، وحفظه (mk_saved)، وتنبيهاته
   * (mk_user_market_state)، ورقم المورد (mk_vendor_phone). */
  marketListingsDeleted: number;
  vendorPhonesDeleted: number;
  marketStateDeleted: number;
  /* أمر ما قبل الإطلاق 2.1 (SYS-04): تنبيهات إعلانات السوق (mk_notification)
   * وموقع الحساب في السوق (mk_user_location) — خاص بالمحسوب وحده. */
  marketNotificationsDeleted: number;
  marketLocationDeleted: number;
  driverProfilesTombstoned: number;
}

async function countChanged(result: { meta?: { changes?: number } } | undefined): Promise<number> {
  return Number(result?.meta?.changes ?? 0);
}

/**
 * POST /api/account/delete — حذف الحساب بحدوده الصادقة. متطلب واحد لكل
 * حد: الحجوزات الجارية صفراً (الوجهان معاً)، وكلمة «حذف حسابي» حرفياً،
 * وهضم تصدير مانج حال إن وُجد مشروع مانج. لا idempotency مزدوجة: كل
 * كتابة أمر موثق (command) فإعادة النداء بمفتاح التكرار نفسه تُعيد الرد
 * نفسه لا تكرر الحذف.
 */
export async function deleteAccount(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as {
    confirm?: unknown;
    mangeExportDigest?: unknown;
  };
  if (body.confirm !== ACCOUNT_DELETE_CONFIRM_TOKEN) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_token_required",
      message: "التأكيد يحتاج كتابة عبارة «حذف حسابي» نفسها — لا حذف بالخطأ أبدًا.",
    });
  }
  const identityId = auth.identityId;

  /* الحماية: حجز جارٍ (بأي وجه) يمنع الحذف — أكمِل أو صفِّ أولاً. */
  const ongoing = await db(ctx)
    .prepare(
      "SELECT COUNT(*) AS n FROM delivery_booking b " +
        "WHERE (b.requester_identity_id = ? OR b.driver_profile_id IN (SELECT id FROM driver_profile WHERE identity_id = ?) " +
        "OR b.project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)) " +
        `AND b.status IN ${LIVE_BOOKING_STATUSES}`,
    )
    .bind(identityId, identityId, identityId)
    .first<{ n: number }>();
  if (Number(ongoing?.n ?? 0) > 0) {
    throw new HttpError(409, "conflict", {
      reason: "ongoing_booking_blocks_deletion",
      message:
        "لا يمكن حذف الحساب الآن — لديك حجز جارٍ. أكمله أو صفِّه أولًا؛ الحذف لا يلغي حجزًا تلقائيًا أبدًا.",
    });
  }

  /* بيانات مانج الخادمية: التصدير أولاً (هضم حال) — المسار الوحيد المسموح
   * له مس صفوف الدفتر يتحقق من الهضم داخل معاملته. */
  const sql = rawSqlOf(ctx.env);
  const manageProjectRows = await sql`SELECT id FROM project WHERE owner_account_id = ${identityId}`;
  const manageProjectId = manageProjectRows[0] as { id: string } | undefined;
  if (manageProjectId !== undefined) {
    if (typeof body.mangeExportDigest !== "string" || body.mangeExportDigest.length === 0) {
      throw new HttpError(409, "conflict", {
        reason: "export_required",
        message: "عندك بيانات مانج مالية على الخادم — صدّرها أولًا ثم أكّد حذف الحساب.",
      });
    }
    try {
      await deleteManageProject(sql, String(manageProjectId.id), {
        expectedDigest: body.mangeExportDigest,
      });
    } catch (error) {
      if (/project_already_deleted/.test(String(error))) {
        /* سبق حذفه — مسار الحساب يكمل؛ لا مشروع مانج بعد الآن. */
      } else if (/export_digest_mismatch/.test(String(error))) {
        throw new HttpError(409, "conflict", {
          reason: "export_required",
          message: "بيانات مانج تغيّرت منذ تصديرك — صدّرها من جديد ثم أكّد حذف الحساب.",
        });
      } else {
        throw error;
      }
    }
  }

  const now = nowMs();
  const database = db(ctx);
  const counts: DeleteCounts = {
    manageProjectTables: manageProjectId === undefined ? 0 : 14,
    workspacesTombstoned: 0,
    projectsTombstoned: 0,
    workspaceMembersRemoved: 0,
    manageLinksRemoved: 0,
    notificationsDeleted: 0,
    pushSubscriptionsDeleted: 0,
    sessionsDeleted: 0,
    askConsentDeleted: 0,
    askUsageDeleted: 0,
    savedItemsDeleted: 0,
    adminMembershipDeleted: 0,
    favoritesDeleted: 0,
    projectProfilesDeleted: 0,
    routeRequestsDeleted: 0,
    marketListingsDeleted: 0,
    vendorPhonesDeleted: 0,
    marketStateDeleted: 0,
    marketNotificationsDeleted: 0,
    marketLocationDeleted: 0,
    driverProfilesTombstoned: 0,
  };

  /* شواهد القبر للمساحات (تقود قناع «مستخدم سابق» على وجه السائق) وإزالة
   * العضويات (مساحاته ومساحات غيره إن كان عضواً). */
  counts.workspacesTombstoned = await countChanged(
    await database
      .prepare(
        "UPDATE workspace SET deleted_at = ?, deleted_by = ? WHERE created_by_identity_id = ? AND deleted_at IS NULL",
      )
      .bind(now, identityId, identityId)
      .run(),
  );
  /* شواهد قبر المشاريع الموحدة (الهجرة 0028) — مالك v2 قد لا يملك مساحة
   * v1 أصلاً فمشروعه الموحد هو قبره الوحيد، وهو ما يفعّل القناع لسجلات
   * السائق المشتركة (bookingViews يقرأ المساحات والمشاريع معاً). الصف
   * يبقى (مفاتيح الحجوزات المشتركة) وعملياته النشيطة تبقى مكتملة. */
  counts.projectsTombstoned = await countChanged(
    await database
      .prepare(
        "UPDATE network_project SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE owner_identity_id = ? AND deleted_at IS NULL",
      )
      .bind(now, identityId, now, identityId)
      .run(),
  );
  counts.workspaceMembersRemoved = await countChanged(
    await database
      .prepare(
        "DELETE FROM workspace_member WHERE workspace_id IN (SELECT id FROM workspace WHERE created_by_identity_id = ?) OR identity_id = ?",
      )
      .bind(identityId, identityId)
      .run(),
  );

  /* الأدوار تُقنَّع لا تُحذف: السائق removed (قناع وجه صاحب المشروع، وخرائط
   * الدليل تخفيه)، وإعلانات المورد تُخفى وتُؤرشف (سجلات الطرف الآخر
   * محفوظة أبدًا). */
  counts.driverProfilesTombstoned = await countChanged(
    await database
      .prepare(
        "UPDATE driver_profile SET status = 'removed', removed_at = ?, accepting_new = 0, updated_at = ? WHERE identity_id = ? AND status != 'removed'",
      )
      .bind(now, now, identityId)
      .run(),
  );
  /* السوق الجديد (سوق Micro — الموجة 8 الخطوة 2): سلوك الحذف
   * نفسه على mk_* (أمر wave-8.md): إعلاناته كلها ← 'deleted' (الحالة
   * النهائية الحافظة للصفوف — بديل الأرشفة القديمة؛ التصفح لا يعرض
   * deleted أبداً)، وحفظه (mk_saved) وتنبيهاته (mk_user_market_state) ورقم
   * المورد (mk_vendor_phone) تُمسح — الخاص به وحده. صف mk_vendor نفسه يبقى
   * شاهد قبر: مفاتيح إعلاناته المحذوفة تشير إليه (نفس دور صف
   * supplier_profile المُعلم removed القديم). */
  counts.marketListingsDeleted = await countChanged(
    await database
      .prepare(
        "UPDATE mk_listing SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?), updated_at = ? " +
          "WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?) AND status != 'deleted'",
      )
      .bind(now, now, identityId)
      .run(),
  );
  counts.vendorPhonesDeleted = await countChanged(
    await database
      .prepare(
        "DELETE FROM mk_vendor_phone WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?)",
      )
      .bind(identityId)
      .run(),
  );
  counts.marketStateDeleted = await countChanged(
    await database.prepare("DELETE FROM mk_user_market_state WHERE identity_id = ?").bind(identityId).run(),
  );
  /* أمر ما قبل الإطلاق 2.1 (SYS-04): تنبيهات إعلانات السوق وموقع الحساب
   * خاص بالمحسوب وحده — يُحذفان فلا يعودان بالعودة بGoogle نفسها. */
  counts.marketNotificationsDeleted = await countChanged(
    await database.prepare("DELETE FROM mk_notification WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.marketLocationDeleted = await countChanged(
    await database.prepare("DELETE FROM mk_user_location WHERE identity_id = ?").bind(identityId).run(),
  );
  /* سجل الوصولية (mk_reachability) لا يُمسح: سجل مشترك مع المورد وإشارة
   * جودة للإدارة (M-15) — قرار المالك MK-39. هوية محدثه شاهد قبر، وأي عرض
   * إداري له يُظهر «مستخدم محذوف» بلا اسم ولا بريد (قناع SYS-28 في لوحة
   * الإدارة)؛ حذفه كان يكسر إشارة الجودة التاريخية للطرف الآخر. */

  /* الخاص بالمحسوب وحده — يُحذف. */
  counts.manageLinksRemoved = await countChanged(
    await database.prepare("DELETE FROM manage_owner_link WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.notificationsDeleted = await countChanged(
    await database.prepare("DELETE FROM network_notification WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.pushSubscriptionsDeleted = await countChanged(
    await database.prepare("DELETE FROM web_push_subscription WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.sessionsDeleted = await countChanged(
    await database.prepare("DELETE FROM network_session WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.askConsentDeleted = await countChanged(
    await database.prepare("DELETE FROM ask_consent WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.askUsageDeleted = await countChanged(
    await database.prepare("DELETE FROM ask_daily_usage WHERE identity_id = ?").bind(identityId).run(),
  );
  /* الموجة 8 الخطوة 2: المحفوظات من mk_saved (الجديد) بدل
   * market_saved_item القديم — المعنى نفسه (خاص بالمحسوب وحده). */
  counts.savedItemsDeleted = await countChanged(
    await database.prepare("DELETE FROM mk_saved WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.adminMembershipDeleted = await countChanged(
    await database.prepare("DELETE FROM network_membership WHERE identity_id = ?").bind(identityId).run(),
  );
  counts.favoritesDeleted = await countChanged(
    await database
      .prepare(
        "DELETE FROM delivery_favorite_driver WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId)
      .run(),
  );
  counts.projectProfilesDeleted = await countChanged(
    await database
      .prepare(
        "DELETE FROM delivery_project_profile WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId)
      .run(),
  );
  counts.routeRequestsDeleted = await countChanged(
    await database
      .prepare(
        "DELETE FROM delivery_route_request WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId)
      .run(),
  );

  /* التدقيق الملحقي: سطر واحد يوثق الحذف بفاعله. */
  await audit(
    database,
    {
      actorIdentityId: identityId,
      action: "account_deleted",
      objectType: "network_identity",
      objectId: identityId,
      result: "success",
      meta: { reason: "owner_confirmed" },
    },
    now,
  );

  /* السجلات المشتركة الباقية للطرف الآخر — العدّ الصادق للرد. */
  const retainedRows = await database
    .prepare(
      "SELECT " +
        "(SELECT COUNT(*) FROM delivery_booking b WHERE b.requester_identity_id = ? OR b.driver_profile_id IN (SELECT id FROM driver_profile WHERE identity_id = ?) OR b.project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)) AS shared_bookings",
    )
    .bind(identityId, identityId, identityId)
    .first<{ shared_bookings: number }>();

  return jsonResponse({
    ok: true,
    deleted: counts,
    retained: {
      sharedBookingRecords: Number(retainedRows?.shared_bookings ?? 0),
      counterpartyMask: "مستخدم سابق",
      auditHistory: true,
      mediaReferencedBySharedRecords: true,
      identityTombstone: "صف الحساب يبقى شاهد قبر (مفاتيح السجلات المشتركة وفرادة google_sub)",
      deviceData: "بيانات جهازك المحلية لم تُمس — «ابدأ من جديد» في الإعدادات يمسحها",
    },
    deletedAt: now,
  });
}
