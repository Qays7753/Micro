/**
 * Delivery v2 driver directory (delivery plan part 3ب — الدليل والحجز
 * والرد؛ spec §7 V-01/V-02, §8 O-01/O-02/O-04/O-03 and O-16): the public
 * and owner-facing driver directory — matching, ordering levels, the driver's
 * public profile file, favorites, and the O-03 route request.
 *
 * Binding rules this module keeps:
 *  - «الفلتر يفلتر فقط» (§8/O-01 قواعد المطابقة): from/to/day/vehicle/
 *    favorites; the booking form is never prefilled by the filter — the
 * «من» prefill comes from the PROJECT location alone (O-05 §2).
 *  - «الخط المعلَّم لا أخرج هذا الأسبوع لا يُحتسب» — paused-week lines are
 *    skipped from matching; the week runs Saturday→Friday.
 *  - «سائق جديد»: treated as the average rating of all approved drivers
 *    (decision 12), badge kept — with an empty rating table (D-003) the
 *    effective rating is honestly 0 for everyone; the daily recomputation
 *    cache lands with 3د's ratings, documented in the part report.
 *  - «الهاتف لا يصل للهاتف أصلاً» (V-02/§2.3): the guest's profile read
 *    returns NO phone — the hiding is server-side, never client-only.
 *  - «لا يظهر: من أوقف الطلبات، وغير المقبول، والموقوف» — the directory
 *    lists approved+accepting drivers only; a paused/suspended driver opens
 *    the «غير متاح» state from the file read (V-02 decision 14).
 *  - «السائق نفسه يظهر وعليه شارة أنت» — the caller's own driver card is
 *    kept in the list and flagged (selection mode excludes it instead).
 */

import { newId, rowNumber, rowString, type Db } from "../../db/db.ts";
import { driverReputation } from "./rating.ts";
import { randomToken } from "../../crypto.ts";
import { HttpError } from "../../http.ts";
import {
  loadPrices,
  loadProfileRow,
  loadProfileRows,
  loadRoutes,
  loadRoutesForDrivers,
  parseJsonArray,
} from "./driverStateViews.ts";
import { DELIVERY_V2_TARGETS } from "./notifications.ts";
import { notifyAdmins } from "./driverValidation.ts";
import { getSetting } from "../../db/db.ts";

/* ─── Directory matching (§8/O-01 قواعد المطابقة والترتيب) ─────────────── */

export interface DirectoryFilter {
  fromGovernorate: string | null;
  toGovernorate: string | null;
  day: string | null;
  vehicleType: string | null;
  favoritesOnly: boolean;
}

export interface DirectoryCard {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  vehicleType: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  /** متوسط التقييم الفعلي (سائق جديد = متوسط الكل — قرار 12). */
  effectiveRating: number;
  /** تقييمه هو (صفر صادق حتى 3د على قاعدة فارغة). */
  ownRating: number;
  isNewDriver: boolean;
  completedCount: number;
  favorite: boolean;
  isSelf: boolean;
  /** «لهم خط {اليوم} على هذا الطريق» — مستوى الترتيب داخل النتيجة. */
  level: "line_that_day" | "line_other_day" | "covers_route" | "line_day" | "other" | "unfiltered";
  /** وقت جلب خطه المطابق (تلميح O-05 §3: «الجلب عادة {الوقت}»). */
  linePickupTime: string | null;
}

interface DriverRowLite {
  id: string;
  driverNo: number | null;
  acceptingNew: boolean;
}

async function loadDirectoryDrivers(db: Db): Promise<DriverRowLite[]> {
  const rows = await db
    .prepare(
      "SELECT id, driver_no, accepting_new FROM driver_profile WHERE status = 'approved' AND accepting_new = 1",
    )
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    id: rowString(row, "id"),
    driverNo: row.driver_no === null || row.driver_no === undefined ? null : rowNumber(row, "driver_no"),
    acceptingNew: Number(row.accepting_new) === 1,
  }));
}

