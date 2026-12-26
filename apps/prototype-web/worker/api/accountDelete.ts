/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج) + أمر ما قبل الإطلاق 4.1
 * (امتداد SYS-19): حذف الحساب ذري الترتيب. النمط الصادق نفسه الذي يمشي
 * عليه المستودع كله (دورة الدور + دورة حياة المشروع):
 *  - **حجز جارٍ يمنع الحذف** (حماية الطرف الآخر: لا إلغاء تلقائي أبدًا —
 *    أكمل الحجز أو صفِّه أولاً). الجاري هنا أوسع من إزالة الدور: كل حالة
 *    غير نهائية (awaiting_driver/awaiting_price_approval/confirmed/
 *    with_driver/delivery_failed/delivered/with_admin) — فالحساب أشد
 *    تدميراً من الدور فيستحق الحماية الأوسع.
 *  - **الترتيب داخل العملية (4.1):** (1) منع الوصول فورًا — معاملة
 *    واحدة تضع شاهد القبر deleted_at على الهوية وتبطل الجلسات كلها؛
 *    (2) حذف بيانات مانج الخادمية في معاملتها هي (كما هي، مع
 *    التصدير)؛ (3) حذف الشبكة والملفات في معاملة واحدة. أي فشل بعد
 *    (1) يترك حسابًا غير قابل للاستخدام — لا نصف حذف قابلًا للاستخدام
 *    أبدًا؛ والدخول التالي بGoogle نفسها يُحيي الهوية (مسح العلامة —
 *    القوقعة الفارغة كما هي)، وبين الحذف والدخول التالي تبقى الهوية
 *    موقوفة (resolveSession يرشّحها). إعادة المحاولة آمنة (idempotent):
 *    كل خطوة مُحايدة عند التكرار.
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
 *    Web Push، جلساته كلها تُبطَل فورًا بخطوة 1 (خروج فوري من كل جهاز؛
 *    الصفوف المنتهية/الملغاة يمسحها التنظيف المجدول بعد 90 يومًا —
 *    أمر 4.6)، موافقته وقيده اليومي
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
 *    نفسه (شاهد القبر: مفتاح المفاتيح الأجنبية للسجلات المشتركة،
 *    وفرادة google_sub تمنع حساباً مكرراً — العائد بجوجل نفسها يعود إلى
 *    قوقعة فارغة: بلا بيانات ولا أدوار ولا جلسات ولا تنبيهات سوق ولا موقع).
 *  - بيانات الجهاز المحلية لا يمسها هذا المسار إطلاقاً — لها «ابدأ من
 *    جديد» في الإعدادات.
 */

