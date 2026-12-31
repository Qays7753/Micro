/**
 * لوحة الإدارة — الخطوة 5 (أ.6 وأ.12 البندان 5 و6): نقاط القراءة الأربع
 * للبحث وصفحة الشخص — نقطة واحدة تقرأ المصادر القائمة نفسها (الهويات
 * والحجوزات والإعلانات) وتعيد الأقسام الثلاثة بحد 5 لكل قسم، ونقطة الشخص
 * ببياناته وصفاته وروابطها وإعلاناته، وعرض الحجز للقراءة (شاشة الحجز
 * الإدارية نفسها بلا شريط قرار للحجز الذي ليس لدى الإدارة — أ.11 البند 5)،
 * وعرض الإعلان للقراءة من مراجعة السوق مع إجراء الإيقاف والإعادة (أ.6).
 *
 *  - المدير وحده (نقطة فحص المدير الواحدة من الخطوة 2 داخل كل نقطة).
 *  - قراءة فقط: لا جدول جديد ولا ترحيل ولا كتابة في أي مصدر.
 *  - بلا بيانات مانج وألا وصول لأي سجل مالي (أقل امتياز).
 *  - تفسير المدخل حرفياً كما في جدول أ.6؛ توثيق السلوك في تقرير الخطوة 5.
 */

