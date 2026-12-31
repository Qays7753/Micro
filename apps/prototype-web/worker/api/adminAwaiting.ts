/**
 * لوحة الإدارة — الخطوة 4 (أ.4): نقطة «بانتظارك» الواحدة.
 *
 * قائمة واحدة تجمع الطوابير الموجودة اليوم من السوق والتوصيل — بلا جدول
 * عناصر عمل جديد وبلا استلام وبلا تأجيل: تقرأ الطوابير القائمة نفسها
 * (خدمات القوائم الحالية كما هي: listAdminCases وlistApplications و
 * listRepeatFlags وlistDriverDocuments وlistRouteRequests، وثلاث قراءات
 * سوق على الجداول نفسها التي تقرأ منها نقطة مراجعة السوق) وتعيد صفوفاً
 * موحدة: النوع، والقسم، والفئة، والموضوع ورقمه، والسطر، وتاريخ الإنشاء،
 * والرابط الذي يفتحه داخل الإطار.
 *
 * قواعد أ.4 الملزمة هنا:
 *  - «عنصر واحد لكل سبب»: بلاغات الإعلان نفسه صف واحد بعددها (GROUP BY
 *    object_id)، وصور الإعلان قيد المراجعة داخل صفه (لا صف صور منفصل
 *    له — دمج أ.5).
 *  - «لا يُعدّ العنصر مرتين إن ظهر في طابورين» (أ.11 البند 3): القراءة
 *    من الشاشات المرجع وحدها (A-08/A-02/A-11/A-12/A-13 ومراجعة السوق)
 *    لا من طوابير لوحة /admin القديمة — فلا ازدواج أصلاً.
 *  - «الترتيب: الفئة أولاً ثم الأقدم»: الفئات الأربع بأرقامها، وضمن
 *    الفئة الأقدم أولاً (الوثائق استثناء موثق: ترتيبها بأقرب انتهاء لأنها
 *    بلا قرار — طابعها موعد لا عمر).
 *  - «فشل مصدر واحد لا يُسقط القائمة»: كل مصدر في حوضه الخاص؛ الفاشل
 *    يُعلن برمزه في failed والباقي يعود.
 *  - المدير وحده (نقطة فحص المدير الواحدة من الخطوة 2 — requireAdmin).
 *
 * مصادر أ.4 بعد حذف المركبات بقرار D-009 (أ.14): حجز لدى الإدارة، وبلاغ
 * حجز، وبلاغ إعلان فيه احتيال، واعتراض، وتقديم سائق، وتعديل ملف سائق،
 * وإعلان قيد المراجعة (بصوره داخله — أ.5)، وبلاغ إعلان غير الاحتيال،
 * وإشارة متكررة، ووثيقة تنتهي، وطلب سائق لطريق. وأمر «تصحيحات لوحة
 * الإدارة» 31/12/2026: مصدر «صور جديدة لإعلان منشور» زال (إ6)، ومصدر
 * «توثيق مورد» عاد (إ7).
 */
import { nowMs } from "../clock.ts";
import type { Db } from "../db/db.ts";
import { jsonResponse } from "../http.ts";
import type { RouteContext } from "../router.ts";
import type { AuthenticatedContext } from "../auth/session.ts";
import { requireAdmin } from "../auth/admin.ts";
import { listAdminCases } from "../application/delivery/adminCases.ts";
import { listApplications } from "../application/delivery/driverAdminReview.ts";
import {
  listDriverDocuments,
  listRepeatFlags,
  listRouteRequests,
} from "../application/delivery/adminLists.ts";

/** أقسام لوحة الإدارة كما تُعرض في الفلتر (أ.4). */
export type AdminAwaitingSection = "market" | "delivery";

