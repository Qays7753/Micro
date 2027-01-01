/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج) + أمر ما قبل الإطلاق 4.1
 * (امتداد SYS-19) ثم M-31 (أمر حماية البيانات والتوصيل 26/12/2026):
 * حذف الحساب ذري كلياً — **معاملة واحدة لا ثلاثاً** (M-31).
 *  - **حجز جارٍ يمنع الحذف** (حماية الطرف الآخر: لا إلغاء تلقائي أبدًا —
 *    أكمل الحجز أو صفِّه أولاً). الجاري هنا أوسع من إزالة الدور: كل حالة
 *    غير نهائية (awaiting_driver/awaiting_price_approval/confirmed/
 *    with_driver/delivery_failed/delivered/with_admin) — فالحساب أشد
 *    تدميراً من الدور فيستحق الحماية الأوسع. الفحص داخل المعاملة (M-31).
 *  - **الترتيب داخل المعاملة الواحدة (M-31):** فحص الحجوزات الجارية
 *    والهضم داخل المعاملة نفسها، ثم (1) وسم الهوية وإبطال الجلسات كلها،
 *    ثم (2) بيانات الشبكة والسوق والخاص بالمحسوب، ثم (3) المشروع المالي
 *    أخيراً (حذفه يقفل جداول القيود فيقصر زمن القفل). أي فشل في أي خطوة
 *    يتراجع بالكامل: الحساب يعمل وجلسته باقية وبياناته كاملة — لا نصف
 *    حذف أبداً، ولا حساب مقفول خارج التطبيق ببيانات باقية. هذا يغيّر
 *    ترتيب 4.1 المقصود («منع الوصول أولاً») والغاية نفسها محفوظة.
 *    لا batch داخلها (يفتح معاملة جديدة).
 *  - **البيانات المالية لمانج الخادمية لا تُمسح إلا بتصدير مُتحقق** —
 *    هضم تصدير حال (من GET /api/account/mange/export) يُقبل مع الطلب
 *    ويُتحقق داخل المعاملة نفسها (SRV-07)؛ لا مشروع مانج → لا هضم
 *    مطلوب. هضم متقادم → 409 والجلسة ما زالت صالحة (M-31).
 *  - **كلمة تأكيد مكتوبة حرفياً** «حذف حسابي» — لا حذف بالخطأ أبدًا.
 *
 * ما يُحذف وما يبقى (الحدود الصادقة):
 *  - يُحذف (خاص بالمحسوب وحده): بيانات مانج المالية بجداولها كلها
 *    (deleteManageProjectInTransaction داخل المعاملة — المسار الوحيد
 *    المسموح له مس صفوف الدفتر)، مساحات عمله تُكتب عليها شواهد القبر
 *    (deleted_at — نفس نمط دورة حياة المشروع) وعضوياته، روابط Manage
 *    المرتبطة به، إشعاراته، اشتراكات Web Push، جلساته كلها تُبطَل فورًا
 *    (خروج فوري من كل جهاز؛ الصفوف المنتهية/الملغاة يمسحها التنظيف
 *    المجدول بعد 90 يومًا — أمر 4.6)، موافقته وقيده اليومي على «اسأل
 *    Micro»، محفوظاته في السوق، عضوية الإدارة إن كان مشرفاً؛ وسوقه
 *    الخاص به كذلك (أمر ما قبل الإطلاق 2.1/SYS-04): تنبيهات إعلاناته
 *    (mk_notification) وموقعه (mk_user_location).
 *  - تُقنّع حذفُه (سجلات مشتركة تبقى للطرف الآخر): ملفات السائق كلها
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

import type postgres from "postgres";
import { nowMs } from "../clock.ts";
import type { Db, DbPreparedStatement } from "../db/db.ts";
import { sqlOf, withDbTransaction } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { ADMIN_REASON_MIN, requireAdmin } from "../auth/admin.ts";
import { audit } from "../audit.ts";
import { DRIVER_UNSETTLED_MONEY_CONDITION, DRIVER_UNSETTLED_MONEY_DELETE_MESSAGE } from "./accountRoles.ts";
import { deleteManageProjectInTransaction, MANAGE_DELETE_ORDER } from "../application/manage/exportDelete.js";
import { deleteAccountPhotoObjects, photoR2KeysOf } from "../application/account/deletePhotoObjects.js";
import { LIVE_BOOKING_STATUSES_SQL } from "../application/delivery/driverStateViews.ts";
/* أمر «أبلغ عن مشكلة» (30/12/2026): حذف بلاغات المستخدم مع حسابه — والتحقق
 * من وجود الجدول قبل الحذف حتى لا يفشل الحذف كله عند غياب ترحيل 0058. */
