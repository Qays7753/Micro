/**
 * تحويلات إعلاناتي (سوق Micro — الموجة 5، أمر docs/market/orders/wave-5.md
 * الخطوة 1؛ مواصفة الشاشات 3.1 والكونسبت §17.1–§17.2): «أكّد التوفر»،
 * و«أعد النشر»، و«أعد الإظهار»، و«أوقف»، و«احذف» — كلها مالك حصراً
 * (403 لغيره و404 للمجهول عبر requireOwnListing في api/) وتحترم قاعدة
 * §17.2 الصريحة: التأكيد يعيد عدّاد الأيام إلى الصفر ولا يغيّر published_at
 * ولا الترتيب (ح15: «فوراً: ✓ في الزر» — لا إعادة ترتيب).
 *
 * حد الإعلانات الفعالة (§8.7): «أعد النشر» من hidden و«أعد الإظهار» من
 * paused يعيدان إعلاناً غير فعّال إلى الفعّال، فيفحصان الحد كما يفحصه
 * الإرسال (409 عند بلوغه) — إعادة النشر من needs_confirm تبقى فعّالة
 * فلا فحص. «احذف» نهائي بلا تراجع (S-09) ويُمنع على الموقوف إدارياً
 * (لا أزرار له في 3.1 — السبب ظاهر في الصف وحده).
 *
 * أمر ما قبل الإطلاق (1.1/1.4/1.5 — SYS-60 وسباقا الاستئناف والحد،
 * 22/12/2026):
 * - كل UPDATE حالة صار بشرط الحالة المقروءة (AND status = …) داخل معاملة
 *   واحدة مع قفل صفّي الإعلان والمورد (SELECT … FOR UPDATE) وفحص
 *   meta.changes؛ صفر تغييرات = 409 سباق، لا نشر فوق حالة تبدّلت تحت الطلب.
 * - «أعد الإظهار» من paused لا ينشر نسخة خاصّة متغيّرة: إن حُفظ تعديل أثناء
 *   الإيقاف (اللقطة — SYS-60) حُوِّل الإعلان إلى مسار المراجعة العادي
 *   (submitListingEditor: الموثوق ينشر فوراً §17.3 وغيره يُراجَع)، ولا
 *   يُنشر المتطابق مع لقطة الاعتماد إلا كما كان.
 * - الموقوف إداريًا مرفوض في كل تحويل برسالة listing_admin_suspended
 *   (أمر 1.2 — الحماية خادمية).
 *
 * مدخل نقي بلا HTTP — الاستدعاء والملكية في api/.
 */

import type { Db } from "../db/db.ts";
import {
  countActiveListings,
  readActiveListingsLimit,
  type VendorProfileRow,
} from "./marketVendorProfile.ts";
import {
  assertNotAdminSuspended,
  parseJsonbValue,
  type ChildId,
  type FullListingRow,
} from "./marketEditorDraft.ts";
import { effectiveGalleryIds } from "./marketEditorMedia.ts";
import { listingPhones, registerVendorPhones, unverifiedPhonesOf } from "./marketVendorPhone.ts";
import {
  submitListingEditor,
  type SubmitOutcomeBlocked,
  type SubmitOutcomeOk,
} from "./marketEditorSubmit.ts";
import type { FieldError } from "./marketEditorRules.ts";

/** نتائج الفحص المقدمة — 409 الحد في api/. */
export type LifecycleOutcome =
  | { ok: true; status: string; revisionStatus: "none" | "pending"; publishedAt: number | null }
  | { ok: false; reason: "limit" | "invalid_state" | "conflict" | "admin_suspended" };

/** نتيجة «أعد الإظهار» — إما عودة كما كانت (بلا تغيير محتوى) وإما تمرير
 * نسخة الاستئناف بمسار المراجعة العادي (نتيجة submitListingEditor). */
export type RestoreOutcome =
  | {
      ok: true;
      kind: "restored";
      status: string;
      revisionStatus: "none" | "pending";
      publishedAt: number | null;
    }
  | { ok: true; kind: "submitted"; listing: SubmitOutcomeOk["listing"] }
  | ({ ok: false } & (
      | { reason: "limit" | "invalid_state" | "conflict" | "admin_suspended" }
      | { reason: "validation"; errors?: FieldError[] }
      | { reason: "duplicate"; duplicateOf?: SubmitOutcomeBlocked["duplicateOf"] }
    ));

