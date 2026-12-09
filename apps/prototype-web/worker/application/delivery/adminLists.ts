/**
 * Delivery v2 admin lists (خطة التسليم 4أ — المواصفة §10): قراءات قوائم
 * الدفعة الثانية للإدارة فوق ما أنشأته الأجزاء السابقة:
 *  - A-11 «الإشارات المتكررة»: السائقون/المشاريع التي بلغت عتبة الإشارات
 *    خلال 30 يوماً ([الكونسبت §5.3] — العتبة إعداد قابل للتعديل)، مع
 *    «تجاهل» يخفي الصف حتى تُسجَّل إشارة جديدة — لا إجراء تلقائي أبدًا.
 *  - A-12 «الوثائق»: المنتهية وتنتهي خلال 30 يومًا (الأقرب أولًا) — لا
 *    إيقاف تلقائي [الكونسبت §12].
 *  - A-13 «طلبات سائق لطريق» (O-03): تجميع الطلبات بالطريق مع رقائق
 *    الأيام المطلوبة وآخر طلب وعدد السائقين على الطريق الآن.
 * A-14 «نتائج البحث» بُني في 3أ (adminSearch في driverAdminDrivers.ts).
 */
import { rowNumber, rowString, getSetting, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { parseSnapshot } from "./driverApplication.ts";
import { driverEvent } from "./driverValidation.ts";

/* ─── A-11: الإشارات المتكررة (السائقون والمشاريع) ─────────────────────── */

export interface RepeatFlagRow {
  side: "driver" | "project";
  /** السائق أو المشروع المعني. */
  driverProfileId: string | null;
  projectId: string | null;
  name: string;
  /** «السائق 1042» للسائق (0.4.1). */
  driverNo: number | null;
  flags: number;
  bookings: number;
  lastKind: string;
  lastReason: string | null;
  lastAt: number;
}

function driverLabel(snapshot: ReturnType<typeof parseSnapshot>): string {
  return snapshot?.s1.displayName ?? "—";
}

export async function listRepeatFlags(db: Db): Promise<RepeatFlagRow[]> {
  const threshold = await getSetting<number>(db, "delivery.repeat_flags_threshold", 3);
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const drivers = await db
    .prepare(
      "SELECT f.driver_profile_id, COUNT(*) AS n, COUNT(DISTINCT f.booking_id) AS bookings, " +
        "MAX(f.created_at) AS last_at FROM delivery_flag f " +
        "WHERE f.side = 'driver' AND f.driver_profile_id IS NOT NULL AND f.created_at > ? AND f.ignored_at IS NULL " +
        "GROUP BY f.driver_profile_id HAVING COUNT(*) >= ? ORDER BY last_at DESC",
    )
    .bind(since, threshold)
    .all<Record<string, unknown>>();
  const rows: RepeatFlagRow[] = [];
  for (const raw of drivers.results) {
    const driverProfileId = rowString(raw, "driver_profile_id");
    const profileRow = await db
      .prepare("SELECT driver_no, v2_last_submitted_json FROM driver_profile WHERE id = ?")
      .bind(driverProfileId)
      .first<Record<string, unknown>>();
    const snapshot = parseSnapshot(
      profileRow === null ? null : String(profileRow.v2_last_submitted_json ?? "null"),
    );
    const last = await db
      .prepare(
        "SELECT kind, reason, created_at FROM delivery_flag WHERE side = 'driver' AND driver_profile_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .bind(driverProfileId)
      .first<Record<string, unknown>>();
    rows.push({
      side: "driver",
      driverProfileId,
      projectId: null,
      name: driverLabel(snapshot),
      driverNo: profileRow === null ? null : rowNumber(profileRow, "driver_no"),
      flags: rowNumber(raw, "n"),
      bookings: rowNumber(raw, "bookings"),
      lastKind: last === null ? "—" : rowString(last, "kind"),
      lastReason:
        last === null ? null : last.reason === null || last.reason === undefined ? null : String(last.reason),
      lastAt: rowNumber(raw, "last_at"),
    });
  }

  const projects = await db
    .prepare(
      "SELECT f.project_id, COUNT(*) AS n, COUNT(DISTINCT f.booking_id) AS bookings, " +
        "MAX(f.created_at) AS last_at FROM delivery_flag f " +
        "WHERE f.side = 'project' AND f.project_id IS NOT NULL AND f.created_at > ? AND f.ignored_at IS NULL " +
        "GROUP BY f.project_id HAVING COUNT(*) >= ? ORDER BY last_at DESC",
    )
    .bind(since, threshold)
    .all<Record<string, unknown>>();
  for (const raw of projects.results) {
    const projectId = rowString(raw, "project_id");
    const projectRow = await db
      .prepare("SELECT name FROM network_project WHERE id = ?")
      .bind(projectId)
      .first<Record<string, unknown>>();
    const last = await db
      .prepare(
        "SELECT kind, reason FROM delivery_flag WHERE side = 'project' AND project_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .bind(projectId)
      .first<Record<string, unknown>>();
    rows.push({
      side: "project",
      driverProfileId: null,
      projectId,
      name: projectRow === null ? "—" : rowString(projectRow, "name"),
      driverNo: null,
      flags: rowNumber(raw, "n"),
      bookings: rowNumber(raw, "bookings"),
      lastKind: last === null ? "—" : rowString(last, "kind"),
      lastReason:
        last === null ? null : last.reason === null || last.reason === undefined ? null : String(last.reason),
      lastAt: rowNumber(raw, "last_at"),
    });
  }
  return rows;
}

/** A-11 «⋯» → «تجاهل»: يُزال من القائمة حتى تُسجَّل إشارة جديدة، والسجل
 *  الدائم للسائق يحمل «تجاهل الإشارات» (المشروع بلا سجل دائم — الحدث
 *  للسائق حصرًا كما في بقية أحداث driver). */
export async function adminIgnoreFlags(
  db: Db,
  adminIdentityId: string,
  input: { side: "driver" | "project"; driverProfileId?: string | null; projectId?: string | null },
  now: number,
): Promise<{ ignored: number }> {
  if (input.side === "driver") {
    if (typeof input.driverProfileId !== "string" || input.driverProfileId.length === 0) {
      throw new HttpError(400, "bad_request", { field: "driverProfileId" });
    }
    const result = await db
      .prepare(
        "UPDATE delivery_flag SET ignored_at = ? WHERE side = 'driver' AND driver_profile_id = ? AND ignored_at IS NULL",
      )
      .bind(now, input.driverProfileId)
      .run();
    if (Number(result.meta.changes ?? 0) > 0) {
      await driverEvent(
        db,
        input.driverProfileId,
        "admin",
        adminIdentityId,
        "admin_ignored_signals",
        { count: Number(result.meta.changes ?? 0) },
        now,
      );
    }
    return { ignored: Number(result.meta.changes ?? 0) };
  }
  if (typeof input.projectId !== "string" || input.projectId.length === 0) {
    throw new HttpError(400, "bad_request", { field: "projectId" });
  }
  const result = await db
    .prepare(
      "UPDATE delivery_flag SET ignored_at = ? WHERE side = 'project' AND project_id = ? AND ignored_at IS NULL",
    )
    .bind(now, input.projectId)
    .run();
  return { ignored: Number(result.meta.changes ?? 0) };
}

/* ─── A-12: الوثائق (منتهية/تنتهي خلال 30 يومًا) ──────────────────────── */

export interface DriverDocumentRow {
  evidenceId: string;
  driverProfileId: string;
  driverNo: number | null;
  driverName: string;
  category: string;
  expiresAt: number;
  /** expired = المنتهية فعلًا، وإلا فقسم «تنتهي خلال 30 يوماً». */
  expired: boolean;
}

export async function listDriverDocuments(db: Db, now: number): Promise<DriverDocumentRow[]> {
  const horizon = now + 30 * 24 * 60 * 60 * 1000;
  const rows = await db
    .prepare(
      "SELECT e.id, e.driver_profile_id, e.category, e.expires_at, p.driver_no, p.v2_last_submitted_json " +
        "FROM driver_evidence e JOIN driver_profile p ON p.id = e.driver_profile_id " +
        "WHERE e.expires_at IS NOT NULL AND e.expires_at < ? " +
        "ORDER BY e.expires_at ASC LIMIT 200",
    )
    .bind(horizon)
    .all<Record<string, unknown>>();
  return rows.results.map(raw => {
    const snapshot = parseSnapshot(String(raw.v2_last_submitted_json ?? "null"));
    return {
      evidenceId: rowString(raw, "id"),
      driverProfileId: rowString(raw, "driver_profile_id"),
      driverNo: raw.driver_no === null || raw.driver_no === undefined ? null : rowNumber(raw, "driver_no"),
      driverName: driverLabel(snapshot),
      category: rowString(raw, "category"),
      expiresAt: rowNumber(raw, "expires_at"),
      expired: rowNumber(raw, "expires_at") < now,
    };
  });
}

/* ─── A-13: طلبات سائق لطريق (O-03) ───────────────────────────────────── */

export interface RouteRequestRow {
  fromGovernorate: string;
  toGovernorate: string;
  requests: number;
  projects: number;
  /** رقائق الأيام المطلوبة مع عددها: «الثلاثاء 4»، و«أي يوم 2» (0.5). */
  days: { day: string | null; count: number }[];
  lastRequestAt: number;
  driversOnRoute: number;
}

export async function listRouteRequests(db: Db): Promise<RouteRequestRow[]> {
  const since30 = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const rows = await db
    .prepare(
      "SELECT from_governorate, to_governorate, COUNT(*) AS n, COUNT(DISTINCT project_id) AS projects, " +
        "MAX(created_at) AS last_at FROM delivery_route_request WHERE created_at > ? " +
        "GROUP BY from_governorate, to_governorate ORDER BY n DESC, last_at DESC",
    )
    .bind(since30)
    .all<Record<string, unknown>>();
  const out: RouteRequestRow[] = [];
  for (const raw of rows.results) {
    const from = rowString(raw, "from_governorate");
    const to = rowString(raw, "to_governorate");
    const dayRows = await db
      .prepare(
        "SELECT day_of_week, COUNT(*) AS n FROM delivery_route_request WHERE from_governorate = ? AND to_governorate = ? AND created_at > ? " +
          "GROUP BY day_of_week ORDER BY n DESC",
      )
      .bind(from, to, since30)
      .all<Record<string, unknown>>();
    // «السائقون على هذا الطريق الآن»: خطوط السائقين المقبولين المستقبلين
    // على زوج المحافظتين — اتجاه الخط (to_governorates_json) يُفكّ في JS
    // كالأصل في loadRoutes (لا json_* في SQL — PostgreSQL).
    const routeRows = await db
      .prepare(
        "SELECT r.driver_profile_id, r.to_governorates_json FROM driver_route r " +
          "JOIN driver_profile p ON p.id = r.driver_profile_id " +
          "WHERE r.from_governorate = ? AND p.status = 'approved' AND p.accepting_new = 1",
      )
      .bind(from)
      .all<Record<string, unknown>>();
    let driversOnRoute = 0;
    for (const routeRow of routeRows.results) {
      let destinations: string[] = [];
      try {
        destinations = JSON.parse(String(routeRow.to_governorates_json ?? "[]")) as string[];
      } catch {
        destinations = [];
      }
      if (destinations.includes(to)) driversOnRoute += 1;
    }
    out.push({
      fromGovernorate: from,
      toGovernorate: to,
      requests: rowNumber(raw, "n"),
      projects: rowNumber(raw, "projects"),
      days: dayRows.results.map(d => ({
        day: d.day_of_week === null || d.day_of_week === undefined ? null : rowString(d, "day_of_week"),
        count: rowNumber(d, "n"),
      })),
      lastRequestAt: rowNumber(raw, "last_at"),
      driversOnRoute,
    });
  }
  return out;
}