import { problemReportsTableExists } from "../application/problemReports.ts";

/** The explicit confirmation token — the same phrase the UI's field shows. */
export const ACCOUNT_DELETE_CONFIRM_TOKEN = "حذف حسابي";

/* M-14 (أمر 26/12/2026): القائمة المشتركة لكل حالة غير نهائية (المنتهية:
 * completed, not_completed, cancelled, driver_declined, expired) — إزالة
 * دور السائق وحذف الحساب كلاهما يحرس بها من ملف واحد (driverStateViews). */
const LIVE_BOOKING_STATUSES = LIVE_BOOKING_STATUSES_SQL;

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
  /* أمر «أبلغ عن مشكلة» (30/12/2026): بلاغات المستخدم تُحذف مع الحساب. */
  problemReportsDeleted: number;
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
 *
 * M-31: كل الخطوات معاملة واحدة (withDbTransaction) — وسم الهوية وإبطال
 * الجلسات، ثم بيانات الشبكة والسوق، ثم المشروع المالي أخيراً، وفحص
 * الحجوزات والهضم والتدقيق داخلها. أي فشل يتراجع بالكامل: الحساب يعمل
 * وجلسته باقية وبياناته كاملة.
 */
async function askTableExists(db: Db, table: string): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?",
    )
    .bind(table)
    .first<{ n: number }>();
  return Number(row?.n ?? 0) > 0;
}

export async function deleteAccount(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as {
    confirm?: unknown;
    mangeExportDigest?: unknown;
  };
  if (body.confirm !== ACCOUNT_DELETE_CONFIRM_TOKEN) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_token_required",
      message: "للتأكيد، اكتب عبارة «حذف حسابي» كما هي.",
    });
  }
  const mangeExportDigest =
    typeof body.mangeExportDigest === "string" && body.mangeExportDigest.length > 0
      ? body.mangeExportDigest
      : null;
  const result = await deleteIdentityData(ctx.env, {
    identityId: auth.identityId,
    mangeExportDigest,
    requireExport: true,
    actor: { identityId: auth.identityId, action: "account_deleted", reason: "owner_confirmed" },
    now: nowMs(),
  });
  return jsonResponse({
    ok: true,
    deleted: result.counts,
    retained: {
      sharedBookingRecords: Number(result.retainedRows?.shared_bookings ?? 0),
      counterpartyMask: "مستخدم سابق",
      auditHistory: true,
      mediaReferencedBySharedRecords: Number(result.retainedRows?.shared_media ?? 0) > 0,
      identityTombstone:
        "صف الحساب يبقى شاهد قبر (علامة deleted_at ومفاتيح السجلات المشتركة وفرادة google_sub)",
      deviceData: "بيانات جهازك المحلية لم تُمس — «ابدأ من جديد» في الإعدادات يمسحها",
    },
    deletedAt: result.now,
  });
}

/**
 * مركز التحكم (أمر 2/1/2027 — البند 7): الكود الواحد لحذف هوية بكل
 * بياناتها — يستدعيه مسار صاحب الحساب (deleteAccount أعلاه) ومسار الإدارة
 * لحساب موقوف (adminDeleteIdentity) فلا يوجد حذف ثانٍ ولا عوائق ثانية:
 * الحجز الجاري، ومال السائق غير المسوّى، وهضم تصدير مانج إن طُلب — كلها
 * داخل المعاملة الواحدة كما كانت. الفرق الوحيد بين المسارين في الخيارات:
 * من يطلب التصدير أولاً، ومن يُسجَّل فاعلاً في التدقيق وبأي سبب.
 */
export interface DeleteIdentityOptions {
  identityId: string;
  mangeExportDigest: string | null;
  /** مسار صاحب الحساب: لا حذف بيانات مالية إلا بهضم تصدير حال. الإدارة
   * تؤكد بدلاً منه أن صاحب الحساب لا يريد نسخة أو استلمها (البند 7ج). */
  requireExport: boolean;
  actor: { identityId: string; action: "account_deleted" | "admin_account_deleted"; reason: string };
  now: number;
}