const ACTIVE_STATUSES = ["published", "pending", "needs_confirm"] as const;

/** يصنّف فشل الجملة المقيّدة بعد إعادة قراءة الحالة — سباق أم حالة أصلًا. */
async function classifyGuardFailure(
  db: Db,
  listingId: string,
): Promise<{ ok: false; reason: "invalid_state" | "admin_suspended" }> {
  const current = await db
    .prepare("SELECT status FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ status: string }>();
  if (current?.status === "admin_suspended") return { ok: false, reason: "admin_suspended" };
  return { ok: false, reason: "invalid_state" };
}

/** «أكّد التوفر» — published/needs_confirm → published وعدّاد أيام جديد.
 * §3.5: تأكيد التوفر لا يغيّر الترتيب — فلا يمس updated_at ولا published_at.
 * سباق (1.4): الجملة بشرط الحالة داخل معاملة مع قفل الصف. */
export async function confirmAvailability(
  db: Db,
  row: FullListingRow,
  now: number,
): Promise<LifecycleOutcome> {
  if (row.status !== "published" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        "UPDATE mk_listing SET status = 'published', last_confirmed_at = ? " +
          "WHERE id = ? AND status IN ('published', 'needs_confirm')",
      )
      .bind(now, row.id),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    return classifyGuardFailure(db, row.id);
  }
  return {
    ok: true,
    status: "published",
    revisionStatus: row.revision_status,
    publishedAt: row.published_at,
  };
}

/** «أعد النشر» — hidden/needs_confirm: الموثوق ينشر فوراً بتاريخ جديد (§17.2).
 * سوق-14 (أمر market-part1): الفوري للموثوق «ورقم متحقق منه» حصراً
 * (المواصفة 3.3) — رقم غير محقق في الأعمدة يمر بالمراجعة كما للغير الموثوق.
 * سباق الحد (1.5): العدّ والفحص والتحديث في معاملة واحدة مع قفل صف المورد. */
export async function republishListing(
  db: Db,
  row: FullListingRow,
  trusted: boolean,
  now: number,
): Promise<LifecycleOutcome> {
  /* سوق-69: «أعد النشر» للـhidden وحده — «يحتاج تأكيد التوفر» ظاهر وإعادة
   * نشره تسحبه من السوق إلى المراجعة؛ فعله الصحيح «أكّد التوفر». */
  if (row.status !== "hidden") {
    return { ok: false, reason: "invalid_state" };
  }
  /* سوق-69: hidden وحده — كان needs_confirm نشطاً فلا يُعد إعادة تنشيط. */
  const wasActive = false;
  const limit = await readActiveListingsLimit(db);
  /* الشرط نفسه كإرسال المحرر (سوق-14): موثوق + أرقام الإعلان كلها محققة —
   * بنمط unsuspend: سجّل أرقام الأعمدة (idempotent) ثم افحص، فالرقم غير
   * المسجل أصلاً يُعامل غير محقق لا العكس. */
  const republishPhones = listingPhones(row.contact_phone, row.whatsapp_mode, row.whatsapp_phone);
  if (republishPhones.length > 0) {
    await registerVendorPhones(db, row.vendor_id, republishPhones, now);
  }
  const canPublishNow =
    trusted && (await unverifiedPhonesOf(db, row.vendor_id, republishPhones)).length === 0;
  if (canPublishNow) {
    const results = await db.batch([
      db.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(row.vendor_id),
      db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
      db
        .prepare(
          "UPDATE mk_listing SET status = 'published', published_at = ?, last_confirmed_at = ?, updated_at = ? " +
            "WHERE id = ? AND status = ?" +
            (wasActive
              ? ""
              : " AND (SELECT COUNT(*) FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?) < ?"),
        )
        .bind(now, now, now, row.id, row.status, ...(wasActive ? [] : [row.vendor_id, row.id, limit])),
    ]);
    if (Number(results[2]?.meta?.changes ?? 0) !== 1) {
      const classified = await classifyGuardFailure(db, row.id);
      if (classified.reason === "invalid_state" && !wasActive) return { ok: false, reason: "limit" };
      return classified;
    }
    return { ok: true, status: "published", revisionStatus: row.revision_status, publishedAt: now };
  }
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(row.vendor_id),
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        "UPDATE mk_listing SET status = 'pending', published_at = NULL, updated_at = ? WHERE id = ? AND status = ?" +
          (wasActive
            ? ""
            : " AND (SELECT COUNT(*) FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?) < ?"),
      )
      .bind(now, row.id, row.status, ...(wasActive ? [] : [row.vendor_id, row.id, limit])),
  ]);
  if (Number(results[2]?.meta?.changes ?? 0) !== 1) {
    const classified = await classifyGuardFailure(db, row.id);
    if (classified.reason === "invalid_state" && !wasActive) return { ok: false, reason: "limit" };
    return classified;
  }
  return { ok: true, status: "pending", revisionStatus: row.revision_status, publishedAt: null };
}

