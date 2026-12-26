/**
 * قرارات مراجعة السوق (سوق Micro — الموجة 7، أمر docs/market/orders/wave-7.md
 * الخطوة 1؛ الكونسبت §17.1–§17.4 و§14.3 والتصميم MK-28): قرار الإعلان
 * (accept من pending ومن نسخة معدلة، وneeds_edit/reject بسبب إلزامي)،
 * والإيقاف الإداري وفكّه — كلها idempotent على الحالة المتوقعة (409 بلا
 * تغيير عند الحالة الأخرى)، مع تنبيه المورد الحرفي (9.1) وإعادة حساب
 * الثقة بعد القبول والإيقاف (§17.3 — الإيقاف قرار إداري يخفض إلى «جديد»).
 *
 * - القبول يرفض (409 phone_unverified) ما دام في الإعلان رقم جديد لم
 *   يُتحقق (§14.3) — أو يحققه المدير مع القرار (phoneVerified: تم التحقق
 *   بالاتصال ← verified_at/verified_by للرقمين من mk_vendor_phone).
 * - تطبيق النسخة المعدلة عند القبول: المحتوى المدمج (mergedContent من
 *   الموجة 4 — «اللقطة تُطبَّق عند القبول/الموجة 7» هناك) عبر applyContent
 *   نفسه، ثم مسح اللقطة — المنشور كان ظاهراً فيبقى وتم القبول تأكيداً
 *   للتوفر (§17.2).
 *
 * مدخل نقي بلا HTTP — الاستدعاء من api/marketAdminV2.ts (المدير وحده،
 * الكتابة command في طبقة API) والاختبارات.
 */

import type { Db } from "../db/db.ts";
import { HttpError } from "../http.ts";
import { ADMIN_REASON_MIN } from "../auth/admin.ts";
import { applyContentStatements, readEffectiveChildren } from "./marketEditorApply.ts";
import { effectiveGalleryIds } from "./marketEditorMedia.ts";
import { CONTENT_COLUMNS, mergedContent, type ListingContentRow } from "./marketEditorContent.ts";
import { insertMarketNotification } from "./marketNotification.ts";
import { recomputeTrust, trustPrecomputeOf, trustStatementsOf } from "./trustRules.ts";
import type { MarketPushNotice } from "../application/market/noticePush.ts";
import {
  listingPhones,
  registerVendorPhones,
  unverifiedPhonesOf,
} from "./marketVendorPhone.ts";
import { parseJsonbValue, type ChildId } from "./marketEditorDraft.ts";

/** قرار الإعلان الثلاثة (أمر الخطوة 1). */
export type AdminListingDecision = "accept" | "needs_edit" | "reject";

/** نتيجة القرار — الحالة النهائية وهل أُرسل التنبيه. */
export interface AdminDecisionResult {
  status: string;
  revisionStatus: "none" | "pending";
  /** التنبيه كُتب الآن (true) أم كان مكتوباً — idempotency العرض. */
  notified: boolean;
  trust: "new" | "trusted";
  /** عدد الأرقام التي حققها هذا القرار (phoneVerified). */
  phonesVerified: number;
}

/** جسم POST /listings/:id/decision كما تفكّه طبقة API.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند كل إدراج فعلي —
 * تنبيه القرار، وترقية الثقة بعد القبول إن وقعت (عبر recomputeTrust). */
export interface AdminDecisionInput {
  decision: AdminListingDecision;
  reason: string | null;
  phoneVerified: boolean;
  /** سوق-21 (أمر market-part1 — ملاحظة M-46): نضارة القرار — updated_at
   * كما أعادته تفاصيل المراجعة؛ يدخل في شرط كل UPDATE للقرار (null: نداء
   * بلا نضارة — شرط الحالة وحده). */
  updatedAt: number | null;
}

