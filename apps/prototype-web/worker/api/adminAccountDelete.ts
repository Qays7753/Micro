/**
 * مركز التحكم (أمر 2/1/2027 — البند 7): حذف حساب موقوف بقرار من الإدارة.
 * منفصل عن حذف صاحب الحساب لنفسه (api/accountDelete.ts) لأن الفاعل والفحوص
 * مختلفان، أما المعاملة نفسها فواحدة: deleteIdentityData.
 */
import { nowMs } from "../clock.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { ADMIN_REASON_MIN, requireAdmin } from "../auth/admin.ts";
import { audit } from "../audit.ts";
import { deleteIdentityData } from "./accountDelete.ts";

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
  const openMarketReports = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM mk_report r WHERE r.status = 'open' AND r.listing_id IN " +
        "(SELECT l.id FROM mk_listing l WHERE l.vendor_id IN (SELECT v.id FROM mk_vendor v WHERE v.identity_id = ?))",
    )
    .bind(targetId)
    .first<{ n: number }>();
  /* ومثله في التوصيل: حالة إدارية غير محلولة محسوبة عليه (سائقاً أو صاحب
   * مشروع) أو إشارة غير متجاهَلة ضده — تبقى حتى يعالجها الإدارة. */
  const openDeliveryReports = await db
    .prepare(
      "SELECT " +
        "(SELECT COUNT(*) FROM delivery_admin_case c JOIN delivery_booking b ON b.id = c.booking_id " +
        "WHERE c.resolved_at IS NULL AND (" +
        "(c.counted_on = 'driver' AND b.driver_profile_id IN (SELECT d.id FROM driver_profile d WHERE d.identity_id = ?)) OR " +
        "(c.counted_on = 'project' AND b.project_id IN (SELECT p.id FROM network_project p WHERE p.owner_identity_id = ?)))) + " +
        "(SELECT COUNT(*) FROM delivery_flag f WHERE f.ignored_at IS NULL AND (" +
        "(f.side = 'driver' AND f.driver_profile_id IN (SELECT d.id FROM driver_profile d WHERE d.identity_id = ?)) OR " +
        "(f.side = 'project' AND f.project_id IN (SELECT p.id FROM network_project p WHERE p.owner_identity_id = ?)))) AS n",
    )
    .bind(targetId, targetId, targetId, targetId)
    .first<{ n: number }>();
  const inMarket = Number(openMarketReports?.n ?? 0);
  const inDelivery = Number(openDeliveryReports?.n ?? 0);
  if (inMarket > 0 || inDelivery > 0) {
    throw new HttpError(409, "conflict", {
      reason: "open_report_blocks_deletion",
      message:
        inMarket > 0 && inDelivery > 0
          ? "توجد بلاغات مفتوحة عن هذا الحساب في السوق والتوصيل. عالجها أولاً ثم احذف الحساب."
          : inDelivery > 0
            ? "توجد بلاغات مفتوحة عن هذا الحساب في التوصيل. عالجها أولاً ثم احذف الحساب."
            : "يوجد بلاغ مفتوح عن هذا الحساب في السوق. عالجه أولاً ثم احذف الحساب.",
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