export async function deleteIdentityData(
  env: RouteContext["env"],
  options: DeleteIdentityOptions,
): Promise<{
  counts: DeleteCounts;
  retainedRows: { shared_bookings: number; shared_media: number } | null;
  now: number;
}> {
  const { identityId, now } = options;
  const database = env.DB;
  const mangeExportDigest = options.mangeExportDigest;
  /* أمر «اسأل مايكرو» (31/12/2026): جدول أسئلة التحسين غائب قبل ترحيل 0060. */
  const askTables = {
    ask_improvement_question: await askTableExists(database, "ask_improvement_question"),
  };
  const { counts, retainedRows, photoR2Keys } = await withDbTransaction(database, async txDb => {
    /* M-31: العميل الخام خلف الـDb المعاملة — لجسم حذف مانج الذي يمتلك
     * جسمه على postgres.js الصريح. */
    const txSql = sqlOf(txDb) as unknown as postgres.TransactionSql;

    /* الحماية (داخل المعاملة — M-31): حجز جارٍ (بأي وجه) يمنع الحذف —
     * أكمِل أو صفِّه أولاً. */
    const ongoing = await txDb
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
        message: "لا يمكن حذف الحساب الآن، لأن لديك حجزاً جارياً. أكمله أو ألغِه أولاً.",
      });
    }

    /* M-14 (الأمر phase4-final، قرار المالك 27/12): السائق لا يحذف حسابه
     * وهو ممسك مبلغ تحصيل — قفل صفوف ملفات السائق للحساب أولاً، ثم شرط
     * الإزالة نفسه (الثابت المشترك) على كل الملفات ومنها المُزال؛ داخل
     * المعاملة وقبل أي كتابة، ومبلغ الصفر مستثنى. */
    await txDb
      .prepare("SELECT id FROM driver_profile WHERE identity_id = ? FOR UPDATE")
      .bind(identityId)
      .run();
    const driverMoney = await txDb
      .prepare(
        "SELECT COUNT(*) AS n FROM delivery_booking WHERE driver_profile_id IN " +
          "(SELECT id FROM driver_profile WHERE identity_id = ?) AND " +
          DRIVER_UNSETTLED_MONEY_CONDITION,
      )
      .bind(identityId)
      .first<{ n: number }>();
    if (Number(driverMoney?.n ?? 0) > 0) {
      throw new HttpError(409, "driver_has_unsettled_money", {
        reason: "driver_has_unsettled_money",
        message: DRIVER_UNSETTLED_MONEY_DELETE_MESSAGE,
      });
    }

    /* بيانات مانج الخادمية: التصدير أولاً (هضم حال) — المسار الوحيد المسموح
     * له مس صفوف الدفتر يتحقق من الهضم داخل المعاملة نفسها (SRV-07).
     * M-31: الفحص داخل المعاملة — 409 يتراجع بلا أي كتابة فتبقى الجلسة
     * حية والمستخدم يستطيع التصدير وإعادة المحاولة فوراً. */
    const manageProjectRows = await txSql`SELECT id FROM project WHERE owner_account_id = ${identityId}`;
    const manageProjectId = manageProjectRows[0] as { id: string } | undefined;
    if (options.requireExport && manageProjectId !== undefined && mangeExportDigest === null) {
      throw new HttpError(409, "conflict", {
        reason: "export_required",
        message: "لديك بيانات مالية محفوظة في حسابك. نزّل نسخة منها أولاً، ثم أكّد الحذف.",
      });
    }

    /* (1) منع الوصول (M-31 داخل المعاملة الواحدة): وسم الهوية بإبطال
     * الجلسات كلها. الإبطال (لا المسح) عمدًا: التاريخ يبقى للتنظيم المجدول
     * بعد 90 يومًا (أمر 4.6)، والمسح عند التكرار يبقى مُحايدًا (صفر
     * تغييرات = لا شيء يُعاد). عباءتان متسلسلتان لا batch (M-31 «لا
     * تفعل»: batch يفتح معاملة جديدة). */
    const identityBlocked = await txDb
      .prepare("UPDATE network_identity SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
      .bind(new Date(now), identityId)
      .run();
    const sessionsRevokedResult = await txDb
      .prepare("UPDATE network_session SET revoked_at = ? WHERE identity_id = ? AND revoked_at IS NULL")
      .bind(now, identityId)
      .run();
    const sessionsRevoked = await countChanged(sessionsRevokedResult);

    /* (2) بيانات الشبكة والسوق (داخل المعاملة نفسها — M-31): بالترتيب
     * الكنوني نفسه — شواهد القبر أولاً ثم الأدوار المقنّعة ثم السوق ثم
     * الخاص بالمحسوب؛ كل عبارة مُحايدة عند التكرار (شروط deleted_at IS
     * NULL / status != 'deleted' / حذف ما تبقى). */
    /* مراجعة PR #479 (الخطأ 2): المفاتيح داخل المعاملة قبل حذف الصفوف. */
    const photoR2Keys = await photoR2KeysOf(txDb, identityId);
    /* أمر «أبلغ عن مشكلة»: بلاغات المستخدم تُحذف مع حسابه — لكن الجدول
     * قد يغيب (ترحيل 0058 لم يُطبَّق بعد) فيتحمل حذف الحساب غيابه. */
    const problemReportsPresent = await problemReportsTableExists(txDb);
    let problemReportsIndex: number | null = null;
    const networkStatements: DbPreparedStatement[] = [
      /* شواهد القبر للمساحات (تقود قناع «مستخدم سابق» على وجه السائق) وإزالة
       * العضويات (مساحاته ومساحات غيره إن كان عضواً). */
      txDb
        .prepare(
          "UPDATE workspace SET deleted_at = ?, deleted_by = ? WHERE created_by_identity_id = ? AND deleted_at IS NULL",
        )
        .bind(now, identityId, identityId),
      /* شواهد قبر المشاريع الموحدة (الهجرة 0028) — مالك v2 قد لا يملك مساحة
       * v1 أصلاً فمشروعه الموحد هو قبره الوحيد، وهو ما يفعّل القناع لسجلات
       * السائق المشتركة (bookingViews يقرأ المساحات والمشاريع معاً). الصف
       * يبقى (مفاتيح الحجوزات المشتركة) وعملياته النشيطة تبقى مكتملة. */
      txDb
        .prepare(
          "UPDATE network_project SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE owner_identity_id = ? AND deleted_at IS NULL",
        )
        .bind(now, identityId, now, identityId),
      txDb
        .prepare(
          "DELETE FROM workspace_member WHERE workspace_id IN (SELECT id FROM workspace WHERE created_by_identity_id = ?) OR identity_id = ?",
        )
        .bind(identityId, identityId),
      /* الأدوار تُقنَّع لا تُحذف: السائق removed (قناع وجه صاحب المشروع،
       * وخرائط الدليل تخفيه)، وإعلانات المورد تُخفى وتُؤرشف (سجلات الطرف
       * الآخر محفوظة أبدًا). */
      txDb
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
      txDb
        .prepare(
          "UPDATE mk_listing SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?), updated_at = ? " +
            "WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?) AND status != 'deleted'",
        )
        .bind(now, now, identityId),
      txDb
        .prepare(
          "DELETE FROM mk_vendor_phone WHERE vendor_id IN (SELECT id FROM mk_vendor WHERE identity_id = ?)",
        )
        .bind(identityId),
      txDb.prepare("DELETE FROM mk_user_market_state WHERE identity_id = ?").bind(identityId),
      /* أمر ما قبل الإطلاق 2.1 (SYS-04): تنبيهات إعلانات السوق وموقع الحساب
       * خاص بالمحسوب وحده — يُحذفان فلا يعودان بالعودة بGoogle نفسها. */
      txDb.prepare("DELETE FROM mk_notification WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM mk_user_location WHERE identity_id = ?").bind(identityId),
      /* سجل الوصولية (mk_reachability) لا يُمسح: سجل مشترك مع المورد وإشارة
       * جودة للإدارة (M-15) — قرار المالك MK-39. هوية محدثه شاهد قبر، وأي عرض
       * إداري له يُظهر «مستخدم محذوف» بلا اسم ولا بريد (قناع SYS-28 في لوحة
       * الإدارة)؛ حذفه كان يكسر إشارة الجودة التاريخية للطرف الآخر. */

      /* الخاص بالمحسوب وحده — يُحذف. */
      txDb.prepare("DELETE FROM manage_owner_link WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM network_notification WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM web_push_subscription WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM ask_consent WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM ask_daily_usage WHERE identity_id = ?").bind(identityId),
      /* أمر «اسأل مايكرو» (31/12/2026 — ذ7): أسئلة التحسين تُحذف مع الحساب
       * (الذاكرة تُحذف مع المشروع داخل deleteManageProjectInTransaction).
       * الجدول غائب قبل ترحيل 0060 فالحذف يتخطاه. */
      ...(askTables.ask_improvement_question
        ? [txDb.prepare("DELETE FROM ask_improvement_question WHERE identity_id = ?").bind(identityId)]
        : []),
      /* الموجة 8 الخطوة 2: المحفوظات من mk_saved (الجديد) بدل
       * market_saved_item القديم — المعنى نفسه (خاص بالمحسوب وحده). */
      txDb.prepare("DELETE FROM mk_saved WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM network_membership WHERE identity_id = ?").bind(identityId),
      txDb
        .prepare(
          "DELETE FROM delivery_favorite_driver WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
        )
        .bind(identityId),
      txDb
        .prepare(
          "DELETE FROM delivery_project_profile WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
        )
        .bind(identityId),
      txDb
        .prepare(
          "DELETE FROM delivery_route_request WHERE project_id IN (SELECT id FROM network_project WHERE owner_identity_id = ?)",
        )
        .bind(identityId),
      /* سوق-32 (أمر market-part1): مشاهدات المسجل اليومية تُمسح مع الحساب.
       * آخر المصفوفة عمداً — الأعداد تُقرأ بترتيب المصفوفة (مراجعة PR #477).
       * M-12 (أمر 27/12/2026): إعدادات الحساب (الأدوار والبيانات الأساسية
       * والخطوة) تُحذف مع الحساب — في آخر المصفوفة للأعداد ذاتها. */
      txDb.prepare("DELETE FROM mk_listing_view_identity WHERE identity_id = ?").bind(identityId),
      txDb.prepare("DELETE FROM account_setup WHERE identity_id = ?").bind(identityId),
      /* د5 (أمر 27/12/2026): تفضيلات إشعارات الحساب تُحذف معه — آخر
       * المصفوفة مع الصور (الأعداد تُقرأ بترتيبها). */
      txDb.prepare("DELETE FROM notification_preference WHERE identity_id = ?").bind(identityId),
      /* د4 + مراجعة PR #479 (الخطأ 2): فك المرجعين وحذف صفوف الوسائط داخل
       * المعاملة، وملفات R2 (مفاتيحها أعلاه) تُحذف بعدها — المنظف يبدأ من
       * الصفوف فلا يرى المحذوف — آخر المصفوفة عمداً (الأعداد بترتيبها). */
      txDb.prepare("UPDATE network_identity SET photo_media_id = NULL WHERE id = ?").bind(identityId),
      txDb
        .prepare(
          "UPDATE network_project SET photo_media_id = NULL, updated_at = ? WHERE owner_identity_id = ?",
        )
        .bind(now, identityId),
      txDb
        .prepare(
          "DELETE FROM media_object WHERE owner_identity_id = ? AND purpose IN ('project_photo', 'identity_photo')",
        )
        .bind(identityId),
    ];
    /* أمر «أبلغ عن مشكلة»: حذف بلاغات المستخدم في آخر المصفوفة (الأعداد
     * تُقرأ بترتيبها) — وفي غياب الجدول لا عبارة ولا عدّ. */
    if (problemReportsPresent) {
      problemReportsIndex = networkStatements.length;
      networkStatements.push(
        txDb.prepare("DELETE FROM user_problem_report WHERE identity_id = ?").bind(identityId),
      );
    }
    const networkResults: Array<{ meta?: { changes?: number } }> = [];
    for (const statement of networkStatements) {
      networkResults.push(await statement.run());
    }
    const counts: DeleteCounts = {
      manageProjectTables: manageProjectId === undefined ? 0 : MANAGE_DELETE_ORDER.length,
      sessionsRevoked,
      workspacesTombstoned: await countChanged(networkResults[0]),
      projectsTombstoned: await countChanged(networkResults[1]),
      workspaceMembersRemoved: await countChanged(networkResults[2]),
      driverProfilesTombstoned: await countChanged(networkResults[3]),
      marketListingsDeleted: await countChanged(networkResults[4]),
      vendorPhonesDeleted: await countChanged(networkResults[5]),
      marketStateDeleted: await countChanged(networkResults[6]),
      marketNotificationsDeleted: await countChanged(networkResults[7]),
      marketLocationDeleted: await countChanged(networkResults[8]),
      manageLinksRemoved: await countChanged(networkResults[9]),
      notificationsDeleted: await countChanged(networkResults[10]),
      pushSubscriptionsDeleted: await countChanged(networkResults[11]),
      askConsentDeleted: await countChanged(networkResults[12]),
      askUsageDeleted: await countChanged(networkResults[13]),
      savedItemsDeleted: await countChanged(networkResults[14]),
      adminMembershipDeleted: await countChanged(networkResults[15]),
      favoritesDeleted: await countChanged(networkResults[16]),
      projectProfilesDeleted: await countChanged(networkResults[17]),
      routeRequestsDeleted: await countChanged(networkResults[18]),
      /* أمر «أبلغ عن مشكلة»: عدّ بلاغات المستخدم المحذوفة — صفر عند غياب
       * الجدول (لا عبارة في المصفوفة). */
      problemReportsDeleted:
        problemReportsIndex === null ? 0 : await countChanged(networkResults[problemReportsIndex]),
    };

    /* (3) المشروع المالي أخيراً (M-31: حذفه يقفل جداول القيود فيقصر زمن
     * القفل) — جسم الحذف نفسه داخل المعاملة الكلية: القفل وفحص الهضم
     * تحت FOR UPDATE، وأي فشل يتراجع بالكل فلا بيانات مالية ضائعة. */
    if (manageProjectId !== undefined) {
      try {
        await deleteManageProjectInTransaction(txSql, String(manageProjectId.id), {
          expectedDigest: mangeExportDigest ?? undefined,
        });
      } catch (error) {
        if (/project_already_deleted/.test(String(error))) {
          /* سبق حذفه — مسار الحساب يكمل؛ لا مشروع مانج بعد الآن. */
        } else if (/export_digest_mismatch/.test(String(error))) {
          throw new HttpError(409, "conflict", {
            reason: "export_required",
            message: "تغيّرت بياناتك المالية بعد آخر نسخة. نزّل نسخة جديدة، ثم أكّد الحذف.",
          });
        } else {
          throw error;
        }
      }
    }

    /* التدقيق الملحقي (داخل المعاملة — M-31): سطر واحد يوثق الحذف بفاعله
     * — فقط إن كانت هذه النداءة هي التي وضعت شاهد القبر (خطوة 1 غيّرت
     * صفًا): النداءة المتكررة بعد إحياء ودخول جديد توثَّق كل واحدة (كل
     * محاولة حذف حدث حقيقي)، والنداءة الكاملة توثَّق مرة واحدة. */
    if ((await countChanged(identityBlocked)) > 0) {
      await audit(
        txDb,
        {
          actorIdentityId: options.actor.identityId,
          action: options.actor.action,
          objectType: "network_identity",
          objectId: identityId,
          result: "success",
          meta: { reason: options.actor.reason },
        },
        now,
      );
    }

    /* السجلات المشتركة الباقية للطرف الآخر — العدّ الصادق للرد (قراءة
     * داخل المعاملة نفسها بعد الحذف). */
    const retainedRows = await txDb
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
    return { counts, retainedRows, photoR2Keys };
  });

  /* مراجعة PR #479 (الخطأ 2): ملفات R2 بعد المعاملة — الفشل مسجَّل بلا يُفشل الحذف. */
  await deleteAccountPhotoObjects(env, photoR2Keys);
  return { counts, retainedRows, now };
}