/** متوسط تقييم كل السائقين المعتمدين (قرار 12) — قاعدة فارغة ⇒ 0 صادق.
 * ديليفري v2 — الجزء 4ب (08/12/2026): المصدر صار دفتر v2 (delivery_rating
 * — نفس قاعدة rating.ts: المحسوب = غير المُزال بقرار إدارة IS NOT TRUE
 * بقرار 15)؛ كان يقرأ جدول task_rating المسقط (شوهد دائماً فارغاً —
 * السمعة الحية كانت تكتب delivery_rating حصراً). */
async function allDriversAverageRating(db: Db): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COALESCE(AVG(r.stars), 0) AS avg_stars FROM delivery_rating r WHERE r.objection_removed IS NOT TRUE",
    )
    .first<Record<string, unknown>>();
  if (row === null || row.avg_stars === undefined || row.avg_stars === null) return 0;
  return Number(row.avg_stars);
}

async function driverStats(
  db: Db,
  driverProfileIds: string[],
): Promise<Map<string, { ownRating: number; completed: number }>> {
  const stats = new Map<string, { ownRating: number; completed: number }>();
  if (driverProfileIds.length === 0) return stats;
  // قراءة مجمعة واحدة بلا ربط مصفوفات (D1-style binds): كل الصفوف ثم مطابقة في الذاكرة
  // (4ب: المصدر delivery_rating v2 — غير المُزال بقرار إدارة؛ كان task_rating v1)
  const ratingRows = await db
    .prepare(
      "SELECT driver_profile_id, COALESCE(AVG(stars), 0) AS avg_stars FROM delivery_rating " +
        "WHERE objection_removed IS NOT TRUE GROUP BY driver_profile_id",
    )
    .all<Record<string, unknown>>();
  const completedRows = await db
    .prepare(
      "SELECT driver_profile_id, COUNT(*) AS n FROM delivery_booking " +
        "WHERE status = 'completed' GROUP BY driver_profile_id",
    )
    .all<Record<string, unknown>>();
  const ratings = new Map<string, number>();
  for (const row of ratingRows.results) {
    ratings.set(rowString(row, "driver_profile_id"), Number(row.avg_stars));
  }
  const completed = new Map<string, number>();
  for (const row of completedRows.results) {
    completed.set(rowString(row, "driver_profile_id"), Number(row.n));
  }
  for (const id of driverProfileIds) {
    stats.set(id, {
      ownRating: ratings.get(id) ?? 0,
      completed: completed.get(id) ?? 0,
    });
  }
  return stats;
}

async function listFavoriteDriverIds(db: Db, projectId: string): Promise<Set<string>> {
  const rows = await db
    .prepare("SELECT driver_profile_id FROM delivery_favorite_driver WHERE project_id = ?")
    .bind(projectId)
    .all<Record<string, unknown>>();
  return new Set(rows.results.map(row => rowString(row, "driver_profile_id")));
}

/** أمر ما قبل الإطلاق 3.6 (SYS-73): نوع مركبة كل مرشح بدفعة واحدة (أول
 * مركبة لكل سائق بترتيب ثابت) — بدل استعلام لكل سائق عند فلتر المركبة. */
async function loadFirstVehicleTypes(
  db: Db,
  driverProfileIds: string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const id of driverProfileIds) out.set(id, null);
  if (driverProfileIds.length === 0) return out;
  const placeholders = driverProfileIds.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      "SELECT id, driver_profile_id, vehicle_type FROM driver_vehicle " +
        `WHERE driver_profile_id IN (${placeholders}) ORDER BY driver_profile_id, id`,
    )
    .bind(...driverProfileIds)
    .all<Record<string, unknown>>();
  for (const row of rows.results) {
    const id = rowString(row, "driver_profile_id");
    if (out.get(id) === null) {
      out.set(
        id,
        row.vehicle_type === null || row.vehicle_type === undefined ? null : String(row.vehicle_type),
      );
    }
  }
  return out;
}

