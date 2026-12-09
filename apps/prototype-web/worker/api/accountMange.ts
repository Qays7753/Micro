/**
 * 4ج — شرط الإطلاق (خطة التنفيذ §الجزء 4ج): زر «ابدأ من جديد» يمسح بيانات
 * مانج **على الخادم**. بوابة الإعدادات القائمة تمسح اليوم مخزن الجهاز
 * المحلي فقط (LocalTransferService.resetAll)؛ هذان المساران يكملانها
 * بالوجه الخادم لنفس الحساب، بالنمط الصادق نفسه الذي يمشي عليه حذف
 * المشروع (projectLifecycle/§14.6): تصدير أولاً ثم هضم بيانات مُتحقق
 * داخل معاملة الحذف نفسها (SRV-07) ثم كلمة تأكيد مكتوبة حرفياً.
 *
 * النطاق: بيانات مانج المالية للحساب (جداول 0018/0019 — project وأبناؤه
 * الثلاثة عشر؛ R-24: مشروع واحد لكل حساب بمالكه owner_account_id). لا
 * يمس المسار شيئاً مما ليس بيانات مانج: network_project الموحد (حجوزات
 * v2 تقرأه)، والسائقين والسوق والإدارة والإشعارات وسجل التدقيق كلها
 * كما هي — و«ابدأ من جديد» بعد المسح يعمل بلا عوائق: OP-SETUP
 * (api/manage-v2/setup) يعيد إنشاء المشروع من جديد للبدء النظيف.
 *
 * حدود الأمان: الصفوف الهدف مملوكة للطالب نفسه حصراً (SELECT … WHERE
 * owner_account_id = identity) فلا اختيار هدف من الجسم إطلاقاً؛ الحذف
 * نفسه هو المسار الوحيد المسموح له بمس صفوف دفتر مانج (تسليح
 * الحارسين داخل معاملة deleteManageProject نفسها ثم إعادة تسليحهما
 * قبل الالتزام — لا نصف حذف ولا حارس معطل بعد فشل). التأكيد كلمة
 * «ابدأ من جديد» نفسها التي يكتبها المستخدم في الواجهة — لا حذف بالخطأ.
 * الحذف موثق سطرَ تدقيق، ومقادير الجداول المحذوفة تعاد صادقة.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { rawSqlOf } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { audit } from "../audit.ts";
import { deleteManageProject, exportManageProject } from "../application/manage/exportDelete.js";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** The explicit confirmation token the reset requires — the same word the
 * UI's typed field shows («ابدأ من جديد»), never a bare click. */
export const MANGE_RESET_CONFIRM_TOKEN = "ابدأ من جديد";

/** The caller's own manage project row (R-24: one per account) — never a
 * body-chosen target: the scope is the authenticated identity alone. */
async function ownManageProjectId(
  sql: ReturnType<typeof rawSqlOf>,
  identityId: string,
): Promise<string | null> {
  const rows = await sql`SELECT id FROM project WHERE owner_account_id = ${identityId}`;
  const row = rows[0] as { id: string } | undefined;
  return row === undefined ? null : String(row.id);
}

/**
 * GET /api/account/mange/export — تصدير بيانات مانج الخادمية للحساب.
 * لا مشروع → {exists:false} (البوابة تكمل مسح الجهاز فقط). موجودة →
 * المغلف الكامل (كل الجداول الثلاثة عشرة) وهضم بياناته — الملف الذي
 * يُنزّل دليل البدء الجديد، والهضم هو ما يقفل المسح على الحالة نفسها.
 */
export async function exportAccountMange(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const sql = rawSqlOf(ctx.env);
  const projectId = await ownManageProjectId(sql, auth.identityId);
  if (projectId === null) {
    return jsonResponse({ exists: false });
  }
  const { envelope, digest } = await exportManageProject(sql, projectId);
  return jsonResponse({ exists: true, digest, envelope });
}

/**
 * POST /api/account/mange/reset — مسح بيانات مانج على الخادم.
 * يتطلب: كلمة «ابدأ من جديد» حرفياً + هضم تصدير حال (التصدير أولاً —
 * المسح يرفض ما لم يره المستخدم). لا مشروع → {alreadyClean:true}
 * (idempotent — إعادة الضغط بعد مسح ناجح ليست خطأ). مشروع موجود →
 * حذف ذري واحد بكل جداوله (deleteManageProject: هضم مُتحقق تحت قفل
 * الصف داخل المعاملة نفسها) + سطر تدقيق + مقادير الجداول صادقة.
 */
export async function resetAccountMange(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { confirm?: unknown; exportDigest?: unknown };
  if (body.confirm !== MANGE_RESET_CONFIRM_TOKEN) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirmation_token_required",
      message: "التأكيد يحتاج كتابة عبارة «ابدأ من جديد» نفسها — لا مسح بالخطأ أبدًا.",
    });
  }
  const sql = rawSqlOf(ctx.env);
  const projectId = await ownManageProjectId(sql, auth.identityId);
  if (projectId === null) {
    return jsonResponse({ ok: true, alreadyClean: true });
  }
  if (typeof body.exportDigest !== "string" || body.exportDigest.length === 0) {
    throw new HttpError(409, "conflict", {
      reason: "export_required",
      message: "صدّر بيانات مانج الخادمية أولًا ثم أكّد المسح — لا مسح بلا تصدير مسبق.",
    });
  }
  try {
    const result = await deleteManageProject(sql, projectId, { expectedDigest: body.exportDigest });
    const now = nowMs();
    await audit(
      db(ctx),
      {
        actorIdentityId: auth.identityId,
        action: "mange_reset",
        objectType: "project",
        objectId: projectId,
        result: "success",
        meta: { reason: "owner_confirmed_export_first", tables: Object.keys(result.deleted).length },
      },
      now,
    );
    return jsonResponse({ ok: true, deleted: result.deleted, deletedAt: now });
  } catch (error) {
    // The closed error list (MNG-LOCAL-05 posture — no raw text out).
    if (/project_already_deleted/.test(String(error))) {
      throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
    }
    if (/export_digest_mismatch/.test(String(error))) {
      throw new HttpError(409, "conflict", {
        reason: "export_required",
        message: "صدّر بيانات مانج الخادمية أولًا ثم أكّد المسح — لا مسح بلا تصدير مسبق.",
      });
    }
    throw error;
  }
}