/** قراءة صف الإعلان للقرار — أعمدة المحتوى والحالة معاً. */
async function loadDecisionRow(db: Db, listingId: string): Promise<ListingContentRow> {
  const row = await db
    .prepare(`SELECT ${CONTENT_COLUMNS} FROM mk_listing WHERE id = ?`)
    .bind(listingId)
    .first<ListingContentRow>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  return row;
}

/** التنبيه الحرفي 9.1 — moderation_decision بمتغيرات العرض القانونية.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند الإدراج الفعلي فقط. */
async function notifyModerationDecision(
  db: Db,
  vendorIdentityId: string,
  decision: "published" | "needs_edit" | "rejected" | "suspended",
  title: string,
  listingId: string,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
  /* سوق-16 (أمر market-part1): قرار على نسخة فوق منشور — التنبيه يفتح
   * «منشورة» عند الإعلان لا تبويب «تحتاج إجراء» الفارغ. */
  extraParams: Record<string, unknown> = {},
): Promise<boolean> {
  const inserted = await insertMarketNotification(
    db,
    {
      identityId: vendorIdentityId,
      kind: "moderation_decision",
      params: { decision, title, ...extraParams },
      listingId,
      dedupeKey: null,
    },
    now,
  );
  if (inserted && onNotified !== undefined) {
    onNotified({
      identityId: vendorIdentityId,
      kind: "moderation_decision",
      params: { decision, title, ...extraParams },
      listingId,
    });
  }
  return inserted;
}

/** الصور الفعّالة للنسخة المرسَلة (سوق-7 — المرحلة 1-ب): الدالة المشتركة
 * نفسها التي يراها المحرر ويحسبها الإرسال — المعلّقة تدخل والمحذوفة
 * تسقط بترتيب السحب (كانت تُبنى يدوياً هنا بلا removed_media_ids فتضيع
 * حذوفات المورد عند القبول). */
async function effectiveMediaIdsOf(db: Db, listingId: string, row: ListingContentRow): Promise<string[]> {
  const galleryRows = await db
    .prepare("SELECT media_id FROM mk_listing_media WHERE listing_id = ? ORDER BY sort ASC")
    .bind(listingId)
    .all<{ media_id: string }>();
  return effectiveGalleryIds(
    galleryRows.results.map(media => media.media_id),
    parseJsonbValue(row.revision_copy),
  );
}