/** هل غطّى السائق أطراف الفلتر المحددة؟ (يوصّلها + محافظته؛ الفارغ يُتخطى) */
function coversBothGovernorates(
  serving: string[],
  home: string | null,
  from: string | null,
  to: string | null,
): boolean {
  const covered = new Set([...serving, ...(home === null ? [] : [home])]);
  if (from !== null && !covered.has(from)) return false;
  if (to !== null && !covered.has(to)) return false;
  return true;
}

/** خط مطابق للفلتر (من = من الفلتر، وإلى يحتوي إلى الفلتر) وبلا أسبوع معلق. */
interface RouteLite {
  fromGovernorate: string;
  toGovernorates: string[];
  days: string[];
  pickupTime: string;
  pausedWeek: boolean;
}

function matchingRoute(routes: RouteLite[], filter: DirectoryFilter): RouteLite | null {
  for (const route of routes) {
    if (route.pausedWeek) continue; // «لا أخرج هذا الأسبوع» لا يُحتسب
    const fromOk = filter.fromGovernorate === null || route.fromGovernorate === filter.fromGovernorate;
    if (!fromOk) continue;
    if (filter.toGovernorate !== null && !route.toGovernorates.includes(filter.toGovernorate)) continue;
    if (filter.day !== null && !route.days.includes(filter.day)) continue;
    return route;
  }
  return null;
}

/** خط يطابق الطريق بغض النظر عن اليوم (لمستويات «لهم خط على هذا الطريق»). */
function routeOnPath(routes: RouteLite[], filter: DirectoryFilter): RouteLite | null {
  for (const route of routes) {
    if (route.pausedWeek) continue;
    const fromOk = filter.fromGovernorate === null || route.fromGovernorate === filter.fromGovernorate;
    if (!fromOk) continue;
    if (filter.toGovernorate !== null && !route.toGovernorates.includes(filter.toGovernorate)) continue;
    return route;
  }
  return null;
}

export interface DirectoryLevel {
  level: DirectoryCard["level"];
  drivers: DirectoryCard[];
}

export interface DirectoryResult {
  /** مجموع السائقين المطابقين للفلاتر (سطر النتيجة «12 سائقاً»). */
  total: number;
  levels: DirectoryLevel[];
}

/** O-01/V-01 — the directory read. CallerIdentity: null = guest (V-01).
 * أمر ما قبل الإطلاق 3.6 (SYS-73): الملفات والمركبات والخطوط لكل المرشحين
 * بدفعات IN محددة (لا استعلام لكل سائق — كان N+1)، وسقف نتيجة بعد الفلترة
 * (delivery.directory_result_cap، افتراضي 100) — لا ترقيم قبل الفلترة. */