/** كلمة التأكيد المكتوبة ل حذف الإدارة (غير كلمة صاحب الحساب). */
export const ADMIN_ACCOUNT_DELETE_CONFIRM_TOKEN = "حذف الحساب";

/**
 * POST /api/admin/panel/identities/:id/delete — مركز التحكم (البند 7):
 * حذف حساب **موقوف** بطلب من صاحبه بعد أن تتحقق الإدارة. لا يُستعمل إلا
 * لحساب موقوف فعلاً (غير الموقوف يحذف حسابه بنفسه من صفحته)، ويُرفض مع
 * بلاغ مفتوح عنه في السوق، ويطلب سبباً وكلمة «حذف الحساب» وتأكيداً صريحاً
 * أن صاحب الحساب لا يريد نسخة من بياناته المالية أو أنه استلمها — فلا
 * تحتاج الإدارة إلى رؤية بياناته المالية أو تنزيلها أبداً. ثم الكود نفسه
 * والعوائق نفسها (حجز جارٍ، مال غير مسوّى) داخل المعاملة الواحدة.
 * الحذف ليس مخرجاً من الإيقاف: صف الهوية وإيقافه يبقيان (شاهد القبر)،
 * فالدخول بGoogle نفسها بعده يبقى مرفوضاً بالإيقاف.
 */