/** POST /listings/:id/decision — القرار (accept | needs_edit | reject). */
export async function decideListing(
  db: Db,
  listingId: string,
  input: AdminDecisionInput,
  adminIdentityId: string,
  now: number,
  newChildId: ChildId,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<AdminDecisionResult> {
  const row = await loadDecisionRow(db, listingId);
  const vendor = await db
    .prepare("SELECT identity_id, trust_level FROM mk_vendor WHERE id = ?")
    .bind(row.vendor_id)
    .first<{ identity_id: string; trust_level: "new" | "trusted" }>();
  if (vendor === null) throw new HttpError(404, "not_found", { reason: "vendor_not_found" });
  const title = row.title ?? "";
  const inReview = row.status === "pending" && row.revision_status === "none";
  const inRevision = row.revision_status === "pending";
  /* عنوان التنبيه 9.1: عنوان الإعلان كما سيصبح (عند قبول نسخة معدلة
   * يُعنون المحتوى المدمج §17.4 — المورد يُخبَر بإعلانه كما ظهر للتو). */
  let notifyTitle = title;

  /* سوق-21 (أمر market-part1 — ملاحظة M-46): نضارة القرار — تفاصيل المراجعة
   * تعيد updated_at والقرار يرسله فيدخل في شرط كل UPDATE للقرار؛ لم يتأثر
   * الصف ← 409 listing_changed (نداء بلا updated_at يبقى على شرط الحالة). */
  const expectedUpdatedAt =
    typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt) ? input.updatedAt : null;
  const freshSql = expectedUpdatedAt === null ? "" : " AND updated_at = ?";
  const freshBind = expectedUpdatedAt === null ? [] : [expectedUpdatedAt];

  if (input.decision === "accept") {
    if (!inReview && !inRevision) {
      /* idempotent: القرار على إعلان ليس في الحالة المتوقعة ← 409 ولا تغيير. */
      throw new HttpError(409, "conflict", { reason: `listing_state_${row.status}` });
    }
    /* §14.3: القبول يرفض مع أي رقم جديد لم يُتحقق — أو يحققه المدير مع القرار.
     * سوق-13 (أمر market-part1): الفحص على أرقام النسخة عند التعديل لا
     * الأعمدة الحية — كان رقم جديد في لقطة معلّقة يمر بلا تحقق فينشر
     * برقم لم تره الإدارة. */
    const content = inRevision ? mergedContent(row) : null;
    const contentPhone = (value: unknown): string | null => (typeof value === "string" ? value : null);
    const phones = listingPhones(
      content !== null ? contentPhone(content.contact_phone) : row.contact_phone,
      content !== null ? contentPhone(content.whatsapp_mode) : row.whatsapp_mode,
      content !== null ? contentPhone(content.whatsapp_phone) : row.whatsapp_phone,
    );
    const unverified = await unverifiedPhonesOf(db, row.vendor_id, phones);
    if (unverified.length > 0 && !input.phoneVerified) {
      throw new HttpError(409, "conflict", { reason: "phone_unverified" });
    }
    /* سوق-21 (أمر market-part1 + ملاحظتا M-46 ومراجعة 1-ب): القرار في
     * معاملة واحدة بقفل صفّي — الصف والنسخة والمعرض تُقرأ بعد القفل فلا
     * تضيع صورة رُفعت في اللحظة نفسها، وتحقق الأرقام داخل المعاملة فلا
     * يبقى أثره إذا رُفض القرار، وشرط الحالة والنضارة في جملة التحويل —
     * changes ≠ 1 يفشل الكل ولا يتغير المحتوى ولا الحالة. */
    let phonesVerified = 0;
    const verifyInside = async (tx: Db): Promise<void> => {
      if (unverified.length === 0) return;
      const verified = await tx
        .prepare(
          "UPDATE mk_vendor_phone SET verified_at = ?, verified_by = ? " +
            "WHERE vendor_id = ? AND verified_at IS NULL AND phone = ANY(?::text[])",
        )
        .bind(now, adminIdentityId, row.vendor_id, unverified.map(String))
        .run();
      phonesVerified = Number(verified.meta?.changes ?? 0);
    };
    if (inRevision) {
      /* تطبيق النسخة المعدلة (§17.4): المحتوى المدمج عبر applyContent ثم
       * مسح اللقطة — القبول تأكيد للتوفر (§17.2) والمنشور يبقى منشوراً.
       * سوق-4 (المرحلة 1-ب): الأبناء الفعّالون من النسخة إن حملتها وإلا
       * الحية. سوق-21: القبول على موقوف المورد أو المحذوف ← 409 وحالته
       * لا تتغير (شرط الحالة في جملة التحويل). */
      const content = await db.begin(async tx => {
        const locked = await tx
          .prepare(`SELECT ${CONTENT_COLUMNS} FROM mk_listing WHERE id = ? FOR UPDATE`)
          .bind(listingId)
          .first<ListingContentRow>();
        if (locked === null) throw new HttpError(409, "conflict", { reason: "listing_changed" });
        await verifyInside(tx);
        /* القراءة بعد القفل وداخل المعاملة — آخر حالة ملتزمة. */
        const revision = parseJsonbValue(locked.revision_copy);
        const lockedContent = mergedContent(locked);
        const children = await readEffectiveChildren(tx, listingId, revision);
        const mediaIds = await effectiveMediaIdsOf(tx, listingId, locked);
        /* داخل المعاملة تُنفَّذ الجمل تتابعياً (batch يفتح begin داخل begin). */
        for (const statement of applyContentStatements(
          tx,
          listingId,
          lockedContent,
          children,
          mediaIds,
          now,
          newChildId,
          null,
        )) {
          await statement.run();
        }
        const updated = await tx
          .prepare(
            "UPDATE mk_listing SET revision_status = 'none', revision_copy = NULL, rejection_reason = NULL, " +
              `last_confirmed_at = ?, updated_at = ? WHERE id = ? AND revision_status = 'pending' ` +
              `AND status IN ('published', 'needs_confirm')${freshSql}`,
          )
          .bind(now, now, listingId, ...freshBind)
          .run();
        if (Number(updated.meta?.changes ?? 0) !== 1) {
          throw new HttpError(409, "conflict", { reason: "listing_changed" });
        }
        return lockedContent;
      });
      const mergedTitle = content.title;
      if (typeof mergedTitle === "string" && mergedTitle.trim() !== "") notifyTitle = mergedTitle.trim();
    } else {
      await db.begin(async tx => {
        await tx.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId).run();
        await verifyInside(tx);
        const updated = await tx
          .prepare(
            "UPDATE mk_listing SET status = 'published', published_at = ?, last_confirmed_at = ?, " +
              `revision_status = 'none', revision_copy = NULL, rejection_reason = NULL, updated_at = ? ` +
              `WHERE id = ? AND status = 'pending'${freshSql}`,
          )
          .bind(now, now, now, listingId, ...freshBind)
          .run();
        if (Number(updated.meta?.changes ?? 0) !== 1) {
          throw new HttpError(409, "conflict", { reason: "listing_changed" });
        }
      });
    }
    const notified = await notifyModerationDecision(
      db,
      String(vendor.identity_id),
      "published",
      notifyTitle,
      listingId,
      now,
      onNotified,
    );
    /* recomputeTrust بعد القبول (أمر الخطوة 1) — جسر ترقية الثقة إن وقعت. */
    const trust = await recomputeTrust(db, row.vendor_id, now, {}, onNotified);
    return {
      status: "published",
      revisionStatus: "none",
      notified,
      trust: trust.trustLevel,
      phonesVerified,
    };
  }

  /* needs_edit | reject — سبب إلزامي (قائمة الإدارة أو نص حر، 8.3: يُعرض كما هو). */
  const reason = input.reason === null ? "" : input.reason.trim();
  if (reason.length < ADMIN_REASON_MIN) {
    throw new HttpError(400, "bad_request", { field: "reason", code: "required" });
  }
  if (!inReview && !inRevision) {
    throw new HttpError(409, "conflict", { reason: `listing_state_${row.status}` });
  }
  const targetStatus = input.decision === "needs_edit" ? "needs_edit" : "rejected";
  /* أمر ما قبل الإطلاق 1.6 (SYS-62): رفض المراجعة اللاحقة (نسخة معدّلة فوق
   * منشور) يخفض الثقة إلى «جديد» (§17.3: «رفض في المراجعة اللاحقة… يخفض
   * إلى جديد») — سوق-16 (أمر market-part1): عند «رفض» وحده لا عند
   * «يحتاج تعديلاً» (§17.3 حرفياً: «رفض»)؛ المراجعة الأولى (pending بلا
   * نشر سابق) ليست «لاحقة» فلا تخفض. */
  const downgradeOnRevisionRejection = inRevision && input.decision === "reject";
  const preTrust = downgradeOnRevisionRejection
    ? await trustPrecomputeOf(db, row.vendor_id, now, { forceDowngrade: true })
    : null;
  if (inRevision) {
    /* سوق-16 (أمر market-part1): رفض/تعديل النسخة يبقي اللقطة — «عدّل»
     * يفتح النسخة المحفوظة والإرسال التالي يعيد إرسالها (يمسح السبب في
     * submit)؛ كان الكود يمسح revision_copy فيضيع عمل المورد كله. المنشور
     * يبقى والسبب يظهر للمورد (§17.4). */
    const results = await db.batch([
      db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId),
      db
        .prepare(
          "UPDATE mk_listing SET revision_status = 'none', rejection_reason = ?, updated_at = ? " +
            `WHERE id = ? AND revision_status = 'pending'${freshSql}`,
        )
        .bind(reason, now, listingId, ...freshBind),
      ...(preTrust !== null ? trustStatementsOf(db, preTrust, now) : []),
    ]);
    if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
      throw new HttpError(409, "conflict", { reason: `listing_state_${row.status}` });
    }
  } else {
    /* سوق-21 (أمر market-part1): الرفض الأول بقفل وشرط الحالة والنضارة —
     * changes ≠ 1 يفشل المعاملة كلها ولا يتغير شيء. */
    await db.begin(async tx => {
      await tx.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId).run();
      const updated = await tx
        .prepare(
          "UPDATE mk_listing SET status = ?, rejection_reason = ?, revision_status = 'none', " +
            `revision_copy = NULL, updated_at = ? WHERE id = ? AND status = 'pending'${freshSql}`,
        )
        .bind(targetStatus, reason, now, listingId, ...freshBind)
        .run();
      if (Number(updated.meta?.changes ?? 0) !== 1) {
        throw new HttpError(409, "conflict", { reason: "listing_changed" });
      }
    });
  }
  const notified = await notifyModerationDecision(
    db,
    String(vendor.identity_id),
    input.decision === "needs_edit" ? "needs_edit" : "rejected",
    title,
    listingId,
    now,
    onNotified,
    /* سوق-16: قرار على نسخة فوق منشور — وجهة التنبيه «منشورة» عند الإعلان. */
    inRevision ? { base: "published" } : {},
  );
  const trustAfter =
    preTrust !== null ? preTrust.target : vendor.trust_level === "trusted" ? "trusted" : "new";
  return {
    status: inRevision ? row.status : targetStatus,
    revisionStatus: "none",
    notified,
    /* أمر 1.6: رفض النسخة يخفض (§17.3) — يُعاد فوق الثقة الحالية لا «تُقرأ كما هي». */
    trust: trustAfter,
    phonesVerified: 0,
  };
}

