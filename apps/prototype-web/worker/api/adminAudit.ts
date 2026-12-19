/**
 * نقطة قراءة سجل الإدارة (لوحة الإدارة — المواصفة admin-console-spec-v1.1.md
 * أ.7/أ.12.7، قرار D-008): القائمة الأحدث أولاً بحد 50 لكل صفحة، بفلاتر
 * القسم والتاريخ ورقم الموضوع — للمدير وحده خلف نقطة الفحص الواحدة (أ.1).
 * السجل يُضاف إليه فقط: هذه قراءة؛ لا مسار تعديل ولا حذف في أي مكان
 * (الدليل في تقرير الخطوة 2).
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { ApiRouter } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { authedRoute } from "../routes.ts";

/** 50 لكل صفحة (أ.7) — حد ثابت لا يطلبه العميل. */
const PAGE_SIZE = 50;

/** أقسام الفلتر (أ.7): أنواع الموضوعات لكل قسم — قراءة لا كتابة. */
const SECTION_OBJECT_TYPES: Record<string, readonly string[]> = {
  /* الموجة 8 الخطوة 2 (أمر wave-8.md): الأنواع الجديدة
   * من mk_* تدخل قسم السوق مع القديمة (الأحداث
   * القديمة تبقى مقروءة بالمعرّف كما هي —
   * بلا ارتباط بجداولها المحذوفة). */
  market: [
    "mk_vendor",
    "mk_listing",
    "mk_report",
    "mk_listing_media",
    "supplier_profile",
    "supplier_listing",
    "media_object",
    "market_report",
  ],
  delivery: [
    "driver_profile",
    "driver_profile_change",
    "delivery_booking",
    "delivery_admin_case",
    "delivery_flag",
    "network_project",
    "driver_invitation",
    "delivery_route_request",
    "task_rating",
  ],
  accounts: ["network_identity", "network_membership", "workspace"],
  settings: ["network_settings"],
};

/** فلتر الشخص الواحد (أ.6 — الخطوة 5): سطر السجل «عن الشخص» حين يكون
 * موضوعه هويته نفسها، أو ملف سائقه أو تعديله، أو ملف مورده، أو أحد
 * إعلاناته أو صوره، أو حجزاً طلبه هو. معامل واحد (person=identityId)
 * يجمع موضوعاته كلها — الأدنى الذي يجعل «سجله» صادقاً (موثق في تقرير
 * الخطوة 5). */
/* الموجة 8 الخطوة 2 (أمر wave-8.md): موضوعات
 * الشخص من العالم الجديد: ملف
 * مورده (mk_vendor)، وإعلاناته
 * (mk_listing محاليها)، وصورها
 * (mk_listing_media)، وبلاغاته
 * (mk_report.reporter_identity_id)، مع السائق
 * (السوق القديمة محذوفة
 * فلا ارتباط بها
 * بعد الإسقاط). */
const PERSON_PREDICATE =
  "(e.object_type = 'network_identity' AND e.object_id = ?) " +
  "OR (e.object_type = 'driver_profile' AND EXISTS (SELECT 1 FROM driver_profile d WHERE d.id = e.object_id AND d.identity_id = ?)) " +
  "OR (e.object_type = 'driver_profile_change' AND EXISTS (SELECT 1 FROM driver_profile_change c JOIN driver_profile d ON d.id = c.driver_profile_id WHERE c.id = e.object_id AND d.identity_id = ?)) " +
  "OR (e.object_type = 'mk_vendor' AND EXISTS (SELECT 1 FROM mk_vendor v WHERE v.id = e.object_id AND v.identity_id = ?)) " +
  "OR (e.object_type = 'mk_listing' AND EXISTS (SELECT 1 FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id WHERE l.id = e.object_id AND v.identity_id = ?)) " +
  "OR (e.object_type = 'mk_listing_media' AND EXISTS (SELECT 1 FROM mk_listing_media lm JOIN mk_listing l ON l.id = lm.listing_id JOIN mk_vendor v ON v.id = l.vendor_id WHERE lm.media_id = e.object_id AND v.identity_id = ?)) " +
  "OR (e.object_type = 'mk_report' AND EXISTS (SELECT 1 FROM mk_report r WHERE r.id::text = e.object_id AND r.reporter_identity_id = ?)) " +
  "OR (e.object_type = 'media_object' AND EXISTS (SELECT 1 FROM media_object m WHERE m.id = e.object_id AND m.owner_identity_id = ?)) " +
  "OR (e.object_type = 'delivery_booking' AND EXISTS (SELECT 1 FROM delivery_booking b WHERE b.id = e.object_id AND b.requester_identity_id = ?))";