/** هل تغيّرت النسخة الخاصة عن الأعمدة الحيّة؟ (أمر 1.1 —SYS-60) يقارن كل مفتاح
 * محتوى في اللقطة بقيمته الحيّة (بما فيها الأبناء)، والوسائط بالمعرض
 * الفعّال (سوق-7: المعلّقة والمحذوفة وترتيب السحب معاً) — أي فرق فعلي
 * يعني أن «لقطة الاعتماد» لم تعد هي ما سيظهر. */
export function revisionDiffersFromLive(
  row: FullListingRow,
  revision: Record<string, unknown>,
  galleryOrder: string[],
): boolean {
  const live: Record<string, unknown> = {
    title: row.title,
    description: row.description,
    category_id: row.category_id,
    subcategory_id: row.subcategory_id,
    kind: row.kind,
    condition: row.condition,
    made_in_jordan: row.made_in_jordan,
    price_mode: row.price_mode,
    price: row.price,
    price_note: row.price_note,
    unit: row.unit,
    unit_other: row.unit_other,
    min_qty: row.min_qty,
    multiplier: row.multiplier,
    availability: row.availability,
    city_id: row.city_id,
    area_id: row.area_id,
    delivery_mode: row.delivery_mode,
    deliver_city_ids: row.deliver_city_ids,
    serves_city_ids: row.serves_city_ids,
    payment_methods: row.payment_methods,
    contact_phone: row.contact_phone,
    whatsapp_mode: row.whatsapp_mode,
    whatsapp_phone: row.whatsapp_phone,
    preferred_channel: row.preferred_channel,
    contact_hours: row.contact_hours,
  };
  const canon = (value: unknown): string => {
    if (value === null || value === undefined) return "null";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  };
  for (const key of Object.keys(revision)) {
    if (key === "pending_media_ids" || key === "removed_media_ids" || key === "media_order") continue;
    if (key === "contact_hours") {
      if (canon(parseJsonbValue(revision[key])) !== canon(parseJsonbValue(live[key]))) return true;
      continue;
    }
    if (canon(revision[key]) !== canon(live[key])) return true;
  }
  /* سوق-7 (أمر المرحلة 1-ب): الوسائط من الدالة المشتركة effectiveGalleryIds
   * — أي فرق فعلي بين المعرض الفعّال والحي (إضافة معلّقة أو حذف محذوف أو
   * ترتيب سحب) يعني أن «لقطة الاعتماد» لم تعد هي ما سيظهر؛ والتطابق يعني
   * ألا مراجعة (كانت المعلّقة وحدها تُفحص بلا removed_media_ids). */
  const effective = effectiveGalleryIds(galleryOrder, revision);
  if (effective.length !== galleryOrder.length || effective.some((id, index) => id !== galleryOrder[index])) {
    return true;
  }
  return false;
}

/** «أعد الإظهار» — موقوف المورد يعود منشوراً (لا يُعد تأكيداً — §17.2)؛
 * ومع تعديل محفوظ أثناء الإيقاف (اللقطة) تُرسَل النسخة إلى مسار المراجعة
 * العادي (submitListingEditor — أمر 1.1/SYS-60): لا يظهر محتوى معدّل بلا
 * مراجعة، والرقم الجديد غير المتحقق يُسجَّل ولا يظهر قبل تحققه (§14.3). */