import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { audit, DELIVERY_ADMIN_RECIPIENT_READ_ACTION } from "../audit.ts";
import { HttpError, jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { loadExecutionBooking } from "../application/delivery/executionSheets.ts";
import { codNetMinor } from "../application/delivery/executionMoney.ts";

function db(ctx: RouteContext): Db {
  return ctx.env.DB;
}

/** حد القسم الواحد في القائمة المنسدلة (أ.6): 5 نتائج لكل قسم. */
const SECTION_LIMIT = 5;

/** تفسير المدخل كما في جدول أ.6 — دالة خالصة تُختبر لكل نوع مدخل.
 *
 *  - فيه @: إيميل.
 *  - يبدأ بـ07 أو 9627 أو +9627 وبقيته أرقام: هاتف (يُوحَّد إلى 07… قبل
 *    البحث).
 *  - أرقام فقط: رقم حجز ورقم إعلان معاً — إلا إن كانت 10 أرقام تبدأ بـ07
 *    فهاتف.
 *  - B-20931: رقم حجز (صيغة v3).
 *  - يبدأ بـlst_ (معرّف الإعلان الحقيقي في النظام — لا رقم عددي مستقل
 *    للإعلان): إعلان بالمعرّف (التفسير الأمين لـ«رقم الإعلان»، موثق في
 *    التقرير).
 *  - غير ذلك: اسم شخص. */
export type AdminSearchKind = "email" | "phone" | "number" | "booking_ref" | "listing_id" | "name";

export interface ParsedAdminSearchQuery {
  kind: AdminSearchKind;
  /** القيمة كما تُبحث بها: الإيميل والاسم كما هما، والهاتف المحلي بصيغة
   * 07…، والأرقام كسلسلة أرقام، ورقم الحجز دون البادئة. */
  value: string;
  /** للهاتف: الصيغة العالمية المكافئة (962…) إلى جانب المحلية (07…) —
   * فتطابق النسخ المخزنة بأي من الصيغتين معاً. وإلا null. */
  alt: string | null;
}

export function parseAdminSearchQuery(raw: string): ParsedAdminSearchQuery | null {
  const q = raw.trim();
  if (q.length === 0) return null;
  if (q.includes("@")) return { kind: "email", value: q.toLowerCase(), alt: null };
  if (/^07\d+$/.test(q)) {
    /* التوحيد (أ.6): الصيغتان المحلية والعالمية تبحثان معاً — فتطابق النسخ المخزنة
     * بأي من 0790000010 و96279000010 و+962790000010. */
    return { kind: "phone", value: q, alt: `962${q.slice(1)}` };
  }
  if (/^\+?9627\d+$/.test(q)) {
    const digits = q.replace("+", "");
    return { kind: "phone", value: `0${digits.slice(3)}`, alt: digits };
  }
  if (/^\d+$/.test(q)) {
    if (q.length === 10 && q.startsWith("07")) {
      return { kind: "phone", value: q, alt: `962${q.slice(1)}` };
    }
    return { kind: "number", value: q, alt: null };
  }
  if (/^B-\d+$/i.test(q)) return { kind: "booking_ref", value: q.slice(2), alt: null };
  if (/^lst_[A-Za-z0-9_-]+$/.test(q)) return { kind: "listing_id", value: q, alt: null };
  return { kind: "name", value: q.toLowerCase(), alt: null };
}

/** صف شخص واحد من قسم «أشخاص» — الحالة الصادقة لكل مطابقة. */
interface AdminSearchPerson {
  identityId: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
  suspended: boolean;
  /** سطر الصفات كما يعرض: «سائق 1042 · مورد» — أو null. */
  line: string | null;
  /** مطابقة تامة (الاسم أو الإيميل أو الهاتف يساوي المدخل حرفياً). */
  exact: boolean;
}

/** صف حجز واحد من قسم «حجوزات». */
interface AdminSearchBooking {
  bookingNo: number;
  bookingId: string;
  status: string;
  projectName: string;
  driverName: string | null;
  /** الحالة الإدارية المفتوحة إن وُجدت — يفتح بها شاشة A-09، وإلا عرض
   * الحجز للقراءة بلا شريط قرار (أ.11 البند 5). */
  openCaseId: string | null;
}

/** صف إعلان واحد من قسم «إعلانات». */
interface AdminSearchListing {
  listingId: string;
  title: string;
  status: string;
}

interface PersonSearchRow {
  id: string;
  display_name: string;
  email: string;
  is_admin: number;
  suspension_reason: string | null;
  driver_no: number | null;
  driver_status: string | null;
  vendor_status: string | null;
}

/** قراءة الأشخاص المطابقين من الجداول القائمة نفسها التي تقرأ منها نقطة
 * البحث الإدارية القائمة (network_identity ونسخ عمل المورد والسائق —
 * المكانان الوحيدان اللذان يسكنهما الهاتف) — بحد القسم وإظهار التامة
 * أولاً. */
async function searchPeople(database: Db, parsed: ParsedAdminSearchQuery): Promise<AdminSearchPerson[]> {
  const like = `%${parsed.value}%`;
  let rows: Record<string, unknown>[];
  if (parsed.kind === "phone") {
    /* الهاتف بالصيغتين معاً (التوحيد): 07… و962… — فتطابق نسخ العمل أياً
     * كانت صيغة التخزين (0790000010 أو 962790000010 أو +962790000010). */
    const altLike = parsed.alt === null ? like : `%${parsed.alt}%`;
    const phoneRows = await database
      .prepare(
        "SELECT i.id, i.display_name, i.email, " +
          "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = i.id AND m.role = 'admin' AND m.status = 'active') AS is_admin, " +
          "(SELECT d.driver_no FROM driver_profile d WHERE d.identity_id = i.id ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS driver_no, " +
          "(SELECT d.status FROM driver_profile d WHERE d.identity_id = i.id ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS driver_status, " +
          /* الموجة 8 الخطوة 2 (أمر wave-8.md): حالة
           * المورد من mk_vendor/mk_listing
           * (نفس اشتقاق vendorStatus
           * في الجلسة)؛ وهاتف المورد
           * من أرقامه (mk_vendor_phone)
           * وأرقام اتصال
           * إعلاناته. */
          /* M-15: الحالة المُزالة قبل الاشتقاق. */
          "(SELECT CASE WHEN v.removed_at IS NOT NULL THEN 'removed' WHEN EXISTS(SELECT 1 FROM mk_listing l WHERE l.vendor_id = v.id AND l.status != 'draft') THEN 'active' ELSE 'draft' END " +
          "FROM mk_vendor v WHERE v.identity_id = i.id LIMIT 1) AS vendor_status, " +
          "(SELECT s.reason FROM identity_suspension s WHERE s.identity_id = i.id AND s.lifted_at IS NULL LIMIT 1) AS suspension_reason " +
          "FROM network_identity i " +
          "WHERE EXISTS (SELECT 1 FROM driver_profile d WHERE d.identity_id = i.id AND " +
          "(LOWER(d.v2_last_submitted_json) LIKE ? OR LOWER(d.v2_last_submitted_json) LIKE ?)) " +
          "OR EXISTS (SELECT 1 FROM mk_vendor v JOIN mk_vendor_phone vp ON vp.vendor_id = v.id WHERE v.identity_id = i.id " +
          "AND (vp.phone LIKE ? OR vp.phone LIKE ?)) " +
          "OR EXISTS (SELECT 1 FROM mk_listing l JOIN mk_vendor v ON v.id = l.vendor_id WHERE v.identity_id = i.id " +
          "AND ((l.contact_phone IS NOT NULL AND l.contact_phone LIKE ?) OR (l.whatsapp_phone IS NOT NULL AND l.whatsapp_phone LIKE ?))) " +
          "ORDER BY i.created_at DESC LIMIT ?",
      )
      .bind(like, altLike, like, altLike, like, altLike, SECTION_LIMIT + 10)
      .all<Record<string, unknown>>();
    rows = phoneRows.results;
  } else {
    const column = parsed.kind === "email" ? "LOWER(i.email)" : "LOWER(i.display_name)";
    const matched = await database
      .prepare(
        "SELECT i.id, i.display_name, i.email, " +
          "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = i.id AND m.role = 'admin' AND m.status = 'active') AS is_admin, " +
          "(SELECT d.driver_no FROM driver_profile d WHERE d.identity_id = i.id ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS driver_no, " +
          "(SELECT d.status FROM driver_profile d WHERE d.identity_id = i.id ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS driver_status, " +
          /* الموجة 8 الخطوة 2: الحالة المشتقة من
           * mk_vendor/mk_listing (نفس اشتقاق vendorStatus في الجلسة). */
          /* M-15: الحالة المُزالة قبل الاشتقاق. */
          "(SELECT CASE WHEN v.removed_at IS NOT NULL THEN 'removed' WHEN EXISTS(SELECT 1 FROM mk_listing l WHERE l.vendor_id = v.id AND l.status != 'draft') THEN 'active' ELSE 'draft' END " +
          "FROM mk_vendor v WHERE v.identity_id = i.id LIMIT 1) AS vendor_status, " +
          "(SELECT s.reason FROM identity_suspension s WHERE s.identity_id = i.id AND s.lifted_at IS NULL LIMIT 1) AS suspension_reason " +
          "FROM network_identity i WHERE " +
          column +
          " LIKE ? ORDER BY i.created_at DESC LIMIT ?",
      )
      .bind(like, SECTION_LIMIT + 10)
      .all<Record<string, unknown>>();
    rows = matched.results;
  }
  /* المطابقة التامة أولاً (أ.6): الاسم أو الإيميل أو الهاتف يساوي المدخل
   * حرفياً يتصدر قسمه. */
  const people: AdminSearchPerson[] = rows.map(row => {
    const person: PersonSearchRow = {
      id: String(row.id),
      display_name: String(row.display_name),
      email: String(row.email),
      is_admin: Number(row.is_admin ?? 0),
      suspension_reason:
        row.suspension_reason === null || row.suspension_reason === undefined
          ? null
          : String(row.suspension_reason),
      driver_no: row.driver_no === null || row.driver_no === undefined ? null : Number(row.driver_no),
      driver_status:
        row.driver_status === null || row.driver_status === undefined ? null : String(row.driver_status),
      vendor_status:
        row.vendor_status === null || row.vendor_status === undefined ? null : String(row.vendor_status),
    };
    const badges: string[] = [];
    if (person.driver_no !== null && person.driver_status === "approved")
      badges.push(`سائق ${person.driver_no}`);
    if (person.vendor_status !== null && person.vendor_status === "active") badges.push("مورد");
    return {
      identityId: person.id,
      displayName: person.display_name,
      email: person.email,
      isAdmin: person.is_admin > 0,
      suspended: person.suspension_reason !== null,
      line: badges.length > 0 ? badges.join(" · ") : null,
      exact:
        (parsed.kind === "email" && person.email.toLowerCase() === parsed.value) ||
        (parsed.kind === "name" && person.display_name.toLowerCase() === parsed.value),
    };
  });
  const exact = people.filter(person => person.exact);
  const rest = people.filter(person => !person.exact);
  return [...exact, ...rest].slice(0, SECTION_LIMIT);
}

/** قراءة الحجوزات بالرقم (booking_no الفريد) — القسم الثاني. الأرقام تُطابق
 * الرقم تطابقاً تاماً (الرقم هو المدخل)، والحالة الإدارية المفتوحة تُعاد
 * ليعرف فاتح الشاشة أهي A-09 أم عرض القراءة بلا شريط قرار. */
async function searchBookings(database: Db, parsed: ParsedAdminSearchQuery): Promise<AdminSearchBooking[]> {
  if (parsed.kind !== "number" && parsed.kind !== "booking_ref") return [];
  const bookingNo = Number(parsed.value);
  if (!Number.isInteger(bookingNo) || bookingNo <= 0) return [];
  const rows = await database
    .prepare(
      "SELECT b.id, b.booking_no, b.status, p.name AS project_name, d.v2_last_submitted_json AS driver_json, " +
        "(SELECT c.id FROM delivery_admin_case c WHERE c.booking_id = b.id AND c.resolved_at IS NULL " +
        "ORDER BY c.opened_at DESC, c.id DESC LIMIT 1) AS open_case_id " +
        "FROM delivery_booking b JOIN network_project p ON p.id = b.project_id " +
        "JOIN driver_profile d ON d.id = b.driver_profile_id WHERE b.booking_no = ? " +
        "ORDER BY b.created_at DESC LIMIT ?",
    )
    .bind(bookingNo, SECTION_LIMIT)
    .all<Record<string, unknown>>();
  return rows.results.map(row => {
    let driverName: string | null = null;
    try {
      const snapshot = JSON.parse(String(row.driver_json ?? "null")) as {
        s1?: { displayName?: string } | null;
      } | null;
      driverName = snapshot?.s1?.displayName ?? null;
    } catch {
      driverName = null;
    }
    return {
      bookingNo: Number(row.booking_no),
      bookingId: String(row.id),
      status: String(row.status),
      projectName: String(row.project_name),
      driverName,
      openCaseId:
        row.open_case_id === null || row.open_case_id === undefined ? null : String(row.open_case_id),
    };
  });
}

/** قراءة الإعلانات — القسم الثالث. «رقم الإعلان» في النظام هو معرّفه
 * (lst_…)؛ فالرقم العددي المحض لا يطابق إعلاناً اليوم (موثق في التقرير)،
 * والمعرّف الكامل أو بادئته يطابقان، والتامة أولاً. */
async function searchListings(database: Db, parsed: ParsedAdminSearchQuery): Promise<AdminSearchListing[]> {
  if (parsed.kind !== "number" && parsed.kind !== "listing_id") return [];
  if (parsed.kind === "number") {
    /* الموجة 8 الخطوة 2: الإعلان من mk_listing. */
    const exactRow = await database
      .prepare("SELECT id, title, status FROM mk_listing WHERE id = ? LIMIT 1")
      .bind(parsed.value)
      .first<Record<string, unknown>>();
    return exactRow === null
      ? []
      : [{ listingId: String(exactRow.id), title: String(exactRow.title), status: String(exactRow.status) }];
  }
  const rows = await database
    .prepare(
      "SELECT id, title, status FROM mk_listing WHERE id = ? OR id LIKE ? ORDER BY (id = ?) DESC, created_at DESC LIMIT ?",
    )
    .bind(parsed.value, `${parsed.value}%`, parsed.value, SECTION_LIMIT)
    .all<Record<string, unknown>>();
  return rows.results.map(row => ({
    listingId: String(row.id),
    title: String(row.title),
    status: String(row.status),
  }));
}

/** GET /api/admin/search?q= — نقطة البحث الواحدة (أ.6/أ.12 البند 5): الأقسام
 * الثلاثة بحد 5 لكل قسم، للمدير وحده، قراءة فقط. المدخل القصير لنص الاسم
 * (أقل من 3 أحرف) يُرفض بصدق فيعمل عليه نص الواجهة «اكتب 3 أحرف على
 * الأقل.». */
export async function adminSearch(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const raw = (ctx.url.searchParams.get("q") ?? "").trim();
  if (raw.length < 2) throw new HttpError(400, "bad_request", { field: "q" });
  const parsed = parseAdminSearchQuery(raw);
  if (parsed === null) throw new HttpError(400, "bad_request", { field: "q" });
  if (parsed.kind === "name" && parsed.value.length < 3) {
    throw new HttpError(400, "bad_request", { field: "q", reason: "query_too_short" });
  }
  const people = await searchPeople(db(ctx), parsed);
  const bookings = await searchBookings(db(ctx), parsed);
  const listings = await searchListings(db(ctx), parsed);
  return jsonResponse({
    query: raw,
    parsed: { kind: parsed.kind },
    people,
    bookings,
    listings,
    computedAt: nowMs(),
  });
}

/** GET /api/admin/people/:id — نقطة الشخص (أ.6/أ.12 البند 6): البيانات
 * (الاسم وإيميل Google والهاتف وتاريخ التسجيل وحالة الحساب)، والصفات
 * وروابطها (المشاريع والسائق والمورد وإعلاناته)، بلا أي بيانات مانج.
 * حساب الإدارة: الاسم و«مدير» فقط (أ.6 الحالات). */
export async function adminPerson(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const identityId = ctx.params.id!;
  const database = db(ctx);
  const identity = await database
    .prepare(
      "SELECT i.id, i.display_name, i.email, i.created_at, " +
        "(SELECT COUNT(*) FROM network_membership m WHERE m.identity_id = i.id AND m.role = 'admin' AND m.status = 'active') AS is_admin, " +
        "(SELECT s.suspended_at FROM identity_suspension s WHERE s.identity_id = i.id AND s.lifted_at IS NULL LIMIT 1) AS suspended_at " +
        "FROM network_identity i WHERE i.id = ?",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  if (identity === null) throw new HttpError(404, "not_found");
  if (Number(identity.is_admin) > 0) {
    return jsonResponse({ isAdmin: true, displayName: String(identity.display_name) });
  }
  const driver = await database
    .prepare(
      "SELECT id, driver_no, status, v2_last_submitted_json FROM driver_profile WHERE identity_id = ? " +
        "ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  /* الموجة 8 الخطوة 2: الملف من mk_vendor بالحالة
   * المشتقة من إعلاناته (مفرداته في
   * الجلسة واللوحة). */
  const supplier = await database
    .prepare(
      "SELECT v.id, CASE WHEN EXISTS(SELECT 1 FROM mk_listing l WHERE l.vendor_id = v.id AND l.status != 'draft') " +
        "THEN 'active' ELSE 'draft' END AS status " +
        "FROM mk_vendor v WHERE v.identity_id = ? LIMIT 1",
    )
    .bind(identityId)
    .first<Record<string, unknown>>();
  /* مشاريعه: مشروعات التوصيل الموحدة (network_project) — صاحبها فقط له
   * رابط A-15؛ حالة حجز التوصيل معروضة كما هي. */
  const projects = await database
    .prepare(
      "SELECT id, name, delivery_suspended_at FROM network_project WHERE owner_identity_id = ? " +
        "AND deleted_at IS NULL ORDER BY ordinal ASC",
    )
    .bind(identityId)
    .all<Record<string, unknown>>();
  const listings =
    supplier === null
      ? []
      : (
          await database
            .prepare(
              "SELECT id, title, status FROM mk_listing WHERE vendor_id = ? " +
                "ORDER BY created_at DESC, id DESC LIMIT 50",
            )
            .bind(String(supplier.id))
            .all<Record<string, unknown>>()
        ).results;
  /* الهاتف: من نسخة عمل السائق ثم المورد — المكانان الوحيدان اللذان
   * يسكنهما (لا نسخ عامة ولا كشف علني). */
  let phone: string | null = null;
  if (driver !== null) {
    try {
      const snapshot = JSON.parse(String(driver.v2_last_submitted_json)) as {
        s1?: { phone?: string } | null;
      };
      phone = snapshot?.s1?.phone ?? null;
    } catch {
      phone = null;
    }
  }
  if (phone === null && supplier !== null) {
    /* الموجة 8 الخطوة 2: هاتف المورد من
     * أرقامه المسجلة (mk_vendor_phone
     * — أحدثها)، وإلا فرقم
     * اتصال أحدث
     * إعلاناته —
     * مكانا هاتف
     * المورد في
     * العالم
     * الجديد. */
    const vendorPhone = await database
      .prepare(
        "SELECT vp.phone FROM mk_vendor_phone vp WHERE vp.vendor_id = ? " +
          "ORDER BY vp.created_at DESC LIMIT 1",
      )
      .bind(String(supplier.id))
      .first<Record<string, unknown>>();
    if (vendorPhone !== null) {
      phone = String(vendorPhone.phone);
    } else {
      const listingPhone = await database
        .prepare(
          "SELECT contact_phone FROM mk_listing WHERE vendor_id = ? AND contact_phone IS NOT NULL " +
            "ORDER BY created_at DESC, id DESC LIMIT 1",
        )
        .bind(String(supplier.id))
        .first<Record<string, unknown>>();
      phone = listingPhone === null ? null : String(listingPhone.contact_phone);
    }
  }
  return jsonResponse({
    identity: {
      identityId: String(identity.id),
      displayName: String(identity.display_name),
      email: String(identity.email),
      phone,
      createdAt: Number(identity.created_at),
      suspended: identity.suspended_at !== null && identity.suspended_at !== undefined,
      suspendedAt:
        identity.suspended_at === null || identity.suspended_at === undefined
          ? null
          : Number(identity.suspended_at),
    },
    driver:
      driver === null
        ? null
        : {
            profileId: String(driver.id),
            driverNo:
              driver.driver_no === null || driver.driver_no === undefined ? null : Number(driver.driver_no),
            status: String(driver.status),
          },
    supplier: supplier === null ? null : { profileId: String(supplier.id), status: String(supplier.status) },
    projects: projects.results.map(project => ({
      id: String(project.id),
      name: String(project.name),
      deliverySuspended:
        project.delivery_suspended_at !== null && project.delivery_suspended_at !== undefined,
    })),
    listings: listings.map(listing => ({
      id: String(listing.id),
      title: String(listing.title),
      status: String(listing.status),
    })),
    computedAt: nowMs(),
  });
}

/** GET /api/admin/booking-view/:ref — عرض الحجز للقراءة (أ.6/أ.11 البند 5):
 * شاشة الحجز الإدارية نفسها بلا شريط قرار للحجز الذي ليس لدى الإدارة.
 * ref = رقم الحجز (20931) أو معرّفه (bkg_…) — يحمل الحمل الموحد نفسه الذي
 * تقرأ منه شاشة A-09 (loadExecutionBooking) وحقول الطرفين نفسها، مع
 * الحالة الإدارية المفتوحة إن وُجدت (فتح A-09 عند وجودها قرار الواجهة). */
/** مجال عمود booking_no (INTEGER NOT NULL في ترحيل 0021): 0..2147483647 —
 * أمر ما قبل التجربة ح1: ما ليس أرقاماً صافية أو خرج عن المجال يُردّ 404
 * not_found قبل الاستعلام، فلا يصل NaN ولا كسر ولا فيض إلى القاعدة. */
const BOOKING_NO_MAX = 2_147_483_647;

export async function adminBookingView(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const database = db(ctx);
  const ref = ctx.params.ref!;
  const bookingId = /^bkg_/.test(ref)
    ? ref
    : /^\d+$/.test(ref) && Number(ref) <= BOOKING_NO_MAX
      ? (
          await database
            .prepare("SELECT id FROM delivery_booking WHERE booking_no = ?")
            .bind(Number(ref))
            .first<Record<string, unknown>>()
        )?.id
      : undefined;
  if (bookingId === null || bookingId === undefined) throw new HttpError(404, "not_found");
  const booking = await loadExecutionBooking(database, String(bookingId));
  /* الطرفان وnetMinor والمسار والغرض: الحقول نفسها التي تجمعها شاشة A-09
   * (getAdminCase) — شاشة القراءة نفسها بلا شريط قرار (أ.11 البند 5). */
  const driverRow = await database
    .prepare("SELECT driver_no, v2_last_submitted_json FROM driver_profile WHERE id = ?")
    .bind(booking.driverProfileId)
    .first<Record<string, unknown>>();
  let driverPhone: string | null = null;
  let driverName: string | null = booking.driverName;
  let driverNo: number | null =
    driverRow?.driver_no === null || driverRow?.driver_no === undefined ? null : Number(driverRow.driver_no);
  try {
    const snapshot = JSON.parse(String(driverRow?.v2_last_submitted_json ?? "null")) as {
      s1?: { displayName?: string; phone?: string } | null;
    } | null;
    driverName = snapshot?.s1?.displayName ?? driverName;
    driverPhone = snapshot?.s1?.phone ?? null;
  } catch {
    driverPhone = null;
  }
  const ownerProfile = await database
    .prepare("SELECT owner_display_name, owner_phone FROM delivery_project_profile WHERE project_id = ?")
    .bind(booking.projectId)
    .first<Record<string, unknown>>();
  const payloadRow = await database
    .prepare("SELECT payload_json, admin_note FROM delivery_booking WHERE id = ?")
    .bind(booking.id)
    .first<Record<string, unknown>>();
  const netMinor =
    booking.codReceivedMinor !== null && booking.agreedFareMinor !== null && booking.codFareMode !== null
      ? codNetMinor(booking.codReceivedMinor, booking.codFareMode, booking.agreedFareMinor)
      : null;
  const openCase = await database
    .prepare(
      "SELECT id, kind FROM delivery_admin_case WHERE booking_id = ? AND resolved_at IS NULL " +
        "ORDER BY opened_at DESC, id DESC LIMIT 1",
    )
    .bind(booking.id)
    .first<Record<string, unknown>>();
  /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ4): سجل أحداث الحجز يظهر للمدير
   * في عرض الحجز — قراءة بسيطة (الحدث ومن ومتى وتفاصيله) الأقدم أولاً. */
  const eventRows = await database
    .prepare(
      "SELECT id, actor_kind, event_type, detail_json, created_at FROM delivery_booking_event " +
        "WHERE booking_id = ? ORDER BY created_at ASC, id ASC",
    )
    .bind(booking.id)
    .all<Record<string, unknown>>();
  /* أمر ما قبل الإطلاق 3.5 (SYS-70/D-012): القراءة الإدارية لبيانات
   * المستلم تُسجَّل قبل الرد — الفاعل والوقت ومعرف الحجز والسطح حصرًا،
   * لا محتوى أبدًا (لا حمولة ولا أسماء ولا هواتف). */
  await audit(
    database,
    {
      actorIdentityId: auth.identityId,
      action: DELIVERY_ADMIN_RECIPIENT_READ_ACTION,
      objectType: "delivery_booking",
      objectId: booking.id,
      result: "success",
      meta: { surface: "admin_booking_view" },
    },
    nowMs(),
  );
  return jsonResponse({
    booking: {
      bookingId: booking.id,
      bookingNo: booking.bookingNo,
      status: booking.status,
      needType: booking.needType,
      fullDay: booking.fullDay,
      projectName: booking.projectName,
      agreedFareMinor: booking.agreedFareMinor,
      offeredFareMinor: booking.offeredFareMinor,
      codAmountMinor: booking.codAmountMinor,
      codReceivedMinor: booking.codReceivedMinor,
      /* أمر تصحيحات الإدارة 31/12/2026 (إ1): من يدفع الأجرة — حقل قراءة من
       * الصف نفسه ليقرأه المدير بجانب المبالغ (بلا معادلة). */
      codFareMode: booking.codFareMode,
      codHandedAt: booking.codHandedAt,
      codConfirmedAt: booking.codConfirmedAt,
      netMinor,
      notCompletedReason: booking.notCompletedReason,
      readyFrom: booking.readyFrom,
      arrivalStart: booking.arrivalStart,
      arrivalEnd: booking.arrivalEnd,
      pickupAt: booking.pickupAt,
      payloadJson: payloadRow === null ? null : String(payloadRow.payload_json),
      adminNote:
        payloadRow === null || payloadRow.admin_note === null || payloadRow.admin_note === undefined
          ? null
          : String(payloadRow.admin_note),
    },
    owner: {
      identityId: booking.requesterIdentityId,
      name: ownerRowName(ownerProfile),
      phone: ownerRowPhone(ownerProfile),
    },
    driver: {
      identityId: booking.driverIdentityId,
      profileId: booking.driverProfileId,
      driverNo,
      name: driverName,
      phone: driverPhone,
    },
    openCase: openCase === null ? null : { caseId: String(openCase.id), kind: String(openCase.kind) },
    events: eventRows.results.map(row => ({
      id: Number(row.id),
      actorKind: String(row.actor_kind),
      eventType: String(row.event_type),
      detailJson: row.detail_json === null || row.detail_json === undefined ? null : String(row.detail_json),
      createdAt: Number(row.created_at),
    })),
    computedAt: nowMs(),
  });
}

function ownerRowName(ownerProfile: Record<string, unknown> | null): string | null {
  if (ownerProfile === null || ownerProfile.owner_display_name === null) return null;
  return String(ownerProfile.owner_display_name);
}

function ownerRowPhone(ownerProfile: Record<string, unknown> | null): string | null {
  if (ownerProfile === null || ownerProfile.owner_phone === null || ownerProfile.owner_phone === undefined) {
    return null;
  }
  return String(ownerProfile.owner_phone);
}

/** GET /api/admin/listing-view/:id — عرض الإعلان من مراجعة السوق للقراءة
 * (أ.6): محتواه كما يقرأه المراجع وحالته وإجراء «أوقف الإعلان» أو «أعد
 * الإعلان» (القرار نفسه عبر نقطة مراجعة السوق القائمة، لا نقطة جديدة
 * للكتابة هنا — هذه قراءة وحدها). */
export async function adminListingView(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const database = db(ctx);
  /* الموجة 8 الخطوة 2: القراءة من mk_listing/mk_vendor — نسخة العمل
   * القديمة ماتت مع النموذج القديم (محتوى الإعلان في أعمدته مباشرة)
   * فيُعاد null مكانها، والمسار بلا مستهلك قديم (حُذف من الخطوة 1). */
  const listing = await database
    .prepare(
      "SELECT l.id, l.title, l.status, l.revision_status, l.published_at, " +
        "l.vendor_id AS supplier_profile_id, v.verified_status AS supplier_status " +
        "FROM mk_listing l LEFT JOIN mk_vendor v ON v.id = l.vendor_id WHERE l.id = ?",
    )
    .bind(ctx.params.id!)
    .first<Record<string, unknown>>();
  if (listing === null) throw new HttpError(404, "not_found");
  return jsonResponse({
    listing: {
      id: String(listing.id),
      title: String(listing.title),
      status: String(listing.status),
      revisionStatus: String(listing.revision_status),
      publishedAt:
        listing.published_at === null || listing.published_at === undefined
          ? null
          : Number(listing.published_at),
      workCopyJson: null,
      supplierProfileId: String(listing.supplier_profile_id),
      supplierStatus:
        listing.supplier_status === null || listing.supplier_status === undefined
          ? null
          : String(listing.supplier_status),
    },
    computedAt: nowMs(),
  });
}