/** GET /api/admin/audit — الأحدث أولاً بفلاتر القسم والتاريخ ورقم الموضوع. */
export async function listAdminAudit(
  db: Db,
  ctx: RouteContext,
  auth: AuthenticatedContext,
): Promise<Response> {
  requireAdmin(auth);
  const params = ctx.url.searchParams;
  const section = params.get("section");
  if (section !== null && !(section in SECTION_OBJECT_TYPES)) {
    throw new HttpError(400, "bad_request", { field: "section" });
  }
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const objectId = params.get("objectId");
  /* الخطوة 5 (أ.6/أ.7): فلتر الشخص — «سجله» من صفحة الشخص يفتح السجل
   * مفلتراً به. فلتر objectId وحده لا يكفي: قرارات الشخص موزعة على
   * موضوعاته (هويته وملف سائقه وتعديلاته وملف موردة وإعلاناته وصوره
   * وحجوزاته التي طلبها)، فالفلتر الواحد يجمعها كلها بمعرّف الهوية. */
  const person = params.get("person");
  const pageParam = params.get("page");
  const page = pageParam === null ? 1 : Number(pageParam);
  if (!Number.isInteger(page) || page < 1) throw new HttpError(400, "bad_request", { field: "page" });
  const conditions: string[] = [];
  const values: unknown[] = [];
  if (section !== null) {
    conditions.push(`e.object_type IN (${SECTION_OBJECT_TYPES[section].map(() => "?").join(", ")})`);
    values.push(...SECTION_OBJECT_TYPES[section]);
  }
  if (fromParam !== null) {
    const from = Number(fromParam);
    if (!Number.isFinite(from)) throw new HttpError(400, "bad_request", { field: "from" });
    conditions.push("e.created_at >= ?");
    values.push(Math.trunc(from));
  }
  if (toParam !== null) {
    const to = Number(toParam);
    if (!Number.isFinite(to)) throw new HttpError(400, "bad_request", { field: "to" });
    conditions.push("e.created_at <= ?");
    values.push(Math.trunc(to));
  }
  if (objectId !== null && objectId.length > 0) {
    conditions.push("e.object_id = ?");
    values.push(objectId);
  }
  if (person !== null && person.length > 0) {
    conditions.push(`(${PERSON_PREDICATE})`);
    values.push(person, person, person, person, person, person, person, person, person);
  }
  const where = conditions.length === 0 ? "" : `WHERE ${conditions.join(" AND ")}`;
  /* صفحة واحدة من 50 + سطر واحد إضافي يكشف وجود ما بعدها (hasMore صادقة). */
  const rows = await db
    .prepare(
      "SELECT e.id, e.actor_identity_id, e.action, e.object_type, e.object_id, e.result, e.created_at, e.meta_json, " +
        "(SELECT i.display_name FROM network_identity i WHERE i.id = e.actor_identity_id) AS actor_name " +
        `FROM network_audit_event e ${where} ` +
        "ORDER BY e.created_at DESC, e.id DESC LIMIT ?",
    )
    .bind(...values, PAGE_SIZE + 1)
    .all<Record<string, unknown>>();
  const hasMore = rows.results.length > PAGE_SIZE;
  const events = rows.results.slice(0, PAGE_SIZE).map(row => {
    let meta: Record<string, unknown> | null = null;
    if (row.meta_json !== null && row.meta_json !== undefined) {
      try {
        meta = JSON.parse(String(row.meta_json)) as Record<string, unknown>;
      } catch {
        meta = null;
      }
    }
    return {
      id: Number(row.id),
      createdAt: Number(row.created_at),
      actorName: row.actor_name === null || row.actor_name === undefined ? null : String(row.actor_name),
      action: String(row.action),
      objectType: String(row.object_type),
      objectId: row.object_id === null ? null : String(row.object_id),
      result: String(row.result),
      reason: meta !== null && typeof meta.reason === "string" ? meta.reason : null,
      before: meta !== null && "before" in meta ? (meta.before ?? null) : null,
      after: meta !== null && "after" in meta ? (meta.after ?? null) : null,
      section: sectionOf(String(row.object_type)),
    };
  });
  return jsonResponse({ events, page, hasMore, pageSize: PAGE_SIZE, computedAt: nowMs() });
}

/** قسم العرض لكل نوع موضوع (أقسام أ.7؛ null = خارج الأقسام الأربعة). */
function sectionOf(objectType: string): string | null {
  for (const [section, types] of Object.entries(SECTION_OBJECT_TYPES)) {
    if (types.includes(objectType)) return section;
  }
  return null;
}

export function registerAdminAuditRoutes(router: ApiRouter): void {
  router.get(
    "api/admin/audit",
    authedRoute((ctx, auth) => listAdminAudit(ctx.env.DB, ctx, auth)),
  );
}
