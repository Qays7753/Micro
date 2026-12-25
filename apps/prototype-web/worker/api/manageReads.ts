/**
 * Manage Online connected reads (EX-D23, wave M3; Phase 6 M6.5 — the
 * manage_record record-serving reads were removed with the v1 store): the
 * surviving read of this surface is the guarded online-only mode, behind
 * requireManageOwner with denied-read auditing — the Worker IS the
 * authorization boundary; the browser never talks to PostgreSQL directly.
 * Denied reads are audited without content copies (the F-07 pattern).
 */
import { audit } from "../audit.ts";
import { requireManageOwner, type ManageOwnerContext } from "../authorization.ts";
import type { Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { AuthenticatedContext } from "../auth/session.ts";

/**
 * The gate with denied-read auditing (contract 22 §4 / F-07): every refusal
 * is recorded without any record content — actor, action, result only.
 *
 * Post-Group 6 W1 (EX-D24 / AUTHZ-05): workspaceId is the caller's EXPLICIT
 * active context — when present it is verified against the caller's own
 * membership (a cross-account/cross-project context is an honest 403, never
 * a silent fall-back); when absent the resolution relies on migration 0007's
 * structural guarantee of at most ONE active owner membership per identity
 * (the connected client always sends its explicit context).
 *
 * المرحلة 1 (ع4 — أمر المالك 25/12/2026): رفض القراءة لهوية بلا أي عضوية
 * مساحة نشطة (workspace_missing) ليس إجراءً إدارياً ولا إشارة أمنية — كان
 * يكتب سطر manage.read.mode بلا قيمة في سجل الإدارة مع كل فتح شاشة لكل
 * مستخدم بلا مساحة (الصفحة الأولى من السجل كلها من هذا النوع). المنادون
 * يمرون رموز الهدوء صراحةً؛ رفض الصلاحيات الحقيقي (ليس المالك، مساحة غيره،
 * القدرة معطلة، الربط غائب) يبقى مسجلاً كما هو.
 */
export async function requireManageOwnerAudited(
  db: Db,
  auth: AuthenticatedContext,
  action: string,
  workspaceId?: string,
  quietCodes: readonly string[] = [],
): Promise<ManageOwnerContext> {
  try {
    return await requireManageOwner(db, auth.identityId, workspaceId);
  } catch (error) {
    if (error instanceof HttpError && !quietCodes.includes(error.code)) {
      await audit(
        db,
        {
          actorIdentityId: auth.identityId,
          action,
          objectType: "manage_surface",
          objectId: null,
          result: "denied",
          meta: { reason: error.code },
        },
        Date.now(),
      );
    }
    throw error;
  }
}

/** The caller's explicit active context (W1): `?workspaceId=` on reads. */
function contextParam(request: Request): string | undefined {
  const value = new URL(request.url).searchParams.get("workspaceId");
  return value === null || value.length === 0 ? undefined : value;
}

/** GET /api/manage/mode — the guarded online-only cutover state (M6).
 * Read-only by design: the flag flips ONLY through the operator's direct
 * database action after the owner's cutover gate — never through any API. */
export async function manageMode(db: Db, auth: AuthenticatedContext, request: Request): Promise<Response> {
  /* المرحلة 1 (ع4): رفض workspace_missing هنا ضجيج لا إشارة — هوية بلا
   * مساحة لا تقرأ وضعاً أصلاً؛ يسكته هذا المسار وحده (رفض الصلاحيات
   * الحقيقي فوقه يبقى مسجلاً كما وثّق البوابة أعلاه). */
  const owner = await requireManageOwnerAudited(db, auth, "manage.read.mode", contextParam(request), [
    "workspace_missing",
  ]);
  const row = await db
    .prepare("SELECT manage_online_only FROM workspace WHERE id = ?")
    .bind(owner.workspaceId)
    .first<Record<string, unknown>>();
  return jsonResponse({ workspaceId: owner.workspaceId, onlineOnly: Number(row?.manage_online_only) === 1 });
}