/** صف موحد واحد من صفوف «بانتظارك» (أ.4). */
export interface AdminAwaitingRow {
  /** مفتاح الصف الثابت: `${type}:${targetId}`. */
  id: string;
  /** رمز النوع الثابت (مرجعه الجزء 6 من المواصفة). */
  type: string;
  /** اسم النوع كما يظهر للمدير: «حجز لدى الإدارة». */
  typeName: string;
  section: AdminAwaitingSection;
  /** 1 أغراض ومبالغ وسلامة، 2 ينتظرون قراراً، 3 محتوى وجودة، 4 متابعة. */
  category: 1 | 2 | 3 | 4;
  /** وقت دخول العنصر الطابور (مللي) — أو null حين لا وقت له (الوثائق). */
  createdAt: number | null;
  /** موعد الانتهاء للوثائق (مللي) — مفتاح ترتيبها وعرضها، وإلا null. */
  deadlineAt: number | null;
  /** الموضوع ورقمه: «الحجز 20931 · نقل أثاث». */
  subject: string;
  /** سطر القائمة: «مورد جديد · 6 صور» — أو null حين لا معلومة إضافية. */
  line: string | null;
  /** عدد المجمّع حين يُجمع السبب (بلاغات الإعلان، صور الإعلان) — وإلا null. */
  count: number | null;
  /** الرابط الذي يفتحه الصف داخل الإطار. */
  href: string;
  /** معرّف ما يفتحه الصف (شاشة القرار) — لوضع التضمين في الواجهة. */
  targetId: string;
}

/** رموز المصادر التسعة كما تُعلن في failed عند فشل مصدر واحد (أ.4) —
 * أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ6): مصدر «صور جديدة لإعلان
 * منشور» (market_media) زال: كان يعيد كل إعلان منشور فيه صور فلا يخرج من
 * القائمة أبداً، والصور الجديدة تُراجع مع الإعلان أصلاً. */
export type AdminAwaitingSourceCode =
  | "cases"
  | "driver_applications"
  | "driver_changes"
  | "market_listings"
  | "market_verification"
  | "market_reports"
  | "flags"
  | "documents"
  | "route_requests";

/** أسباب البلاغ التي تجعل بلاغ الإعلان «فيه احتيال» (فئة 1 — أ.4).
 *
 * مجموعة أسباب البلاغ المغلقة اليوم (reportListing): misleading و
 * out_of_scope وspam وcontact_issue وother — لا مفتاح احتيال فيها بعد،
 * فلا تُولَّد فئة 1 لبلاغات الإعلان ببيانات اليوم؛ الحارس هنا جاهز
 * للقيمة التي يقررها المالك حين تُضاف، بلا تحويل انتقائي لمفتاح قائم
 * (لا يُعدّ «مضلل» احتيالاً). */
const FRAUD_REPORT_REASONS: readonly string[] = ["fraud"];

const CASE_KIND_LABELS: Record<string, string> = {
  problem: "توجد مشكلة",
  not_arrived: "الغرض لم يصل",
  stuck: "متوقفة منذ مدة",
  no_show_objection: "اعتراض لم يحضر",
  rating_objection: "اعتراض تقييم",
  report: "بلاغ",
};

/** حد القراءة لكل مصدر — كنقطة الطوابير القائمة نفسها (اللوحة القديمة). */
const SOURCE_LIMIT = 100;

/** إسناد صف التاريخ إلى نص كنوني بأرقام غربية: 2027-01-05. */
function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

async function readDeliveryCases(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-08 المرجع نفسه — كل الحالات المفتوحة (listAdminCases "all"). */
  const cases = await listAdminCases(db, "all");
  for (const item of cases.slice(0, SOURCE_LIMIT)) {
    const kindLabel = CASE_KIND_LABELS[item.kind] ?? item.kind;
    const subject = `الحجز ${item.bookingNo}` + (item.projectName ? ` · ${item.projectName}` : "");
    const isDispute = item.kind === "no_show_objection" || item.kind === "rating_objection";
    const isReport = item.kind === "report";
    rows.push({
      id: `${isDispute ? "delivery.dispute" : isReport ? "delivery.booking_report" : "delivery.case"}:${item.caseId}`,
      type: isDispute ? "delivery.dispute" : isReport ? "delivery.booking_report" : "delivery.case",
      typeName: isDispute ? "اعتراض" : isReport ? "بلاغ حجز" : "حجز لدى الإدارة",
      section: "delivery",
      /* الفئة: الحجز والبلاغ أغراض ومبالغ وسلامة (1)، والاعتراض شخص ينتظر قراراً (2). */
      category: isDispute ? 2 : 1,
      createdAt: item.openedAt,
      deadlineAt: null,
      subject,
      line: kindLabel,
      count: null,
      href: `/admin/delivery/cases/${item.caseId}`,
      targetId: item.caseId,
    });
  }
}

