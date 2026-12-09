/**
 * Delivery v2 route requests and driver picking (خطة التسليم 4أ — المواصفة
 * §8): O-03 «أريد سائقاً لهذا الطريق» من الدليل (يُبلغ الإدارة بمكان
 * النقص — جدول 0023 delivery_route_request؛ الطريق نفسه خلال نافذة
 * [اقتراح] يُسجَّل عاديًا مع تنبيه «سبق أن طلبت هذا الطريق») وO-14
 * «اختيار سائق من طلبات مانج» (المفضلون واستعملتهم مؤخرًا بلا غير
 * المتاحين وبلا المستخدم نفسه إن كان سائقًا).
 */
import { newId, rowNumber, rowString, getSetting, type Db } from "../../db/db.ts";
import { HttpError } from "../../http.ts";
import { randomToken } from "../../crypto.ts";
import { findOwnProject } from "./projects.ts";
import { parseSnapshot } from "./driverApplication.ts";
import { notifyAdmins, JORDAN_GOVERNORATES_LIST } from "./driverValidation.ts";

export const ROUTE_REQUEST_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type RouteRequestDay = (typeof ROUTE_REQUEST_DAYS)[number];

export interface RouteRequestReceipt {
  duplicate: boolean;
}

/** O-03: «أريد سائقاً لهذا الطريق» — يسجَّل عاديًا دائمًا (يزيد العدد لدى
 *  الإدارة) ويُعاد duplicate=true حين طُلب الطريق نفسه من المشروع نفسه
 *  داخل نافذة الأيام [اقتراح] — العرض «سبق أن طلبت هذا الطريق، والإدارة
 *  على علم.» */