export async function restoreListing(
  db: Db,
  row: FullListingRow,
  vendor: VendorProfileRow & { id: string },
  now: number,
  newChildId: ChildId,
): Promise<RestoreOutcome> {
  assertNotAdminSuspended(row);
  if (row.status !== "paused") {
    return { ok: false, reason: "invalid_state" };
  }
  const revision = parseJsonbValue(row.revision_copy);
  const galleryRows = await db
    .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(row.id)
    .all<{ media_id: string }>();
  const galleryOrder = galleryRows.results.map(media => media.media_id);
  if (revision !== null && revisionDiffersFromLive(row, revision, galleryOrder)) {
    /* النسخة متغيّرة عن لقطة الاعتماد — مسار المراجعة العادي حصراً. */
    const outcome = await submitListingEditor(db, vendor, row.id, now, newChildId);
    if (outcome.ok) return { ok: true, kind: "submitted", listing: outcome.listing };
    return {
      ok: false,
      reason: outcome.reason,
      ...(outcome.reason === "validation" ? { errors: outcome.errors } : {}),
      ...(outcome.reason === "duplicate" ? { duplicateOf: outcome.duplicateOf } : {}),
    };
  }
  const [limit, active] = await Promise.all([
    readActiveListingsLimit(db),
    countActiveListings(db, row.vendor_id, row.id),
  ]);
  if (active >= limit) return { ok: false, reason: "limit" };
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(row.vendor_id),
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        "UPDATE mk_listing SET status = 'published', published_at = COALESCE(published_at, ?), " +
          /* سوق-69 (أمر باقي السوق — القرار 8): «أعد الإظهار» يُعد تأكيد توفر */
          "last_confirmed_at = ?, " +
          "updated_at = ? WHERE id = ? AND status = 'paused' AND " +
          "(SELECT COUNT(*) FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?) < ?",
      )
      .bind(now, now, now, row.id, row.vendor_id, row.id, limit),
  ]);
  if (Number(results[2]?.meta?.changes ?? 0) !== 1) {
    const classified = await classifyGuardFailure(db, row.id);
    if (classified.reason === "invalid_state") return { ok: false, reason: "limit" };
    return classified;
  }
  return {
    ok: true,
    kind: "restored",
    status: "published",
    revisionStatus: row.revision_status,
    publishedAt: row.published_at,
  };
}

/** «أوقف» — منشور/يحتاج تأكيداً → موقوف المورد (S-09 يسبقه في الواجهة).
 * الحفظ أثناء الإيقاف نسخة خاصة فقط (marketEditorDraft — SYS-60). */
export async function pauseListing(db: Db, row: FullListingRow, now: number): Promise<LifecycleOutcome> {
  if (row.status !== "published" && row.status !== "needs_confirm") {
    return { ok: false, reason: "invalid_state" };
  }
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        "UPDATE mk_listing SET status = 'paused', updated_at = ? WHERE id = ? AND status IN ('published', 'needs_confirm')",
      )
      .bind(now, row.id),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    return classifyGuardFailure(db, row.id);
  }
  return { ok: true, status: "paused", revisionStatus: row.revision_status, publishedAt: row.published_at };
}

/** «احذف» — نهائي بلا تراجع (S-09)؛ الموقوف إداريًا يُرفض برسالة خاصة
 * (أمر 1.2)، وبقية التحويل بشرط الحالة (1.4). */
export async function deleteListing(db: Db, row: FullListingRow, now: number): Promise<LifecycleOutcome> {
  if (row.status === "admin_suspended") {
    return { ok: false, reason: "admin_suspended" };
  }
  if (row.status === "deleted") {
    return { ok: false, reason: "invalid_state" };
  }
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(row.id),
    db
      .prepare(
        "UPDATE mk_listing SET status = 'deleted', deleted_at = ?, updated_at = ? " +
          "WHERE id = ? AND status NOT IN ('admin_suspended', 'deleted')",
      )
      .bind(now, now, row.id),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    return classifyGuardFailure(db, row.id);
  }
  return { ok: true, status: "deleted", revisionStatus: row.revision_status, publishedAt: row.published_at };
}

/** الحالات الفعّالة (§8.7) — للحد في الإرسال والتحويلات. */
export const LISTING_ACTIVE_STATUSES: readonly string[] = ACTIVE_STATUSES;