async function readDriverApplications(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-02 المرجع — الجديد والمُعاد تقديمه معاً (كل تقديم بانتظار قرار). */
  const [fresh, resubmitted] = await Promise.all([
    listApplications(db, "new"),
    listApplications(db, "resubmitted"),
  ]);
  const applications = [...fresh.applications, ...resubmitted.applications];
  for (const item of applications.slice(0, SOURCE_LIMIT)) {
    const subject = `السائق ${item.driverNo ?? "—"}${item.displayName ? ` · ${item.displayName}` : ""}`;
    rows.push({
      id: `delivery.driver.application:${item.driverProfileId}`,
      type: "delivery.driver.application",
      typeName: "تقديم سائق",
      section: "delivery",
      category: 2,
      createdAt: item.submittedAt,
      deadlineAt: null,
      subject,
      line: item.homeGovernorate ?? null,
      count: null,
      href: `/admin/delivery/requests/${item.driverProfileId}`,
      targetId: item.driverProfileId,
    });
  }
}

async function readDriverChanges(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-02 المرجع — تعديلات الملف المعلقة. */
  const { edits } = await listApplications(db, "edits");
  for (const item of edits.slice(0, SOURCE_LIMIT)) {
    const subject = `السائق ${item.driverNo ?? "—"}${item.displayName ? ` · ${item.displayName}` : ""}`;
    rows.push({
      id: `delivery.driver.change:${item.changeId}`,
      type: "delivery.driver.change",
      typeName: "تعديل ملف سائق",
      section: "delivery",
      category: 2,
      createdAt: item.createdAt,
      deadlineAt: null,
      subject,
      line: null,
      count: null,
      href: `/admin/delivery/changes/${item.changeId}`,
      targetId: item.changeId,
    });
  }
}

interface ListingQueueRow {
  id: string;
  title: string;
  status: string;
  revision_status: string;
  submitted_at: number | null;
  pending_photos: number;
  has_published: number;
}

async function readMarketListings(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* السوق الجديد (سوق Micro — الموجة 8 الخطوة 2): طابور المراجعة من
   * mk_listing (ما تقرأه شاشة الإدارة الجديدة نفسها: pending و
   * revision_status='pending' بأمر wave-8.md) مع عدد صوره الملحقة
   * داخل الصف (أ.5 — الصور ترتدي مع مراجعة الإعلان في العالم الجديد،
   * وحالة media_object المعلقة القديمة ماتت مع تدفق موافقة الصور
   * القديم) وعَلَم أول إعلان للمورد من إعلاناته المنشورة. العمر:
   * updated_at (تتحرك بالإرسال — نفس عمر طابور الشاشة الجديدة). */
  const listings = await db
    .prepare(
      "SELECT l.id, l.title, l.status, l.revision_status, l.updated_at AS submitted_at, " +
        "(SELECT COUNT(*) FROM mk_listing_media lm WHERE lm.listing_id = l.id) AS pending_photos, " +
        "(SELECT COUNT(*) FROM mk_listing o WHERE o.vendor_id = l.vendor_id " +
        "AND o.id != l.id AND o.status = 'published' AND o.published_at IS NOT NULL) AS has_published " +
        "FROM mk_listing l WHERE l.status = 'pending' OR l.revision_status = 'pending' " +
        "ORDER BY l.updated_at LIMIT " +
        SOURCE_LIMIT,
    )
    .all<ListingQueueRow>();
  for (const listing of listings.results.slice(0, SOURCE_LIMIT)) {
    /* سطر القائمة (6.1 أ): «مورد جديد» أو «تعديل لإعلان منشور»، وعدد
     * الصور؛ والإعلان الجديد من مورد منشور له من قبل سطره الصادق. */
    const isRevision = listing.revision_status === "pending";
    const lineKind = isRevision
      ? "تعديل لإعلان منشور"
      : Number(listing.has_published) > 0
        ? "إعلان جديد"
        : "مورد جديد";
    const photos = Number(listing.pending_photos);
    rows.push({
      id: `market.listing.review:${listing.id}`,
      type: "market.listing.review",
      typeName: "إعلان قيد المراجعة",
      section: "market",
      category: 2,
      createdAt: listing.submitted_at === null ? null : Number(listing.submitted_at),
      deadlineAt: null,
      subject: `الإعلان · ${listing.title}`,
      line: photos > 0 ? `${lineKind} · ${photos} صور` : lineKind,
      count: photos > 0 ? photos : null,
      href: "/admin/market?tab=listings",
      targetId: listing.id,
    });
  }
}

/** أسماء أنواع وثيقة التوثيق بالعربي كما تعرضها شاشة التوثيق
 * (mk.vf.doc_commercial وmk.vf.doc_license في كتالوج السوق). */