/** POST /listings/:id/suspend — admin_suspended بسبب إلزامي + تنبيه + إعادة ثقة.
 * أمر ما قبل الإطلاق (امتداد SYS-02): onNotified عند كل إدراج فعلي فقط. */
export async function suspendListing(
  db: Db,
  listingId: string,
  reason: string | null,
  now: number,
  onNotified?: (notice: MarketPushNotice) => void,
): Promise<{ status: string; notified: boolean; trust: "new" | "trusted" }> {
  const trimmed = (reason ?? "").trim();
  if (trimmed.length < ADMIN_REASON_MIN) {
    throw new HttpError(400, "bad_request", { field: "reason", code: "required" });
  }
  const row = await db
    .prepare("SELECT vendor_id, title, status FROM mk_listing WHERE id = ?")
    .bind(listingId)
    .first<{ vendor_id: string; title: string | null; status: string }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  /* سوق-17 (أمر market-part1 + ملاحظة M-45): الإيقاف يقبل الظاهر كله
   * وموقوف المورد والمخفي — كان المورد يوقف إعلانه مؤقتاً فيهرب من إيقاف
   * الإدارة بـ409 ثم يعيده بلا مراجعة. الحالة السابقة تُخزَّن ليعيدها رفع
   * الإيقاف (ترحيل 0042: status_before_suspension). */
  if (!["published", "needs_confirm", "paused", "hidden"].includes(row.status)) {
    throw new HttpError(409, "conflict", { reason: `listing_state_${row.status}` });
  }
  const updated = await db
    .prepare(
      "UPDATE mk_listing SET status = 'admin_suspended', status_before_suspension = ?, admin_reason = ?, updated_at = ? " +
        "WHERE id = ? AND status IN ('published', 'needs_confirm', 'paused', 'hidden')",
    )
    .bind(row.status, trimmed, now, listingId)
    .run();
  if (Number(updated.meta?.changes ?? 0) !== 1) {
    throw new HttpError(409, "conflict", { reason: "listing_status_changed" });
  }
  const vendor = await db
    .prepare("SELECT identity_id FROM mk_vendor WHERE id = ?")
    .bind(row.vendor_id)
    .first<{ identity_id: string }>();
  const notified =
    vendor === null
      ? false
      : await notifyModerationDecision(
          db,
          String(vendor.identity_id),
          "suspended",
          row.title ?? "",
          listingId,
          now,
          onNotified,
        );
  /* الرجوع إلى «جديد»: قرار إداري (§17.3) — تخفض الثقة عند الإيقاف. */
  const trust = await recomputeTrust(db, row.vendor_id, now, {}, onNotified);
  return { status: "admin_suspended", notified, trust: trust.trustLevel };
}

