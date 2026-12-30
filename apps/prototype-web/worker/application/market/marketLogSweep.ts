/**
 * أمر دفعة السيرفر 30/12/2026 — س6 (SYS-65): تنظيف سجلات السوق بعد 90
 * يوماً. قرار المالك: سجلات السوق تُمسح بعد 90 يوماً.
 *
 * مهمة في الدورة المجدولة القائمة، بنمط sweepDeadSessions و
 * purgeStaleClientCrashes: دفعة محدودة في كل دورة (تشغيل متكرر يفرّغ
 * الباقي — لا معاملات طويلة)، وكل جدول بدفعة مستقلة يعزل فشلها.
 *
 * الجداول: mk_notification وmk_contact_event وmk_listing_view و
 * mk_listing_view_identity، وما مضى عليه أكثر من 90 يوماً.
 * لا تُلمس الإعلانات ولا الحسابات ولا المحفوظات ولا البلاغات ولا سجل التدقيق.
 * وإن كانت نافذة إحصاء في الإعدادات (market.view_count_window_days) أطول من
 * 90 يوماً تُستعمل الأطول لجدول المشاهدات — فلا يُحذف عدّاد ما زال يُعدّ
 * في النافذة المعروضة.
 *
 * تصحيح ت3 (أمر التصحيحات 31/12/2026 على «البحث داخل الصفحات» DOC-071 —
 * تصحيح لما دخل مع PR #498): القيمة تُمرَّر من قارئ إعدادات السوق نفسه في
 * مدخلَي التشغيل (scheduledRun وindex.ts) عبر sweepMarketLogsWithSettings —
 * وإن فشلت قراءة الإعداد فلا يُحذف من جدولي المشاهدات في هذه الدورة (لا
 * يُعرف ما زال داخل النافذة) ويُنظّف الباقي.
 *
 * mk_notification فيه dedupe_key يمنع تكرار التنبيه — حذف القديم لا يعيد
 * إرسال تنبيه قديم: المنتِجات الدورية (الحداثة) تختار الإعلانات المنشورة
 * وحدها، والإعلان صاحب التنبيهات القديمة صار مخفياً (يوم 60) فلا يُعاد
 * اختياره؛ ومنتجات الأحداث (قرار البلاغ وقرار التوثيق) تُ fired بفعل
 * إداري واحد لا يعود بذاته. يُثبت ذلك في marketLogSweep.test.ts.
 */
import type { Db } from "../../db/db.ts";
import { readMarketSettings } from "../../domain/marketSettings.ts";

/** مدة الاحتفاظ — 90 يوماً (قرار المالك). */
export const MARKET_LOG_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** حد الدفعة الواحدة لكل جدول — تشغيل متكرر يفرّغ الباقي. */
const SWEEP_BATCH_LIMIT = 500;

/** إعدادات النافذة إن وُجدت — يمررها المستدعي من readMarketSettings. */
export interface MarketLogSweepInput {
  viewCountWindowDays?: number;
  /** تصحيح ت3: تعذّرت قراءة الإعداد — لا يُمسّ جدولا المشاهدات هذه الدورة. */
  skipViewTables?: boolean;
}

export interface MarketLogSweepSummary {
  /** ما حُذف من كل جدول في هذه الدفعة. */
  deleted: Record<"notification" | "contactEvent" | "listingView" | "listingViewIdentity", number>;
  /** مدة الاحتفاظ الفعلية لجدول المشاهدات (الأطول: 90 أو نافذة الإعداد) —
   *  أو null حين تعذّرت قراءة الإعداد فحُفظ جدولا المشاهدات هذه الدورة. */
  viewRetentionDays: number | null;
  processedAt: number;
}

/** جدول واحد: حذف دفعة محدودة فوق العمر — يعيد عدد الصفوف المحذوفة. */
async function sweepTable(db: Db, table: string, createdAtColumn: string, cutoff: number): Promise<number> {
  const result = await db
    .prepare(
      `DELETE FROM ${table} WHERE ${createdAtColumn} < ? AND id IN (SELECT id FROM ${table} WHERE ${createdAtColumn} < ? LIMIT ?)`,
    )
    .bind(cutoff, cutoff, SWEEP_BATCH_LIMIT)
    .run();
  return Number(result.meta.changes ?? 0);
}