import { nowMs } from "../clock.ts";
import type { Db, DbPreparedStatement } from "../db/db.ts";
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
  sessionsRevoked: number;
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
   * له مس صفوف الدفتر يتحقق من الهضم داخل معاملته. الفحص المسبق للهضم
   * قبل خطوة (1) عمدًا (4.1): المستخدم بلا هضم يحتاج جلسته حية ليصدّر —
   * لا يُحجب وهو بلا سبيل إلى التصدير؛ أما هضم متقادم فيُكشف داخل معاملة
   * الحذف نفسها (SRV-07) بعد خطوة (1) فيبقى الحساب محجوبًا حتى يعود
   * بGoogle نفسها ويصدّر من جديد — الفشل بعد (1) يترك حسابًا غير قابل
   * للاستخدام لا نصف حذف قابلًا للاستخدام. */
  const sql = rawSqlOf(ctx.env);
  const manageProjectRows = await sql`SELECT id FROM project WHERE owner_account_id = ${identityId}`;
  const manageProjectId = manageProjectRows[0] as { id: string } | undefined;
  const mangeExportDigest =
    typeof body.mangeExportDigest === "string" && body.mangeExportDigest.length > 0
      ? body.mangeExportDigest
      : null;
  if (manageProjectId !== undefined && mangeExportDigest === null) {
    throw new HttpError(409, "conflict", {
      reason: "export_required",
      message: "عندك بيانات مانج مالية على الخادم — صدّرها أولًا ثم أكّد حذف الحساب.",
    });
  }

  const now = nowMs();
  const database = db(ctx);

  /* (1) منع الوصول فورًا (4.1 — امتداد SYS-19): معاملة واحدة تضع شاهد
   * القبر على الهوية وتبطل الجلسات كلها. من هنا فصاعدًا أي فشل يترك
   * حسابًا غير قابل للاستخدام — resolveSession يرشّح الهوية المعلّمة
   * (deleted_at)، والجلستها المتبقية ملغاة. الإبطال (لا المسح) عمدًا:
   * التاريخ يبقى للتنظيف المجدول بعد 90 يومًا (أمر 4.6)، والمسح عند
   * التكرار يبقى مُحايدًا (صفر تغييرات = لا شيء يُعاد). */
  const accessBlocked = await database.batch([
    database
      .prepare("UPDATE network_identity SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
      .bind(new Date(now), identityId),
    database
      .prepare("UPDATE network_session SET revoked_at = ? WHERE identity_id = ? AND revoked_at IS NULL")
      .bind(now, identityId),
  ]);
  const sessionsRevoked = await countChanged(accessBlocked[1]);

  /* (2) بيانات مانج الخادمية تُحذف في معاملتها هي (كما هي، مع التصدير):
   * القفل وفحص الهضم داخل معاملة deleteManageProject نفسها (SRV-07) —
   * فشلها يتراجع كاملًا فلا بيانات مالية ضائعة عند الإعادة. */
  if (manageProjectId !== undefined) {
    try {
      await deleteManageProject(sql, String(manageProjectId.id), {
        expectedDigest: mangeExportDigest ?? undefined,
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
  const counts: DeleteCounts = {
    manageProjectTables: manageProjectId === undefined ? 0 : 14,
    sessionsRevoked,
    workspacesTombstoned: 0,
    projectsTombstoned: 0,
    workspaceMembersRemoved: 0,
    manageLinksRemoved: 0,
    notificationsDeleted: 0,
    pushSubscriptionsDeleted: 0,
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

  /* (3) حذف الشبكة والملفات (4.1): معاملة واحدة (batch) بالترتيب الكنوني
   * نفسه — شواهد القبر أولاً ثم الأدوار المقنّعة ثم السوق ثم الخاص
   * بالمحسوب. فشل أي عبارة يتراجع بالكل فلا يبقى نصف حذف داخل الخطوة،
   * وكل عبارة مُحايدة عند التكرار (شروط deleted_at IS NULL / status !=
   * 'deleted' / حذف ما تبقى). */
  const networkStatements: DbPreparedStatement[] = [
    /* شواهد القبر للمساحات (تقود قناع «مستخدم سابق» على وجه السائق) وإزالة
     * العضويات (مساحاته ومساحات غيره إن كان عضواً). */
    database
      .prepare(
        "UPDATE workspace SET deleted_at = ?, deleted_by = ? WHERE created_by_identity_id = ? AND deleted_at IS NULL",
      )
      .bind(now, identityId, identityId),
    /* شواهد قبر المشاريع الموحدة (الهجرة 0028) — مالك v2 قد لا يملك مساحة
     * v1 أصلاً فمشروعه الموحد هو قبره الوحيد، وهو ما يفعّل القناع لسجلات
     * السائق المشتركة (bookingViews يقرأ المساحات والمشاريع معاً). الصف
     * يبقى (مفاتيح الحجوزات المشتركة) وعملياته النشيطة تبقى مكتملة. */
    database
      .prepare(
        "UPDATE network_project SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE owner_identity_id = ? AND deleted_at IS NULL",
      )
      .bind(now, identityId, now, identityId),
    database
      .prepare(
        "DELETE FROM workspace_member WHERE workspace_id IN (SELECT id FROM workspace WHERE created_by_identity_id = ?) OR identity_id = ?",
      )
      .bind(identityId, identityId),
    /* الأدوار تُقنَّع لا تُحذف: السائق removed (قناع وجه صاحب المشروع، وخرائط
     * الدليل تخفيه)، وإعلانات المورد تُخفى وتُؤرشف (سجلات الطرف الآخر
     * محفوظة أبدًا). */
    database
      .prepare(
        "UPDATE driver_profile SET status = 'removed', removed_at = ?, accepting_new = 0, updated_at = ? WHERE identity_id = ? AND status != 'removed'",
      )
      .bind(now, now, identityId),
    /* السوق الجديد (سوق Micro — الموجة 8 الخطوة 2): سلوك الحذف
     * نفسه على mk_* (أمر wave-8.md): إعلاناته كلها ← 'deleted' (الحالة
     * النهائية الحافظة للصفوف — بديل الأرشفة القديمة؛ التصفح لا يعرض
     * deleted أبداً)، وحفظه (mk_saved) وتنبيهاته (mk_user_market_state) ورقم
     * المورد (mk_vendor_phone) تُمسح — الخاص به وحده. صف mk_vendor نفسه يبقى
     * شاهد قبر: مفاتيح إعلاناته المحذوفة تشير إليه (نفس دور صف
     * supplier_profile المُعلم removed القديم). */
    database
      .prepare(
        "UPDATE mk_listing SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?), updated_at = ? " +
          "WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?) AND status != 'deleted'",
      )
      .bind(now, now, identityId),
    database
      .prepare(
        "DELETE FROM mk_vendor_phone WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?)",
      )
      .bind(identityId),
    database.prepare("DELETE FROM mk_user_market_state WHERE identity_id = ?").bind(identityId),
    /* سوق-32 (أمر market-part1): مشاهدات المسجل اليومية تُمسح مع الحساب. */
    database.prepare("DELETE FROM mk_listing_view_identity WHERE identity_id = ?").bind(identityId),
    /* أمر ما قبل الإطلاق 2.1 (SYS-04): تنبيهات إعلانات السوق وموقع الحساب
     * خاص بالمحسوب وحده — يُحذفان فلا يعودان بالعودة بGoogle نفسها. */
    database.prepare("DELETE FROM mk_notification WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM mk_user_location WHERE identity_id = ?").bind(identityId),
    /* سجل الوصولية (mk_reachability) لا يُمسح: سجل مشترك مع المورد وإشارة
     * جودة للإدارة (M-15) — قرار المالك MK-39. هوية محدثه شاهد قبر، وأي عرض
     * إداري له يُظهر «مستخدم محذوف» بلا اسم ولا بريد (قناع SYS-28 في لوحة
     * الإدارة)؛ حذفه كان يكسر إشارة الجودة التاريخية للطرف الآخر. */

    /* الخاص بالمحسوب وحده — يُحذف. */
    database.prepare("DELETE FROM manage_owner_link WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM network_notification WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM web_push_subscription WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM ask_consent WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM ask_daily_usage WHERE identity_id = ?").bind(identityId),
    /* الموجة 8 الخطوة 2: المحفوظات من mk_saved (الجديد) بدل
     * market_saved_item القديم — المعنى نفسه (خاص بالمحسوب وحده). */
    database.prepare("DELETE FROM mk_saved WHERE identity_id = ?").bind(identityId),
    database.prepare("DELETE FROM network_membership WHERE identity_id = ?").bind(identityId),
    database
      .prepare(
        "DELETE FROM delivery_favorite_driver WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId),
    database
      .prepare(
        "DELETE FROM delivery_project_profile WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId),
    database
      .prepare(
        "DELETE FROM delivery_route_request WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
      )
      .bind(identityId),
  ];
  const networkResults = await database.batch(networkStatements);
  counts.workspacesTombstoned = await countChanged(networkResults[0]);
  counts.projectsTombstoned = await countChanged(networkResults[1]);
  counts.workspaceMembersRemoved = await countChanged(networkResults[2]);
  counts.driverProfilesTombstoned = await countChanged(networkResults[3]);
  counts.marketListingsDeleted = await countChanged(networkResults[4]);
  counts.vendorPhonesDeleted = await countChanged(networkResults[5]);
  counts.marketStateDeleted = await countChanged(networkResults[6]);
  counts.marketNotificationsDeleted = await countChanged(networkResults[7]);
  counts.marketLocationDeleted = await countChanged(networkResults[8]);
  counts.manageLinksRemoved = await countChanged(networkResults[9]);
  counts.notificationsDeleted = await countChanged(networkResults[10]);
  counts.pushSubscriptionsDeleted = await countChanged(networkResults[11]);
  counts.askConsentDeleted = await countChanged(networkResults[12]);
  counts.askUsageDeleted = await countChanged(networkResults[13]);
  counts.savedItemsDeleted = await countChanged(networkResults[14]);
  counts.adminMembershipDeleted = await countChanged(networkResults[15]);
  counts.favoritesDeleted = await countChanged(networkResults[16]);
  counts.projectProfilesDeleted = await countChanged(networkResults[17]);
  counts.routeRequestsDeleted = await countChanged(networkResults[18]);

  /* التدقيق الملحقي: سطر واحد يوثق الحذف بفاعله — فقط إن كانت هذه النداءة
   * هي التي وضعت شاهد القبر (خطوة 1 غيّرت صفًا): النداءة المتكررة بعد إحياء
   * ودخول جديد توثَّق كل واحدة (كل محاولة حذف حدث حقيقي)، والنداءة الكاملة
   * توثَّق مرة واحدة. */
  if ((await countChanged(accessBlocked[0])) > 0) {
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
  }

  /* السجلات المشتركة الباقية للطرف الآخر — العدّ الصادق للرد. */
  const retainedRows = await database
    .prepare(
      "SELECT " +
        "(SELECT COUNT(*) FROM delivery_booking b WHERE b.requester_identity_id = ? OR b.driver_profile_id IN (SELECT id FROM driver_profile WHERE identity_id = ?) OR b.project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)) AS shared_bookings, " +
        /* أمر ما قبل الإطلاق 4.4 (SYS-78): الوسائط المرجَعة من سجلات مشتركة
         * باقية تُحصى فعليًا (لا ثابت true) — نفس مجموعة مراجع مهمة التنظيف
         * (application/account/mediaSweep.ts) ومسار الحذف اليدوي. */
        "(SELECT COUNT(*) FROM media_object m WHERE m.owner_identity_id = ? AND (" +
        "EXISTS (SELECT 1 FROM mk_listing_media lm WHERE lm.media_id = m.id) OR " +
        "EXISTS (SELECT 1 FROM driver_evidence de WHERE de.media_id = m.id) OR " +
        "EXISTS (SELECT 1 FROM driver_vehicle dv WHERE dv.ownership_proof_media_id = m.id) OR " +
        "EXISTS (SELECT 1 FROM mk_vendor v WHERE v.verified_media_id = m.id) OR " +
        "EXISTS (SELECT 1 FROM driver_profile dp WHERE dp.photo_media_id = m.id)" +
        ")) AS shared_media",
    )
    .bind(identityId, identityId, identityId, identityId)
    .first<{ shared_bookings: number; shared_media: number }>();

  return jsonResponse({
    ok: true,
    deleted: counts,
    retained: {
      sharedBookingRecords: Number(retainedRows?.shared_bookings ?? 0),
      counterpartyMask: "مستخدم سابق",
      auditHistory: true,
      mediaReferencedBySharedRecords: Number(retainedRows?.shared_media ?? 0) > 0,
      identityTombstone:
        "صف الحساب يبقى شاهد قبر (علامة deleted_at ومفاتيح السجلات المشتركة وفرادة google_sub)",
      deviceData: "بيانات جهازك المحلية لم تُمس — «ابدأ من جديد» في الإعدادات يمسحها",
    },
    deletedAt: now,
  });
}