/** POST /listings/:id/unsuspend — يعيد الإعلان كما كان (لا نشرًا لمحتوى
 * متغيّر): تعديلات المورد أثناء الإيقاف الإداري ممنوعة خادميًا (أمر 1.2)،
 * وأي رقم في الأعمدة غير محقّق (§14.3) يحوّل العودة إلى مراجعة (pending)
 * لا نشرًا — لا يظهر رقم جديد بعد فك الإيقاف قبل تحققه (أمر 1.3). */
export async function unsuspendListing(db: Db, listingId: string, now: number): Promise<{ status: string }> {
  const row = await db
    .prepare(
      "SELECT vendor_id, status, status_before_suspension, contact_phone, whatsapp_mode, whatsapp_phone " +
        "FROM mk_listing WHERE id = ?",
    )
    .bind(listingId)
    .first<{
      vendor_id: string;
      status: string;
      status_before_suspension: string | null;
      contact_phone: string | null;
      whatsapp_mode: string | null;
      whatsapp_phone: string | null;
    }>();
  if (row === null) throw new HttpError(404, "not_found", { reason: "listing_not_found" });
  if (row.status !== "admin_suspended") {
    throw new HttpError(409, "conflict", { reason: `listing_state_${row.status}` });
  }
  /* سجّل أرقام الأعمدة (idempotent) ثم افحص التحقيق — الرقم غير المسجل
   * أصلًا يُعامل غير محقّق لا العكس. */
  const livePhones = listingPhones(row.contact_phone, row.whatsapp_mode, row.whatsapp_phone);
  if (livePhones.length > 0) {
    await registerVendorPhones(db, row.vendor_id, livePhones, now);
  }
  const unverified = await unverifiedPhonesOf(db, row.vendor_id, livePhones);
  /* سوق-17 (أمر market-part1): رفع الإيقاف يعيد الحالة السابقة المخزنة
   * مع الإيقاف (ترحيل 0042) — لا «منشور» دائماً؛ الفارغ يعني published،
   * ورقم غير متحقق يبقى pending كما اليوم (§14.3). */
  const restoreStatus = ["published", "needs_confirm", "paused", "hidden"].includes(
    row.status_before_suspension ?? "",
  )
    ? (row.status_before_suspension as string)
    : "published";
  const targetStatus = unverified.length > 0 ? "pending" : restoreStatus;
  const results = await db.batch([
    db.prepare("SELECT id FROM mk_listing WHERE id = ? FOR UPDATE").bind(listingId),
    db
      .prepare(
        "UPDATE mk_listing SET status = ?, status_before_suspension = NULL, admin_reason = NULL, updated_at = ? " +
          "WHERE id = ? AND status = 'admin_suspended'",
      )
      .bind(targetStatus, now, listingId),
  ]);
  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new HttpError(409, "conflict", { reason: "listing_status_changed" });
  }
  return { status: targetStatus };
}
