/**
 * إرسال الإعلان (سوق Micro — الموجة 4، أمر docs/market/orders/wave-4.md
 * الخطوة 1؛ مواصفة S-06 والكونسبت §8.7 و§16 و§17): التحقق الكامل من
 * الخطوات الثلاث على الخادم بالقواعد نفسها (marketEditorRules)، ثم
 * منع التكرار (عنوان منقّح + بصمة الغلاف مقابل إعلانات المورّد الفعّالة
 * الأخرى → 409 duplicate بمعرّفه)، ثم حد الإعلانات الفعالة (→ 409 limit)،
 * ثم الحالة بحسب الثقة: مورد trusted ← published مع published_at، وإلا
 * pending. إعلان منشور يُعدَّل ← revision_status=pending ويبقى المنشور
 * ظاهراً كما هو (§17.4 — اللقطة تُطبَّق عند القبول/الموجة 7؛ والموثوق
 * يُطبَّق فوراً §17.3).
 *
 * rejection_reason يُعاد للعميل في قراءة المسودة لعرض «طلبت الإدارة
 * تعديلاً»، ويُمسح عند إرسال جديد (عولج سببه). مدخل نقي بلا HTTP —
 * الاستدعاء والملكية في api/.
 */

import type { Db } from "../db/db.ts";
import { normalizeArabicText } from "./marketText.ts";
import { validateListingForSubmit, type FieldError } from "./marketEditorRules.ts";
import { readActiveListingsLimit, type VendorProfileRow } from "./marketVendorProfile.ts";
import {
  assertNotAdminSuspended,
  PUBLIC_LISTING_STATUSES,
  parseJsonbValue,
  requireOwnListing,
  type ChildId,
} from "./marketEditorDraft.ts";
import {
  contentInputOf,
  mergedContent,
  readEditorCategoryRefs,
  type ListingContentRow,
} from "./marketEditorContent.ts";
import { applyContentStatements } from "./marketEditorApply.ts";
import { listingPhones, registerVendorPhones } from "./marketVendorPhone.ts";

export interface SubmitOutcomeOk {
  ok: true;
  listing: {
    id: string;
    listingNo: number;
    status: string;
    revisionStatus: "none" | "pending";
    publishedAt: number | null;
  };
}

export interface SubmitOutcomeBlocked {
  ok: false;
  /* invalid_state (أمر ما قبل الإطلاق 1.4): سباق حالة أثناء الإرسال —
   * تغيّرت حالة الإعلان تحت الطلب بعد قراءتها فلم ينفّذ التحويل. */
  reason: "validation" | "duplicate" | "limit" | "invalid_state";
  errors?: FieldError[];
  duplicateOf?: { id: string; listingNo: number; title: string };
}

export type SubmitOutcome = SubmitOutcomeOk | SubmitOutcomeBlocked;

/** أرقام الإعلان المرسَلة بعد التطبيع — لسجل أرقام المورد (الموجة 7). */
function listingPhonesOfContent(content: Record<string, unknown>): string[] {
  const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
  return listingPhones(
    text(content.contact_phone),
    text(content.whatsapp_mode),
    text(content.whatsapp_phone),
  );
}

/** إرسال الإعلان — التحقق الكامل ثم التكرار ثم الحد ثم الحالة.
 * أمر ما قبل الإطلاق (1.1/1.4/1.5 — SYS-60 وسباقا الحالة والحد):
 * - الموقوف إداريًا مرفوض خادميًا (1.2).
 * - إعلان موقوف المورد (paused) فيه لقطة تعديل (SYS-60): تُطبّق النسخة على
 *   الأعمدة داخل معاملة واحدة مقيدة بالحالة، ثم يجري التحويل (الموثوق
 *   ينشر فوراً §17.3 وغيره يُراجَع) — لا يظهر محتوى معدّل بلا مراجعة.
 * - أبناء النسخة (الشرائح/الخيارات/قيم الخصائص) تدخل التحقق كما ستُطبّق
 *   لا كما هي في الجداول الحيّة.
 * - الحد للغير فعّالة والتحويل كله في معاملة واحدة مع قفل صف المورد
 *   (SELECT … FOR UPDATE) وشرط الحالة المقروءة وفحص changes. */