export async function adminDeleteIdentity(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const body = (await readJsonBody(ctx.request)) as {
    reason?: unknown;
    confirm?: unknown;
    financialDataConfirmed?: unknown;
  };
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (reason.length < ADMIN_REASON_MIN) throw new HttpError(400, "bad_request", { field: "reason" });
  if (body.confirm !== ADMIN_ACCOUNT_DELETE_CONFIRM_TOKEN) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_token_required",
      message: "للتأكيد، اكتب عبارة «حذف الحساب» كما هي.",
    });
  }
  if (body.financialDataConfirmed !== true) {
    throw new HttpError(400, "bad_request", {
      field: "financialDataConfirmed",
      reason: "financial_data_confirmation_required",
      message: "أكّد صاحب الحساب أنه لا يريد نسخة من بياناته المالية، أو أنه استلمها.",
    });
  }
  const targetId = ctx.params.id!;
  const db = ctx.env.DB;
  const now = nowMs();
  const target = await db
    .prepare(
      "SELECT i.id, i.deleted_at, " +
        "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = i.id AND m.role = 'admin' AND m.status = 'active') AS is_admin, " +
        "(SELECT COUNT(*) FROM identity_suspension s WHERE s.identity_id = i.id AND s.lifted_at IS NULL) AS active_suspension " +
        "FROM network_identity i WHERE i.id = ?",
    )
    .bind(targetId)
    .first<Record<string, unknown>>();
  if (!target) throw new HttpError(404, "not_found");
  if (Number(target.is_admin) > 0) {
    throw new HttpError(403, "forbidden", { reason: "admin_identity_not_deletable" });
  }
  if (Number(target.active_suspension) === 0) {
    throw new HttpError(409, "conflict", { reason: "identity_not_suspended" });
  }
  /* بلاغ مفتوح عنه في السوق (على أحد إعلاناته) يمنع الحذف حتى يُعالج. */
  const openReports = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM mk_report r WHERE r.status = 'open' AND r.listing_id IN " +
        "(SELECT l.id FROM mk_listing l WHERE l.vendor_id IN (SELECT v.id FROM mk_vendor v WHERE v.identity_id = ?))",
    )
    .bind(targetId)
    .first<{ n: number }>();
  if (Number(openReports?.n ?? 0) > 0) {
    throw new HttpError(409, "conflict", {
      reason: "open_report_blocks_deletion",
      message: "يوجد بلاغ مفتوح عن هذا الحساب في السوق. عالجه أولاً ثم احذف الحساب.",
    });
  }
  const result = await deleteIdentityData(ctx.env, {
    identityId: targetId,
    /* الإدارة أكدت بدلاً من الهضم: لا يُمرَّر هضم فلا يُتحقق منه ولا يُحتاج. */
    mangeExportDigest: null,
    requireExport: false,
    actor: { identityId: auth.identityId, action: "admin_account_deleted", reason },
    now,
  });
  await audit(
    db,
    {
      actorIdentityId: auth.identityId,
      action: "admin_account_delete_requested",
      objectType: "network_identity",
      objectId: targetId,
      result: "success",
      meta: { reason, financialDataConfirmed: true, wasAlreadyDeleted: target.deleted_at !== null },
    },
    now,
  );
  return jsonResponse({ ok: true, deleted: result.counts, deletedAt: result.now, identityId: targetId });
}
