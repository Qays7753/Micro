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

/**
 * POST /api/account/mange/reset — «امسح بيانات المشروع» على الخادم
 * (أمر دفعة السيرفر 30/12/2026 — س1، قرار المالك: المشروع واسمه يبقيان).
 *
 * الطلب: `{ confirmName, exportDigest }` — لا حقل `confirm` القديم (العميل
 * القديم يُرفض بلا مسح). الأسباب المنفصلة، وكل رفض لا يمسح شيئاً:
 *  - `name_mismatch` (400): الاسم المكتوب مختلف عن اسم المشروع المحفوظ
 *    (المقارنة داخل قفل الصف بعد توحيد NFC وحذف المسافات الزائدة — لا
 *    مقارنة في الواجهة وحدها).
 *  - `export_required` (409): لم تُرسل بصمة نسخة.
 *  - `changed_since_export` (409): سُجّلت عملية بعد النسخة (الهضم تغيّر).
 *
 * لا مشروع على الخادم → `{ok:true, alreadyClean:true}` (مسح الهاتف وحده
 * متاح كما هو). والمسح نفسه: معاملة واحدة — جسم deleteManageProjectInTransaction
 * بخيار يُبقي صف المشروع (المعرف والاسم، وnext_order_no=1001) ثم سطر
 * التدقيق **داخل المعاملة نفسها**؛ فشل أيٍّ منهما يرجع كل شيء (لا مسح
 * بلا تدقيق ولا تدقيق بلا مسح). مشروع بلا أي صف في جداوله يُعدّ نظيفاً
 * فتعيد الطلبية alreadyClean ولا تغيّر شيئاً.
 */

import { nowMs } from "../clock.ts";
import { rawSqlOf } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { deleteManageProjectInTransaction, exportManageProject } from "../application/manage/exportDelete.js";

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

/** سطر التدقيق داخل معاملة المسح نفسها — فشله يرجع المسح كله (س1/5). */
async function insertManageResetAudit(
  tx: Parameters<typeof deleteManageProjectInTransaction>[0],
  input: { actorIdentityId: string; projectId: string; tables: number },
): Promise<void> {
  await tx`
    INSERT INTO network_audit_event
      (actor_identity_id, action, object_type, object_id, result, created_at, meta_json)
    VALUES (${input.actorIdentityId}, ${"mange_reset"}, ${"project"}, ${input.projectId},
            ${"success"}, ${String(nowMs())}, ${JSON.stringify({
              reason: "owner_confirmed_project_name_and_export",
              scope: "project_data_only_project_row_kept",
              tables: input.tables,
            })})`;
}

export async function resetAccountMange(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as {
    confirm?: unknown;
    confirmName?: unknown;
    exportDigest?: unknown;
  };
  /* س1/7: العميل القديم الذي يرسل `confirm` يُرفض بلا مسح — التأكيد
   * صار اسم المشروع المكتوب لا عبارة ثابتة. */
  if (body.confirm !== undefined) {
    throw new HttpError(400, "bad_request", {
      field: "confirm",
      reason: "confirm_not_supported",
      message: "أسلوب التأكيد القديم لم يعد مقبولاً — اكتب اسم المشروع نفسه لتأكيد المسح.",
    });
  }
  if (typeof body.confirmName !== "string" || body.confirmName.trim().length === 0) {
    throw new HttpError(400, "bad_request", {
      field: "confirmName",
      reason: "name_required",
      message: "اكتب اسم مشروعك لتأكيد مسح بياناته.",
    });
  }
  const sql = rawSqlOf(ctx.env);
  const projectId = await ownManageProjectId(sql, auth.identityId);
  if (projectId === null) {
    /* لا مشروع على الخادم: مسح الهاتف وحده متاح كما هو اليوم. */
    return jsonResponse({ ok: true, alreadyClean: true });
  }
  const exportDigest =
    typeof body.exportDigest === "string" && body.exportDigest.length > 0 ? body.exportDigest : undefined;
  try {
    const outcome = await sql.begin(async tx => {
      /* س1/2: لا مسار حذف ثانٍ — نفس جسم الحذف بخيار يُبقي صف المشروع
       * (المعرف والاسم) ويعيد next_order_no إلى 1001؛ والقفل وفحص البصمة
       * وتعطيل الحارسين وإعادتهما كما هي. */
      const result = await deleteManageProjectInTransaction(tx, projectId, {
        keepProjectRow: true,
        expectedName: body.confirmName as string,
        expectedDigest: exportDigest,
        requireDigest: true,
      });
      if (result.alreadyClean === true) return { alreadyClean: true as const };
      /* س1/5: سطر التدقيق داخل المعاملة نفسها — فشله يرجع المسح كله. */
      await insertManageResetAudit(tx, {
        actorIdentityId: auth.identityId,
        projectId,
        tables: Object.keys(result.deleted).length,
      });
      return { deleted: result.deleted };
    });
    if ("alreadyClean" in outcome) {
      return jsonResponse({ ok: true, alreadyClean: true });
    }
    return jsonResponse({ ok: true, deleted: outcome.deleted, deletedAt: nowMs() });
  } catch (error) {
    // The closed error list (MNG-LOCAL-05 posture — no raw text out).
    if (/name_mismatch/.test(String(error))) {
      throw new HttpError(400, "bad_request", {
        field: "confirmName",
        reason: "name_mismatch",
        message: "اسم المشروع المكتوب لا يطابق اسم مشروعك — لم يُمسح شيء.",
      });
    }
    if (/project_already_deleted/.test(String(error))) {
      throw new HttpError(409, "conflict", { reason: "project_already_deleted" });
    }
    if (/export_required/.test(String(error))) {
      throw new HttpError(409, "conflict", {
        reason: "export_required",
        message: "نزّل نسخة من بيانات المشروع أولًا ثم أكّد المسح — لا مسح بلا نسخة سابقة.",
      });
    }
    if (/export_digest_mismatch/.test(String(error))) {
      throw new HttpError(409, "conflict", {
        reason: "changed_since_export",
        message: "سُجّلت عملية بعد النسخة. نزّل نسخة جديدة ثم أعد المسح.",
      });
    }
    throw error;
  }
}