/** تنفيذ الدفعة — كل جدول بمعزل عن فشل غيره (الفشل يُسجل ولا يوقف البقية). */
export async function sweepMarketLogs(
  db: Db,
  now: number,
  input: MarketLogSweepInput = {},
): Promise<MarketLogSweepSummary> {
  const baseCutoff = now - MARKET_LOG_RETENTION_DAYS * DAY_MS;
  /* تصحيح ت3: تعذّرت قراءة الإعداد — جدولا المشاهدات لا يُمسّان هذه الدورة
   * (لا يُعرف ما زال داخل النافذة)؛ وإلا فالنافذة الأطول تُستعمل لجدول
   * المشاهدات — فلا يُحذف عدّاد ما زال داخل النافذة المعروضة. */
  const skipViews = input.skipViewTables === true;
  const viewRetentionDays = skipViews
    ? null
    : Math.max(MARKET_LOG_RETENTION_DAYS, input.viewCountWindowDays ?? 0);
  const viewCutoff = viewRetentionDays === null ? 0 : now - viewRetentionDays * DAY_MS;
  const deleted = {
    notification: 0,
    contactEvent: 0,
    listingView: 0,
    listingViewIdentity: 0,
  } as MarketLogSweepSummary["deleted"];
  /* كل جدول بمعزل: فشل أحدها لا يوقف غيره (نمط purgeStaleClientCrashes). */
  const steps: Array<[keyof typeof deleted, string, string, number]> = [
    ["notification", "mk_notification", "created_at", baseCutoff],
    ["contactEvent", "mk_contact_event", "created_at", baseCutoff],
    ...(skipViews
      ? []
      : ([
          ["listingView", "mk_listing_view", "day", viewCutoff],
          ["listingViewIdentity", "mk_listing_view_identity", "day", viewCutoff],
        ] as Array<[keyof typeof deleted, string, string, number]>)),
  ];
  for (const [key, table, column, cutoff] of steps) {
    try {
      deleted[key] =
        column === "day"
          ? await sweepDayTable(db, table, cutoff)
          : await sweepTable(db, table, column, cutoff);
    } catch (error) {
      if (isMissingTable(error)) continue;
      console.error(
        `market log sweep failed table=${table} name=${error instanceof Error ? error.name : typeof error}`,
      );
    }
  }
  return { deleted, viewRetentionDays, processedAt: now };
}

/** جدول بمفتاح يوم (DATE): حذف دفعة محدودة قبل تاريخ القطع. */
async function sweepDayTable(db: Db, table: string, cutoffMs: number): Promise<number> {
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
  const result = await db
    .prepare(
      `DELETE FROM ${table} WHERE day < ?::date AND ctid IN (SELECT ctid FROM ${table} WHERE day < ?::date LIMIT ?)`,
    )
    .bind(cutoffDate, cutoffDate, SWEEP_BATCH_LIMIT)
    .run();
  return Number(result.meta.changes ?? 0);
}

/** هل الخطأ «الجدول غير موجود» (42P01)؟ — الكود يعمل بدونه. */
function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "42P01";
}

/**
 * تصحيح ت3 (أمر التصحيحات 31/12/2026): التنفيذ بقراءة نافذة عدّ المشاهدات
 * من قارئ إعدادات السوق نفسه (readMarketSettings) — مدخل واحد يستعمله
 * مدخلا التشغيل (scheduledRun وindex.ts) فلا تُمرَّر قيمة ثابتة. وإن فشلت
 * قراءة الإعداد (صف مفقود أو قيمة غير صالحة أو خطأ قاعدة) فلا يُحذف من
 * جدولي المشاهدات في هذه الدورة ويُنظّف الباقي — فشل القراءة لا يوقف
 * التنظيف ولا يحذف عدّاداً قد يكون داخل النافذة.
 */
export async function sweepMarketLogsWithSettings(db: Db, now: number): Promise<MarketLogSweepSummary> {
  let input: MarketLogSweepInput;
  try {
    const settings = await readMarketSettings(db);
    input = { viewCountWindowDays: settings.viewCountWindowDays };
  } catch {
    input = { skipViewTables: true };
  }
  return sweepMarketLogs(db, now, input);
}