const VERIFICATION_DOC_LABELS: Readonly<Record<string, string>> = {
  commercial_registry: "السجل التجاري",
  trade_license: "رخصة المهن",
};

interface VerificationQueueRow {
  id: string;
  display_name: string;
  verified_doc_type: string | null;
  updated_at: number;
}

async function readMarketVerifications(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* أمر «تصحيحات لوحة الإدارة» 31/12/2026 (إ7): طلبات التوثيق تعاد إلى
   * «بانتظارك» كمصدر مستقل من mk_vendor حيث verified_status = 'pending' —
   * استعلام مستقل بترتيبه (الأقدم أولاً) وحدّه، لا قص لقائمة
   * adminVerificationList المختلطة (التي ترتب بالحالة ثم بالأحدث وتقص
   * إلى 100، فتحجب مئات الموارد الموثّقة حديثاً طلباً معلّقاً قديماً).
   * القرار نفسه في تبويب التوثيق من شاشة السوق. فشل المصدر في حوضه. */
  const vendors = await db
    .prepare(
      "SELECT id, display_name, verified_doc_type, updated_at FROM mk_vendor " +
        "WHERE verified_status = 'pending' ORDER BY updated_at ASC LIMIT " +
        SOURCE_LIMIT,
    )
    .all<VerificationQueueRow>();
  for (const vendor of vendors.results) {
    const docType = vendor.verified_doc_type;
    rows.push({
      id: `market.vendor.verification:${vendor.id}`,
      type: "market.vendor.verification",
      typeName: "توثيق مورد",
      section: "market",
      category: 2,
      createdAt: Number(vendor.updated_at),
      deadlineAt: null,
      subject: vendor.display_name,
      line: docType === null ? null : (VERIFICATION_DOC_LABELS[docType] ?? docType),
      count: null,
      href: "/admin/market?tab=verification",
      targetId: vendor.id,
    });
  }
}

interface ReportQueueRow {
  object_id: string;
  title: string | null;
  n: number;
  first_at: number;
  has_fraud: number;
}

async function readMarketReports(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* السوق الجديد (الموجة 8 الخطوة 2): البلاغات المفتوحة من mk_report
   * بالتجميع بالإعلان نفسه (عنصر واحد لكل إعلان بعدد بلاغاته — فهرس
   * uq_mk_report_reporter_listing يجعل بلاغاً واحداً لكل حساب لإعلان)
   * وفئته 1 إن كان أحد بلاغاته «احتيالاً» وإلا 3 (6.1 د وأ.4). */
  const reports = await db
    .prepare(
      "SELECT r.listing_id AS object_id, l.title, COUNT(*) AS n, MIN(r.created_at) AS first_at, " +
        `MAX(CASE WHEN r.reason IN (${FRAUD_REPORT_REASONS.map(() => "?").join(",")}) THEN 1 ELSE 0 END) AS has_fraud ` +
        "FROM mk_report r LEFT JOIN mk_listing l ON l.id = r.listing_id " +
        "WHERE r.status = 'open' GROUP BY r.listing_id, l.title ORDER BY first_at LIMIT " +
        SOURCE_LIMIT,
    )
    .bind(...FRAUD_REPORT_REASONS)
    .all<ReportQueueRow>();
  for (const report of reports.results.slice(0, SOURCE_LIMIT)) {
    const count = Number(report.n);
    const hasFraud = Number(report.has_fraud) > 0;
    rows.push({
      id: `market.listing.report:${report.object_id}`,
      type: "market.listing.report",
      typeName: "بلاغ عن إعلان",
      section: "market",
      category: hasFraud ? 1 : 3,
      createdAt: Number(report.first_at),
      deadlineAt: null,
      subject: `الإعلان · ${report.title ?? report.object_id}`,
      line: `${count} بلاغات` + (hasFraud ? " · فيه احتيال" : ""),
      count,
      href: "/admin/market?tab=reports",
      targetId: report.object_id,
    });
  }
}

async function readFlags(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-11 المرجع — الإشارات المتكررة (سائقون ومشاريع). */
  const flags = await listRepeatFlags(db);
  for (const item of flags.slice(0, SOURCE_LIMIT)) {
    const subject =
      item.side === "driver"
        ? `السائق ${item.driverNo ?? "—"}${item.name && item.name !== "—" ? ` · ${item.name}` : ""}`
        : `المشروع · ${item.name}`;
    rows.push({
      id: `delivery.flag:${item.side}:${item.driverProfileId ?? item.projectId ?? ""}`,
      type: "delivery.flag",
      typeName: "إشارة متكررة",
      section: "delivery",
      category: 3,
      createdAt: item.lastAt,
      deadlineAt: null,
      subject,
      line: `${item.flags} إشارات · ${item.bookings} حجوزات`,
      count: item.flags,
      href: "/admin/delivery/flags",
      targetId: item.driverProfileId ?? item.projectId ?? "",
    });
  }
}