export async function submitRouteRequest(
  db: Db,
  callerIdentityId: string,
  input: {
    projectId: string;
    fromGovernorate: string;
    toGovernorate: string;
    dayOfWeek?: string | null;
  },
  now: number,
): Promise<RouteRequestReceipt> {
  const project = await findOwnProject(db, callerIdentityId, input.projectId);
  if (!JORDAN_GOVERNORATES_LIST.includes(input.fromGovernorate)) {
    throw new HttpError(400, "bad_request", { field: "fromGovernorate" });
  }
  if (!JORDAN_GOVERNORATES_LIST.includes(input.toGovernorate)) {
    throw new HttpError(400, "bad_request", { field: "toGovernorate" });
  }
  if (input.fromGovernorate === input.toGovernorate) {
    throw new HttpError(400, "bad_request", { field: "toGovernorate", reason: "same_governorate" });
  }
  let day: RouteRequestDay | null = null;
  if (typeof input.dayOfWeek === "string" && input.dayOfWeek.length > 0) {
    if (!(ROUTE_REQUEST_DAYS as readonly string[]).includes(input.dayOfWeek)) {
      throw new HttpError(400, "bad_request", { field: "dayOfWeek" });
    }
    day = input.dayOfWeek as RouteRequestDay;
  }
  const duplicateWindowDays = await getSetting<number>(db, "delivery.route_request_duplicate_days", 7);
  const duplicate = await db
    .prepare(
      "SELECT id FROM delivery_route_request WHERE project_id = ? AND from_governorate = ? AND to_governorate = ? AND created_at > ?",
    )
    .bind(
      project.id,
      input.fromGovernorate,
      input.toGovernorate,
      now - duplicateWindowDays * 24 * 60 * 60 * 1000,
    )
    .first<Record<string, unknown>>();
  await db
    .prepare(
      "INSERT INTO delivery_route_request (id, project_id, from_governorate, to_governorate, day_of_week, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(newId("drreq", randomToken), project.id, input.fromGovernorate, input.toGovernorate, day, now)
    .run();
  // §12.4: «طلب سائق لـ{من} ← {إلى}.» — إشعار لكل طلب (التجميع اليومي
  // [اقتراح] مؤجل — مسجل في تقرير الجزء؛ الافتراض الصادق المسجل).
  await notifyAdmins(
    db,
    {
      type: "dv2_a_route_request",
      targetPath: "/v2/admin/delivery/route-requests",
      payload: { from: input.fromGovernorate, to: input.toGovernorate, project: project.name },
      idempotencyKey: `dv2_route_request:${project.id}:${now}`,
    },
    now,
  );
  return { duplicate: duplicate !== null };
}

/* ─── O-14: «من يوصّل الطلب؟» — المفضلون واستعملتهم مؤخرًا ────────────── */

export interface DriverPickRow {
  driverProfileId: string;
  displayName: string;
  driverNo: number | null;
  photoMediaId: string | null;
  /** «{السعر} لهذا الطريق» إن كان معروفاً (سعر خط السائق). */
  routePriceMinor: string | null;
}

export interface DriverPickList {
  favorites: DriverPickRow[];
  /** آخر 5 سائقين حجز معهم (غير المفضلين). */
  recent: DriverPickRow[];
}

/** O-14 — لا يظهر: غير المتاحين (الموقوف أو غير المستقبل)، والمستخدم
 *  نفسه إن كان سائقًا. القسمان فارغان؟ لا تظهر الورقة (العميل يفتح O-01
 *  بوضع الاختيار مباشرة). */
export async function ownerDriverPickList(
  db: Db,
  callerIdentityId: string,
  projectId: string,
  route: { fromGovernorate: string; toGovernorate: string },
): Promise<DriverPickList> {
  const project = await findOwnProject(db, callerIdentityId, projectId);
  // سطر سعر السائق مخزّن بزوج المحافظات الموحّد (from <= to) و«كل سعر
  // للاتجاهين» (D-02.5) — فالبحث بالنفس الزوج الموحّد أياً كان اتجاه السفر.
  const priceFrom =
    route.fromGovernorate <= route.toGovernorate ? route.fromGovernorate : route.toGovernorate;
  const priceTo = route.fromGovernorate <= route.toGovernorate ? route.toGovernorate : route.fromGovernorate;
  // المستخدم نفسه إن كان سائقًا لا يظهر.
  const ownDriver = await db
    .prepare("SELECT id FROM driver_profile WHERE identity_id = ?")
    .bind(callerIdentityId)
    .first<Record<string, unknown>>();
  const ownDriverId = ownDriver === null ? "" : rowString(ownDriver, "id");

  const loadRow = (raw: Record<string, unknown>): DriverPickRow => {
    const snapshot = parseSnapshot(
      raw.v2_last_submitted_json === null || raw.v2_last_submitted_json === undefined
        ? null
        : String(raw.v2_last_submitted_json),
    );
    return {
      driverProfileId: rowString(raw, "id"),
      displayName: snapshot?.s1.displayName ?? "—",
      driverNo: raw.driver_no === null || raw.driver_no === undefined ? null : rowNumber(raw, "driver_no"),
      photoMediaId: snapshot?.s1.photoMediaId ?? null,
      routePriceMinor:
        raw.route_price_minor === null || raw.route_price_minor === undefined
          ? null
          : String(raw.route_price_minor),
    };
  };

  const favorites = await db
    .prepare(
      `SELECT d.id, d.driver_no, d.v2_last_submitted_json, rp.price_minor AS route_price_minor ` +
        `FROM delivery_favorite_driver f JOIN driver_profile d ON d.id = f.driver_profile_id ` +
        `LEFT JOIN driver_route_price rp ON rp.driver_profile_id = d.id AND rp.from_governorate = ? AND rp.to_governorate = ? ` +
        `WHERE f.project_id = ? AND d.status = 'approved' AND d.accepting_new = 1 AND d.id != ? ` +
        `ORDER BY f.created_at DESC`,
    )
    .bind(priceFrom, priceTo, project.id, ownDriverId)
    .all<Record<string, unknown>>();

  const recent = await db
    .prepare(
      `SELECT d.id, d.driver_no, d.v2_last_submitted_json, rp.price_minor AS route_price_minor, MAX(b.created_at) AS last_booking ` +
        `FROM delivery_booking b JOIN driver_profile d ON d.id = b.driver_profile_id ` +
        `LEFT JOIN driver_route_price rp ON rp.driver_profile_id = d.id AND rp.from_governorate = ? AND rp.to_governorate = ? ` +
        `WHERE b.project_id = ? AND d.status = 'approved' AND d.accepting_new = 1 AND d.id != ? ` +
        `AND d.id NOT IN (SELECT driver_profile_id FROM delivery_favorite_driver WHERE project_id = ?) ` +
        `GROUP BY d.id, d.driver_no, d.v2_last_submitted_json, rp.price_minor ` +
        `ORDER BY last_booking DESC LIMIT 5`,
    )
    .bind(priceFrom, priceTo, project.id, ownDriverId, project.id)
    .all<Record<string, unknown>>();

  return {
    favorites: favorites.results.map(loadRow),
    recent: recent.results.map(loadRow),
  };
}