export async function listDirectory(
  db: Db,
  filter: DirectoryFilter,
  opts: {
    projectId: string | null;
    selfDriverProfileId: string | null;
    excludeDriverProfileId: string | null;
  },
): Promise<DirectoryResult> {
  const drivers = await loadDirectoryDrivers(db);
  const visible = drivers.filter(driver => driver.id !== opts.excludeDriverProfileId);
  const ids = visible.map(driver => driver.id);
  const [stats, favorites, globalAvg, profiles, routesByDriver, vehicleTypes, cap] = await Promise.all([
    driverStats(db, ids),
    opts.projectId === null ? Promise.resolve(new Set<string>()) : listFavoriteDriverIds(db, opts.projectId),
    allDriversAverageRating(db),
    /* 3.6/SYS-73: دفعة واحدة لكل المرشحين — لا استعلام لكل سائق. */
    loadProfileRows(db, ids),
    loadRoutesForDrivers(db, ids),
    filter.vehicleType === null
      ? Promise.resolve(new Map<string, string | null>())
      : loadFirstVehicleTypes(db, ids),
    getSetting<number>(db, "delivery.directory_result_cap", 100),
  ]);

  const cards: DirectoryCard[] = [];
  for (const driver of visible) {
    const profile = profiles.get(driver.id) ?? null;
    if (profile === null) continue;
    if (filter.vehicleType !== null) {
      const vehicleType = vehicleTypes.get(driver.id) ?? null;
      if (vehicleType !== filter.vehicleType) continue;
    }
    const routes = (routesByDriver.get(driver.id) ?? []).map(route => ({
      fromGovernorate: route.fromGovernorate,
      toGovernorates: route.toGovernorates,
      days: route.days,
      pickupTime: route.pickupTime,
      pausedWeek: route.pausedWeek,
    }));
    if (filter.favoritesOnly && !favorites.has(driver.id)) continue;
    if (filter.fromGovernorate !== null || filter.toGovernorate !== null) {
      const line = matchingRoute(routes, filter);
      const onPath = line ?? routeOnPath(routes, filter);
      const covers = coversBothGovernorates(
        parseJsonArray(profile.servingJson),
        profile.homeGovernorate,
        filter.fromGovernorate,
        filter.toGovernorate,
      );
      if (onPath === null && !covers) continue;
    }
    const stat = stats.get(driver.id) ?? { ownRating: 0, completed: 0 };
    const isNewDriver = stat.completed === 0 && stat.ownRating === 0;
    const effectiveRating = isNewDriver ? globalAvg : stat.ownRating;
    let level: DirectoryCard["level"] = "unfiltered";
    let linePickupTime: string | null = null;
    const routeFilterActive = filter.fromGovernorate !== null || filter.toGovernorate !== null;
    if (routeFilterActive) {
      const exactDay = matchingRoute(routes, filter);
      const onPath = exactDay ?? routeOnPath(routes, filter);
      linePickupTime = exactDay?.pickupTime ?? onPath?.pickupTime ?? null;
      if (exactDay !== null && filter.day !== null) level = "line_that_day";
      else if (onPath !== null && filter.day !== null) level = "line_other_day";
      else if (onPath !== null) level = "covers_route";
      else level = "other";
    } else if (filter.day !== null) {
      const line = matchingRoute(routes, filter);
      linePickupTime = line?.pickupTime ?? null;
      level = line !== null ? "line_day" : "other";
    }
    cards.push({
      driverProfileId: driver.id,
      driverNo: driver.driverNo,
      displayName: profile.displayName,
      photoMediaId: profile.photoMediaId,
      vehicleType: null,
      homeGovernorate: profile.homeGovernorate,
      homeArea: profile.homeArea,
      effectiveRating,
      ownRating: stat.ownRating,
      isNewDriver,
      completedCount: stat.completed,
      favorite: favorites.has(driver.id),
      isSelf: opts.selfDriverProfileId === driver.id,
      level,
      linePickupTime,
    });
  }

  const orderWeight: Record<DirectoryCard["level"], number> = {
    line_that_day: 0,
    line_day: 0,
    line_other_day: 1,
    covers_route: 1,
    other: 2,
    unfiltered: 2,
  };
  cards.sort((a, b) => {
    const levelDiff = orderWeight[a.level] - orderWeight[b.level];
    if (levelDiff !== 0) return levelDiff;
    if (b.effectiveRating !== a.effectiveRating) return b.effectiveRating - a.effectiveRating;
    if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
    return (a.driverNo ?? 0) - (b.driverNo ?? 0);
  });
  /* أمر ما قبل الإطلاق 3.6 (SYS-73): سقف النتيجة بعد الفلترة والترتيب —
   * حد قابلية التوسع على ما يُعاد فقط، بلا ترقيم قبل الفلترة. */
  const capped = cards.length > cap ? cards.slice(0, cap) : cards;

  const levels: DirectoryLevel[] = [];
  for (const level of [
    "line_that_day",
    "line_other_day",
    "covers_route",
    "line_day",
    "other",
    "unfiltered",
  ] as const) {
    const group = capped.filter(card => card.level === level);
    if (group.length > 0) levels.push({ level, drivers: group });
  }
  return { total: capped.length, levels };
}