export async function submitListingEditor(
  db: Db,
  vendor: VendorProfileRow & { id: string },
  listingId: string,
  now: number,
  newChildId: ChildId,
): Promise<SubmitOutcome> {
  const row = await requireOwnListing(db, vendor.id, listingId);
  assertNotAdminSuspended(row);
  const galleryRows = await db
    .prepare("SELECT media_id, sort FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string; sort: number }>();
  const isPublicStatus = (PUBLIC_LISTING_STATUSES as readonly string[]).includes(row.status);
  const revisionRaw = parseJsonbValue(row.revision_copy);
  const pendingMediaIds = Array.isArray(revisionRaw?.pending_media_ids)
    ? (revisionRaw.pending_media_ids as string[])
    : [];
  const baseMediaIds = galleryRows.results.map(media => media.media_id);
  /* الصور الفعّالة للنسخة المرسَلة: الأصل مع المعلّقة بترتيب السحب إن سُجل. */
  let effectiveMediaIds = [...baseMediaIds];
  for (const mediaId of pendingMediaIds) {
    if (!effectiveMediaIds.includes(mediaId)) effectiveMediaIds.push(mediaId);
  }
  if (Array.isArray(revisionRaw?.media_order)) {
    const order = (revisionRaw.media_order as string[]).filter(id => effectiveMediaIds.includes(id));
    for (const mediaId of effectiveMediaIds) {
      if (!order.includes(mediaId)) order.push(mediaId);
    }
    effectiveMediaIds = order;
  }

  const [tiers, options, propertyValueIds] = await Promise.all([
    db
      .prepare("SELECT from_qty, unit_price FROM mk_listing_tier WHERE listing_id = ? ORDER BY sort ASC")
      .bind(listingId)
      .all<{ from_qty: string; unit_price: string }>(),
    db
      .prepare(
        "SELECT name, price, min_qty, availability FROM mk_listing_option WHERE listing_id = ? ORDER BY sort ASC",
      )
      .bind(listingId)
      .all<{ name: string; price: string | null; min_qty: string | null; availability: string | null }>(),
    db
      .prepare("SELECT property_value_id FROM mk_listing_property_value WHERE listing_id = ?")
      .bind(listingId)
      .all<{ property_value_id: number }>(),
  ]);

  const content = mergedContent(row as unknown as ListingContentRow);
  /* أبناء النسخة إن عُدّلوا أثناء الإيقاف/المنشور — يُتحقق منها كما ستُطبّق
   * (لا كما في الجداول الحيّة) وإلا مرّ تعديل باطل بالتحقق وطبّقته النسخة. */
  const revisionChildren = {
    tiers: Array.isArray(revisionRaw?.tiers)
      ? (revisionRaw.tiers as { fromQty: string; unitPrice: string }[])
      : tiers.results.map(tier => ({ fromQty: tier.from_qty, unitPrice: tier.unit_price })),
    options: Array.isArray(revisionRaw?.options)
      ? (revisionRaw.options as {
          name: string;
          price: string | null;
          minQty: string | null;
          availability: string | null;
        }[])
      : options.results.map(option => ({
          name: option.name,
          price: option.price,
          minQty: option.min_qty,
          availability: option.availability,
        })),
    propertyValueIds: Array.isArray(revisionRaw?.property_value_ids)
      ? (revisionRaw.property_value_ids as number[]).map(Number)
      : propertyValueIds.results.map(item => Number(item.property_value_id)),
  };
  const input = contentInputOf(content, revisionChildren);

  /* 1. التحقق الكامل — كل الخطوات على الخادم بقواعد S-05 نفسها. */
  const refs = await readEditorCategoryRefs(db);
  const errors = validateListingForSubmit(input, { categories: refs }, effectiveMediaIds.length);
  if (errors.length > 0) {
    return { ok: false, reason: "validation", errors };
  }

  const titleNorm = normalizeArabicText(input.title ?? "");

  /* 2. منع التكرار — عنوان منقّح وبصمة غلاف ضد إعلانات المورّد الفعّالة الأخرى. */
  const coverMediaId = effectiveMediaIds[0] ?? null;
  if (coverMediaId !== null) {
    const coverRow = await db
      .prepare("SELECT content_hash FROM media_object WHERE id = ?")
      .bind(coverMediaId)
      .first<{ content_hash: string | null }>();
    if (coverRow !== null && coverRow.content_hash !== null) {
      const duplicate = await db
        .prepare(
          "SELECT l.id, l.listing_no, l.title FROM mk_listing l " +
            "JOIN mk_listing_media m ON m.listing_id = l.id AND m.kind = 'cover' " +
            "JOIN media_object o ON o.id = m.media_id AND o.content_hash = ? " +
            "WHERE l.vendor_id = ? AND l.title_norm = ? AND l.status IN ('published', 'pending', 'needs_confirm') " +
            "AND l.id <> ? LIMIT 1",
        )
        .bind(coverRow.content_hash, vendor.id, titleNorm, listingId)
        .first<{ id: string; listing_no: number; title: string }>();
      if (duplicate !== null) {
        return {
          ok: false,
          reason: "duplicate",
          duplicateOf: {
            id: duplicate.id,
            listingNo: Number(duplicate.listing_no),
            title: duplicate.title ?? "",
          },
        };
      }
    }
  }

  /* 3+4. الحد للغير فعّالة والتحويل بحسب الثقة — في معاملة واحدة مع قفل صف
   * المورد وشرط الحالة المقروءة (أمر 1.4/1.5): صفر تغييرات = سباق (409 عبر
   * invalid_state في api/) أو حد. النسخة الخاصّة (paused المعدَّل — SYS-60)
   * تُطبّق على الأعمدة في المعاملة نفسها قبل التحويل. */
  const isActive = ["published", "pending", "needs_confirm"].includes(row.status);
  const hasRevisionCopy = revisionRaw !== null && Object.keys(revisionRaw).length > 0;
  const trusted = vendor.trustLevel === "trusted";
  const limit = isActive ? null : await readActiveListingsLimit(db);
  const limitClause =
    limit === null
      ? ""
      : " AND (SELECT COUNT(*) FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?) < ?";
  const limitParams = limit === null ? [] : [vendor.id, listingId, limit];

  if (trusted) {
    const statements = [
      /* قفل المورد أولاً ثم الإعلان (ترتيب ثابت في كل مسارات الحد — 1.5). */
      db.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(vendor.id),
      db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId),
      ...applyContentStatements(db, listingId, content, effectiveMediaIds, now, newChildId, [row.status]),
      db
        .prepare(
          "UPDATE mk_listing SET status = 'published', published_at = COALESCE(published_at, ?), " +
            "last_confirmed_at = ?, revision_status = 'none', revision_copy = NULL, rejection_reason = NULL, " +
            `updated_at = ? WHERE id = ? AND status = ?${limitClause}`,
        )
        .bind(now, now, now, listingId, row.status, ...limitParams),
    ];
    const results = await db.batch(statements);
    const transition = results[results.length - 1];
    if (Number(transition?.meta?.changes ?? 0) !== 1) {
      if (limit !== null) return { ok: false, reason: "limit" };
      return { ok: false, reason: "invalid_state" };
    }
  } else if (isPublicStatus) {
    /* المنشور يبقى ظاهراً كما هو — نسخة معدلة قيد المراجعة (§17.4). */
    const updated = await db
      .prepare(
        "UPDATE mk_listing SET revision_status = 'pending', rejection_reason = NULL, updated_at = ? " +
          "WHERE id = ? AND status IN ('published', 'needs_confirm')",
      )
      .bind(now, listingId)
      .run();
    if (Number(updated.meta?.changes ?? 0) !== 1) {
      return { ok: false, reason: "invalid_state" };
    }
  } else {
    /* مسودة/مرفوض/يحتاج تعديلاً/موقوف المورد المعدَّل: تطبيق النسخة إن كانت
     * ثم الإرسال للمراجعة — معاملة واحدة مقيدة بالحالة (SYS-60/1.1). */
    const statements = [
      db.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(vendor.id),
      db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId),
      ...(hasRevisionCopy
        ? applyContentStatements(db, listingId, content, effectiveMediaIds, now, newChildId, [row.status])
        : []),
      db
        .prepare(
          "UPDATE mk_listing SET status = 'pending', revision_status = 'none', revision_copy = NULL, " +
            `rejection_reason = NULL, updated_at = ? WHERE id = ? AND status = ?${limitClause}`,
        )
        .bind(now, listingId, row.status, ...limitParams),
    ];
    const results = await db.batch(statements);
    const transition = results[results.length - 1];
    if (Number(transition?.meta?.changes ?? 0) !== 1) {
      if (limit !== null) return { ok: false, reason: "limit" };
      return { ok: false, reason: "invalid_state" };
    }
  }

  /* الموجة 7 (أمر wave-7.md الخطوة 0): تسجيل أرقام الإعلان في mk_vendor_phone
   * عند الإرسال إن لم تكن مسجلة — سطر واحد بلا تغيير سلوك (idempotent). */
  await registerVendorPhones(db, vendor.id, listingPhonesOfContent(content), now);

  const finalRow = await db
    .prepare("SELECT status, revision_status, published_at FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ status: string; revision_status: "none" | "pending"; published_at: number | null }>();
  return {
    ok: true,
    listing: {
      id: listingId,
      listingNo: Number(row.listing_no),
      status: String(finalRow?.status ?? "pending"),
      revisionStatus: finalRow?.revision_status ?? "none",
      publishedAt:
        finalRow?.published_at === null || finalRow?.published_at === undefined
          ? null
          : Number(finalRow.published_at),
    },
  };
}