async function readDocuments(db: Db, now: number, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-12 المرجع — المنتهية وتنتهي خلال 30 يوماً (لا قرار — متابعة). */
  const documents = await listDriverDocuments(db, now);
  for (const item of documents.slice(0, SOURCE_LIMIT)) {
    const subject = `السائق ${item.driverNo ?? "—"}${item.driverName && item.driverName !== "—" ? ` · ${item.driverName}` : ""}`;
    rows.push({
      id: `delivery.document:${item.evidenceId}`,
      type: "delivery.document",
      typeName: "وثيقة تنتهي",
      section: "delivery",
      category: 4,
      /* الوثيقة بلا «عمر طابور» — موعدها انتهاؤها: الترتيب والسطر بها. */
      createdAt: null,
      deadlineAt: item.expiresAt,
      subject,
      line: item.expired
        ? `${item.category} · منتهية`
        : `${item.category} · تنتهي ${isoDate(item.expiresAt)}`,
      count: null,
      href: "/admin/delivery/documents",
      targetId: item.evidenceId,
    });
  }
}

async function readRouteRequests(db: Db, rows: AdminAwaitingRow[]): Promise<void> {
  /* A-13 المرجع — طلبات سائق لطريق مجمّعة بالطريق. */
  const routes = await listRouteRequests(db);
  for (const item of routes.slice(0, SOURCE_LIMIT)) {
    rows.push({
      id: `delivery.route_request:${item.fromGovernorate}|${item.toGovernorate}`,
      type: "delivery.route_request",
      typeName: "طلب سائق لطريق",
      section: "delivery",
      category: 4,
      createdAt: item.lastRequestAt,
      deadlineAt: null,
      subject: `${item.fromGovernorate} ← ${item.toGovernorate}`,
      line: `${item.requests} طلبات من ${item.projects} مشاريع`,
      count: item.requests,
      href: "/admin/delivery/route-requests",
      targetId: `${item.fromGovernorate}|${item.toGovernorate}`,
    });
  }
}

/**
 * GET /api/admin/awaiting — «بانتظارك» (أ.4): الصفوف الموحدة من كل الطوابير
 * القائمة، بلا جدول جديد. فشل مصدر واحد لا يُسقط القائمة: الباقي يعود
 * مع رمز المصدر الفاشل في failed.
 */
export async function adminAwaitingQueue(ctx: RouteContext, auth: AuthenticatedContext): Promise<Response> {
  requireAdmin(auth);
  const db = ctx.env.DB;
  const now = nowMs();
  const rows: AdminAwaitingRow[] = [];
  const failed: AdminAwaitingSourceCode[] = [];

  const sources: { code: AdminAwaitingSourceCode; run: () => Promise<void> }[] = [
    { code: "cases", run: () => readDeliveryCases(db, rows) },
    { code: "driver_applications", run: () => readDriverApplications(db, rows) },
    { code: "driver_changes", run: () => readDriverChanges(db, rows) },
    { code: "market_listings", run: () => readMarketListings(db, rows) },
    { code: "market_verification", run: () => readMarketVerifications(db, rows) },
    { code: "market_reports", run: () => readMarketReports(db, rows) },
    { code: "flags", run: () => readFlags(db, rows) },
    { code: "documents", run: () => readDocuments(db, now, rows) },
    { code: "route_requests", run: () => readRouteRequests(db, rows) },
  ];
  for (const source of sources) {
    try {
      await source.run();
    } catch {
      failed.push(source.code);
    }
  }

  /* الترتيب: الفئة أولاً، ثم الأقدم أولاً داخل الفئة (أ.4) — والوثائق
   * (الفئة 4) بمعرّفها الموعد: أقرب انتهاء أولاً. */
  const sortKey = (row: AdminAwaitingRow): number =>
    row.deadlineAt ?? row.createdAt ?? Number.MAX_SAFE_INTEGER;
  rows.sort((a, b) => (a.category !== b.category ? a.category - b.category : sortKey(a) - sortKey(b)));

  return jsonResponse({ rows, failed, computedAt: now });
}