/* ─── O-04/V-02 — the driver's public file ─────────────────────────────── */

export interface DriverPublicProfile {
  driverProfileId: string;
  driverNo: number | null;
  displayName: string | null;
  photoMediaId: string | null;
  vehicleType: string | null;
  homeGovernorate: string | null;
  homeArea: string | null;
  servingGovernorates: string[];
  fullDayEnabled: boolean;
  fullDayPriceMinor: string | null;
  availability: "available" | "paused" | "unavailable";
  /** null للزائر: «الرقم لا يُرسل إلى الهاتف أصلاً» (V-02/§2.3). */
  phone: string | null;
  routes: {
    id: string;
    fromGovernorate: string;
    toGovernorates: string[];
    days: string[];
    pickupTime: string;
    pausedWeek: boolean;
  }[];
  prices: { fromGovernorate: string; toGovernorate: string; priceMinor: string }[];
  favorite: boolean;
  /** 2.2.9 كتلة السمعة (الجزء 3د): كل الأرقام من الخادم حصرًا — المعدّل
   * و«من كم مشروعاً» و«أكمل X من Y» و«سائق منذ»؛ null لسائق جديد. */
  reputation: {
    averageText: string | null;
    ratingCount: number;
    projectCount: number;
    isNew: boolean;
    completedCount: number;
    confirmedEverCount: number;
    driverSinceMonth: string;
  } | null;
}

export async function getDriverPublicProfile(
  db: Db,
  driverProfileId: string,
  opts: { authenticated: boolean; favoriteProjectId: string | null; selfDriverProfileId: string | null },
): Promise<DriverPublicProfile> {
  const driverRow = await db
    .prepare("SELECT id, status, accepting_new FROM driver_profile WHERE id = ?")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  if (driverRow === null) {
    throw new HttpError(404, "not_found", { reason: "driver_not_found" });
  }
  const status = rowString(driverRow, "status");
  if (status !== "approved") {
    // «غير متاح»: الصورة والاسم فقط — بلا ذكر السبب (V-02 قرار 14)
    const profile = await loadProfileRow(db, driverProfileId);
    return {
      driverProfileId,
      driverNo: profile?.driverNo ?? null,
      displayName: profile?.displayName ?? null,
      photoMediaId: profile?.photoMediaId ?? null,
      vehicleType: null,
      homeGovernorate: null,
      homeArea: null,
      servingGovernorates: [],
      fullDayEnabled: false,
      fullDayPriceMinor: null,
      availability: "unavailable",
      phone: null,
      routes: [],
      prices: [],
      favorite: false,
      reputation: null,
    };
  }
  const profile = await loadProfileRow(db, driverProfileId);
  if (profile === null) throw new HttpError(404, "not_found", { reason: "driver_profile_missing" });
  const vehicleRow = await db
    .prepare("SELECT vehicle_type FROM driver_vehicle WHERE driver_profile_id = ? LIMIT 1")
    .bind(driverProfileId)
    .first<Record<string, unknown>>();
  const availability = Number(driverRow.accepting_new) === 1 ? "available" : "paused";
  const routes = await loadRoutes(db, driverProfileId);
  const prices = (await loadPrices(db, driverProfileId)).map(price => ({
    fromGovernorate: price.fromGovernorate,
    toGovernorate: price.toGovernorate,
    priceMinor: price.priceMinor,
  }));
  const favorites =
    opts.favoriteProjectId === null
      ? new Set<string>()
      : await listFavoriteDriverIds(db, opts.favoriteProjectId);
  return {
    driverProfileId,
    driverNo: profile.driverNo,
    displayName: profile.displayName,
    photoMediaId: profile.photoMediaId,
    vehicleType:
      vehicleRow === null || vehicleRow.vehicle_type === null || vehicleRow.vehicle_type === undefined
        ? null
        : String(vehicleRow.vehicle_type),
    homeGovernorate: profile.homeGovernorate,
    homeArea: profile.homeArea,
    servingGovernorates: parseJsonArray(profile.servingJson),
    fullDayEnabled: profile.fullDayEnabled === 1,
    fullDayPriceMinor: profile.fullDayPriceMinor,
    availability,
    phone: opts.authenticated && opts.selfDriverProfileId === null ? profile.phone : null,
    routes: routes.map(route => ({
      id: route.id,
      fromGovernorate: route.fromGovernorate,
      toGovernorates: route.toGovernorates,
      days: route.days,
      pickupTime: route.pickupTime,
      pausedWeek: route.pausedWeek,
    })),
    prices,
    favorite: favorites.has(driverProfileId),
    reputation: await driverReputation(db, driverProfileId),
  };
}

