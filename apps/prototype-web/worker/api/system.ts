/**
 * System API: in-app notifications list + read marking (contract 19).
 * Opening a notification never mutates any other state.
 */

import { listNotifications, notify, isNotificationType } from "../audit.ts";
import { nowMs } from "../clock.ts";
import { type Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import { readJsonBody, type RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { ADMIN_REASON_MIN, requireAdmin } from "../auth/admin.ts";
import {
  CONTROL_SETTINGS,
  findControlSetting,
  type ControlSetting,
} from "../application/controlCenter/registry.ts";
import {
  readControlCenter,
  readControlSettingValue,
  saveControlSetting,
  type ControlSettingView,
} from "../application/controlCenter/service.ts";

/** GET /api/notifications — the recipient's in-app inbox (bounded). */
export async function listMyNotifications(db: Db, auth: AuthenticatedContext): Promise<Response> {
  const items = await listNotifications(db, auth.identityId, 100);
  return jsonResponse({ notifications: items });
}

/** POST /api/notifications/read — mark specific notifications read. */
export async function markNotificationsRead(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  const body = (await readJsonBody(ctx.request)) as { ids?: unknown };
  if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 100) {
    throw new HttpError(400, "bad_request", { field: "ids" });
  }
  const ids = body.ids.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0);
  const now = nowMs();
  for (const id of ids) {
    await db
      .prepare(
        "UPDATE network_notification SET read_at = ? WHERE id = ? AND identity_id = ? AND read_at IS NULL",
      )
      .bind(now, id, auth.identityId)
      .run();
  }
  return jsonResponse({ ok: true, updated: ids.length });
}

/** Development/test helper used by the harness to seed a notification. */
export async function seedNotificationForTests(
  db: Db,
  entry: { identityId: string; type: string; targetPath: string; idempotencyKey: string },
): Promise<void> {
  if (!isNotificationType(entry.type)) throw new HttpError(400, "bad_request", { field: "type" });
  await notify(db, { ...entry, type: entry.type as never, payload: { seeded: true } }, nowMs());
}

/**
 * مركز التحكم (أمر 2/1/2027 — البند 1): الإعدادات التي يقبلها المسار هي
 * مدخلات القائمة الواحدة في application/controlCenter/registry.ts — بلا
 * قائمة ثانية. المفاتيح القديمة (delivery.* وrate.limits كمجموعة
 * والمختبرين) تبقى مقبولة كما كانت اليوم، ولا تُرسم في المركز.
 * `settings` وسيلة الاختبار: إعداد مصطنع يُضاف إلى القائمة فيعمل بلا أي
 * تغيير آخر؛ الإنتاج يستعمل القائمة الافتراضية.
 */
export function adminSettingByKey(
  key: string,
  field?: string,
  settings: readonly ControlSetting[] = CONTROL_SETTINGS,
): ControlSetting {
  const setting = findControlSetting(settings, key, field);
  if (setting === undefined) throw new HttpError(404, "not_found");
  return setting;
}

/** GET /api/admin/settings — قائمة مركز التحكم كاملة (المدير وحده). */
export async function listAdminSettings(
  db: Db,
  auth: AuthenticatedContext,
  settings: readonly ControlSetting[] = CONTROL_SETTINGS,
): Promise<Response> {
  requireAdmin(auth);
  const view = await readControlCenter(db, settings);
  return jsonResponse({ groups: view.groups, settings: view.settings as ControlSettingView[] });
}

/** GET /api/admin/settings/:key — admin-only read of an allowlisted setting. */
export async function getAdminSetting(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
  settings: readonly ControlSetting[] = CONTROL_SETTINGS,
): Promise<Response> {
  requireAdmin(auth);
  const key = ctx.params.key!;
  const field = ctx.url.searchParams.get("field") ?? undefined;
  const setting = adminSettingByKey(key, field, settings);
  const { value } = await readControlSettingValue(db, setting);
  return jsonResponse({ key, ...(field === undefined ? {} : { field }), value });
}

/** PUT /api/admin/settings/:key — admin-only, allowlisted network settings.
 * أ.7/أ.12.10/أ.14.4 (لوحة الإدارة — الخطوة 3): السبب إلزامي بعد التقليم،
 * والسجل يكتب القيمة قبل وبعد وبالسبب.
 * مركز التحكم (البند 1): الطلب يحمل أيضاً `expected` — القيمة التي رآها
 * المدير — فإن غيّرها أحدٌ في أثناء ذلك رفض الخادم (409 setting_changed)
 * وأعاد القيمة الجديدة؛ و`confirm: true` للتأكيد الثاني حين يطلبه الإعداد.
 * الجسم يُقرأ مرة واحدة قبل أي استعلام. */
export async function putAdminSetting(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
  settings: readonly ControlSetting[] = CONTROL_SETTINGS,
): Promise<Response> {
  requireAdmin(auth);
  const key = ctx.params.key!;
  const body = (await readJsonBody(ctx.request)) as {
    value?: unknown;
    expected?: unknown;
    reason?: unknown;
    confirm?: unknown;
    field?: unknown;
  };
  const field =
    typeof body.field === "string" && body.field.length > 0
      ? body.field
      : (ctx.url.searchParams.get("field") ?? undefined);
  const setting = adminSettingByKey(key, field, settings);
  const result = await saveControlSetting(db, setting, body, { identityId: auth.identityId }, nowMs());
  return jsonResponse({
    ok: true,
    key,
    ...(field === undefined ? {} : { field }),
    value: result.after,
    before: result.before,
  });
}
