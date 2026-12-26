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
import { MARKET_TERMS_VERSION } from "./marketTerms.ts";
import { HttpError } from "../http.ts";
import {
  assertNotAdminSuspended,
  FULL_COLUMNS,
  FullListingRow,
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
import { applyContent, applyContentStatements, readEffectiveChildren } from "./marketEditorApply.ts";
import { effectiveGalleryIds } from "./marketEditorMedia.ts";
import { listingPhones, registerVendorPhones, unverifiedPhonesOf } from "./marketVendorPhone.ts";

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
  /* سوق-24 (أمر market-part1): إصدار شروط جديد بعد آخر موافقة — إرسال
   * إعلان لم يُنشر قط يطلب الموافقة أولاً (S-03)؛ تعديل المنشور (مراجعة
   * نسخته) أو إيقافه لا يمنعان — الإنشاء يُفحص في api/ عند POST. */
  if (row.published_at === null && vendor.termsVersion !== MARKET_TERMS_VERSION) {
    throw new HttpError(409, "terms_outdated", { reason: "terms_outdated" });
  }
  const galleryRows = await db
    .prepare("SELECT media_id, sort FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string; sort: number }>();
  const isPublicStatus = (PUBLIC_LISTING_STATUSES as readonly string[]).includes(row.status);
  const revisionRaw = parseJsonbValue(row.revision_copy);
  /* سوق-7 (أمر المرحلة 1-ب): الصور الفعّالة للنسخة المرسَلة من الدالة
   * المشتركة نفسها التي يراها المحرر ويطبّقها القبول — المعلّقة تدخل
   * والمحذوفة تسقط بترتيب السحب (كان الإرسال يبنيها يدوياً بلا
   * removed_media_ids فتفقد حذوفات المورد عند النشر). */
  const effectiveMediaIds = effectiveGalleryIds(
    galleryRows.results.map(media => media.media_id),
    revisionRaw,
  );

  const content = mergedContent(row as unknown as ListingContentRow);
  /* أبناء النسخة إن عُدّلوا أثناء الإيقاف/المنشور — يُتحقق منها كما ستُطبّق
   * (لا كما في الجداول الحيّة) وإلا مرّ تعديل باطل بالتحقق وطبّقته النسخة.
   * سوق-4 (المرحلة 1-ب): الحساب في readEffectiveChildren المشتركة — نفس
   * المصدر للإرسال والقبول والقراءة (سوق-6). */
  const revisionChildren = await readEffectiveChildren(db, listingId, revisionRaw);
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
  /* سوق-14 (أمر market-part1): النشر الفوري للموثوق «ورقم متحقق منه» حصراً
   * (المواصفة 3.3) — أي رقم للإعلان غير محقق يمر بمسار المراجعة كما
   * لغير الموثوق. نمط unsuspend نفسه: سجّل الأرقام (idempotent) ثم افحص
   * التحقيق — الرقم غير المسجل أصلاً (مسودة جديدة لم يسجلها الحفظ) يُعامل
   * غير محقق لا العكس، فلا ينشر رقم جديد قط بلا تحقق. */
  const listingPhoneList = listingPhonesOfContent(content);
  await registerVendorPhones(db, vendor.id, listingPhoneList, now);
  const trusted =
    vendor.trustLevel === "trusted" &&
    (await unverifiedPhonesOf(db, vendor.id, listingPhoneList)).length === 0;
  const limit = isActive ? null : await readActiveListingsLimit(db);
  const limitClause =
    limit === null
      ? ""
      : " AND (SELECT COUNT(*) FROM mk_listing WHERE vendor_id = ? AND status IN ('published', 'pending', 'needs_confirm') AND id <> ?) < ?";
  const limitParams = limit === null ? [] : [vendor.id, listingId, limit];

  if (trusted) {
    /* سوق-21 (أمر market-part1 — ملاحظة مراجعة 1-ب): الصف والنسخة والمعرض
     * تُقرأ بعد القفل وداخل المعاملة نفسها — صورة رُفعت في اللحظة نفسها
     * لا تضيع (كانت القراءة قبل المعاملة ثم تُمسح revision_copy داخلها).
     * التحويل مقيد بالحالة المقروءة قبل القفل (سباق الحالة 1.4) وبالحد
     * (1.5) — صفر تغييرات = 409 سباق أو حد. */
    let transitionChanges = 0;
    await db.begin(async tx => {
      await tx.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(vendor.id).run();
      const lockedRow = await tx
        .prepare(`SELECT ${FULL_COLUMNS} FROM mk_listing WHERE id = ? FOR UPDATE`)
        .bind(listingId)
        .first<FullListingRow>();
      if (lockedRow === null) {
        transitionChanges = 0;
        return;
      }
      const lockedRevision = parseJsonbValue(lockedRow.revision_copy);
      const lockedMediaIds = effectiveGalleryIds(
        (
          await tx
            .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
            .bind(listingId)
            .all<{ media_id: string }>()
        ).results.map(media => media.media_id),
        lockedRevision,
      );
      /* داخل المعاملة تُنفَّذ الجمل تتابعياً (batch يفتح begin داخل begin). */
      for (const statement of applyContentStatements(
        tx,
        listingId,
        mergedContent(lockedRow as unknown as ListingContentRow),
        await readEffectiveChildren(tx, listingId, lockedRevision),
        lockedMediaIds,
        now,
        newChildId,
        [lockedRow.status],
      )) {
        await statement.run();
      }
      const updated = await tx
        .prepare(
          "UPDATE mk_listing SET status = 'published', published_at = COALESCE(published_at, ?), " +
            "last_confirmed_at = ?, revision_status = 'none', revision_copy = NULL, rejection_reason = NULL, " +
            `updated_at = ? WHERE id = ? AND status = ?${limitClause}`,
        )
        .bind(now, now, now, listingId, row.status, ...limitParams)
        .run();
      transitionChanges = Number(updated.meta?.changes ?? 0);
    });
    if (transitionChanges !== 1) {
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
    /* سوق-21: النسخة والمعرض تُقرآن بعد القفل وداخل المعاملة — لا يُطبَّق
     * محتوى قديم (صورة لحظية لا تضيع). التحويل مقيد بالحالة والحد. */
    let transitionChanges = 0;
    await db.begin(async tx => {
      await tx.prepare("SELECT id FROM mk_vendor WHERE id = ? FOR UPDATE").bind(vendor.id).run();
      const lockedRow = await tx
        .prepare(`SELECT ${FULL_COLUMNS} FROM mk_listing WHERE id = ? FOR UPDATE`)
        .bind(listingId)
        .first<FullListingRow>();
      if (lockedRow === null) {
        transitionChanges = 0;
        return;
      }
      const lockedRevision = parseJsonbValue(lockedRow.revision_copy);
      if (lockedRevision !== null && Object.keys(lockedRevision).length > 0) {
        const lockedMediaIds = effectiveGalleryIds(
          (
            await tx
              .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
              .bind(listingId)
              .all<{ media_id: string }>()
          ).results.map(media => media.media_id),
          lockedRevision,
        );
        for (const statement of applyContentStatements(
          tx,
          listingId,
          mergedContent(lockedRow as unknown as ListingContentRow),
          await readEffectiveChildren(tx, listingId, lockedRevision),
          lockedMediaIds,
          now,
          newChildId,
          [lockedRow.status],
        )) {
          await statement.run();
        }
      }
      const updated = await tx
        .prepare(
          "UPDATE mk_listing SET status = 'pending', revision_status = 'none', revision_copy = NULL, " +
            `rejection_reason = NULL, updated_at = ? WHERE id = ? AND status = ?${limitClause}`,
        )
        .bind(now, listingId, row.status, ...limitParams)
        .run();
      transitionChanges = Number(updated.meta?.changes ?? 0);
    });
    if (transitionChanges !== 1) {
      if (limit !== null) return { ok: false, reason: "limit" };
      return { ok: false, reason: "invalid_state" };
    }
  }
  /* الموجة 7 (أمر wave-7.md الخطوة 0): تسجيل أرقام الإعلان في mk_vendor_phone
   * عند الإرسال إن لم تكن مسجلة — سطر واحد بلا تغيير سلوك (idempotent).
   * سوق-14: صار قبل التحويل وفحص الثقة أعلاه — التسجيل المتأخر نفسه كان
   * يبقى بعد القرار فلا يراه الفحص (المسودة الجديدة لا تسجل عند الحفظ). */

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