/** ملف السائق برقمه الثابت (الرابط المشارَك «/d/1042»). */
export async function getDriverPublicProfileByNo(
  db: Db,
  driverNo: number,
  opts: { authenticated: boolean; favoriteProjectId: string | null; selfDriverProfileId: string | null },
): Promise<DriverPublicProfile> {
  const row = await db
    .prepare("SELECT id FROM driver_profile WHERE driver_no = ?")
    .bind(driverNo)
    .first<Record<string, unknown>>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "driver_not_found" });
  return getDriverPublicProfile(db, rowString(row, "id"), opts);
}

/* ─── Favorites (O-01 «المفضلون» + O-04 القلب) ────────────────────────── */

export async function toggleFavorite(
  db: Db,
  projectId: string,
  driverProfileId: string,
  favorite: boolean,
  now: number,
): Promise<void> {
  if (favorite) {
    await db
      .prepare(
        "INSERT INTO delivery_favorite_driver (id, project_id, driver_profile_id, created_at) " +
          "VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .bind(newId("dfv", randomToken), projectId, driverProfileId, now)
      .run();
  } else {
    await db
      .prepare("DELETE FROM delivery_favorite_driver WHERE project_id = ? AND driver_profile_id = ?")
      .bind(projectId, driverProfileId)
      .run();
  }
}

/* ─── O-03 «أريد سائقاً لهذا الطريق» ──────────────────────────────────── */

export async function requestRouteDriver(
  db: Db,
  projectId: string,
  projectName: string,
  input: { fromGovernorate: string; toGovernorate: string; day: string | null },
  now: number,
): Promise<{ recentDuplicate: boolean }> {
  if (input.fromGovernorate.length === 0 || input.toGovernorate.length === 0) {
    throw new HttpError(400, "bad_request", { fields: ["fromGovernorate", "toGovernorate"] });
  }
  // «الطريق نفسه خلال 7 أيام»: يسجّل عاديًا ويظهر للمستخدم أنه سبق طلبه
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const duplicate = await db
    .prepare(
      "SELECT id FROM delivery_route_request WHERE from_governorate = ? AND to_governorate = ? AND created_at > ? LIMIT 1",
    )
    .bind(input.fromGovernorate, input.toGovernorate, weekAgo)
    .first<Record<string, unknown>>();
  await db
    .prepare(
      "INSERT INTO delivery_route_request (id, project_id, from_governorate, to_governorate, day_of_week, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(newId("drr", randomToken), projectId, input.fromGovernorate, input.toGovernorate, input.day, now)
    .run();
  await notifyAdmins(
    db,
    {
      type: "dv2_a_route_request",
      targetPath: DELIVERY_V2_TARGETS.adminDriverRequests,
      payload: { project: projectName, from: input.fromGovernorate, to: input.toGovernorate },
      idempotencyKey: `dv2_route_request:${projectId}:${now}`,
    },
    now,
  );
  return { recentDuplicate: duplicate !== null };
}
