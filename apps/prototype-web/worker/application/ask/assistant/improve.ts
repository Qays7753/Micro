/**
 * أسئلة التحسين (أمر خادم المساعد الذكي 31/12/2026 — ذ7): يرسلها المستخدم بنفسه
 * بعد رؤية نص الجواب، بنمط «أبلغ عن مشكلة»: معرّف من العميل (فإعادة الإرسال
 * لا تكرر)، ونص 3–500 حرفاً، وحد 5 في الساعة لكل حساب، وميعالجة من المدير.
 * ما عولج ومرّ على معالجته 90 يوماً يُحذف من المهمة المجدولة.
 * الجدول غائب (ترحيل 0060 لم يُطبَّق): الإرسال خطأ واضح، والقائمة فارغة.
 */
import { randomUUID } from "node:crypto";
import type { Db } from "../../../db/db.ts";

export const IMPROVE_TEXT_MIN = 3;
export const IMPROVE_TEXT_MAX = 500;
/** حد الإرسال: 5 أسئلة في الساعة لكل حساب. */
export const IMPROVE_PER_HOUR = 5;
/** الاستبقاء: ما عولج ومرّ على معالجته 90 يوماً يُحذف. */
export const IMPROVE_RETENTION_DAYS = 90;
export const IMPROVE_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;
/** أقصى صفحة في لوحة الإدارة. */
export const IMPROVE_PAGE_SIZE = 50;

export class AskImproveUnavailableError extends Error {
  constructor() {
    super("ask_improve_unavailable");
    this.name = "AskImproveUnavailableError";
  }
}

function isMissingRelation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "42P01";
}

export async function askImproveTableExists(db: Db): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT COUNT(*)::int AS n FROM information_schema.tables " +
        "WHERE table_schema = current_schema() AND table_name = 'ask_improvement_question'",
    )
    .first<{ n: number }>();
  return Number(row?.n ?? 0) > 0;
}

export interface ImprovementQuestionRow {
  id: string;
  text: string;
  createdAt: number;
  handledAt: number | null;
}

function toRow(row: {
  id: string;
  question_text: string;
  created_at: number;
  handled_at: number | null;
}): ImprovementQuestionRow {
  return {
    id: String(row.id),
    text: String(row.question_text),
    createdAt: Number(row.created_at),
    handledAt: row.handled_at === null ? null : Number(row.handled_at),
  };
}

/** إنشاء سؤال — إدراج مُحتمَل بمعرّف العميل؛ يعيد "created" أو "duplicate". */
export async function createImprovementQuestion(
  db: Db,
  identityId: string,
  input: { id: string; text: string },
  now: number,
): Promise<"created" | "duplicate"> {
  try {
    const insert = async (id: string): Promise<boolean> => {
      const result = await db
        .prepare(
          "INSERT INTO ask_improvement_question (id, identity_id, question_text, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
        )
        .bind(id, identityId, input.text, now)
        .run();
      return Number(result.meta.changes ?? 0) === 1;
    };
    if (await insert(input.id)) return "created";
    /* المعرّف مأخوذ لحساب آخر (المفتاح عام): سؤال هذا الحساب يُحفظ بمعرّف
     * جديد من الخادم فلا يضيع، ولا يُقال «أُرسل» بلا حفظ (مراجعة الإغلاق
     * 01/01/2027)؛ والمكرر الحقيقي هو ما يخص الحساب نفسه. */
    const own = await db
      .prepare("SELECT 1 AS one FROM ask_improvement_question WHERE id = ? AND identity_id = ?")
      .bind(input.id, identityId)
      .first<{ one: number }>();
    if (own !== null) return "duplicate";
    await insert(`imp-${randomUUID()}`);
    return "created";
  } catch (error) {
    if (isMissingRelation(error)) throw new AskImproveUnavailableError();
    throw error;
  }
}

/** قائمة الإدارة: غير المعالج أولاً ثم الأحدث. الجدول الغائب = فارغة. */
export async function listImprovementQuestions(
  db: Db,
  handled: boolean,
  offset = 0,
): Promise<ImprovementQuestionRow[]> {
  try {
    const rows = await db
      .prepare(
        "SELECT id, question_text, created_at, handled_at FROM ask_improvement_question " +
          (handled
            ? "WHERE handled_at IS NOT NULL ORDER BY handled_at DESC, created_at DESC"
            : "WHERE handled_at IS NULL ORDER BY created_at DESC") +
          " LIMIT ? OFFSET ?",
      )
      .bind(IMPROVE_PAGE_SIZE, offset)
      .all<{ id: string; question_text: string; created_at: number; handled_at: number | null }>();
    return rows.results.map(toRow);
  } catch (error) {
    if (isMissingRelation(error)) return [];
    throw error;
  }
}

/** تعليم «تمت المعالجة» أو التراجع عنه؛ يعيد وقت المعالجة أو null إن لم يوجد. */
export async function markImprovementHandled(
  db: Db,
  id: string,
  handled: boolean,
  now: number,
): Promise<{ handledAt: number | null } | null> {
  try {
    const result = await db
      .prepare("UPDATE ask_improvement_question SET handled_at = ? WHERE id = ?")
      .bind(handled ? now : null, id)
      .run();
    return Number(result.meta.changes ?? 0) === 1 ? { handledAt: handled ? now : null } : null;
  } catch (error) {
    if (isMissingRelation(error)) throw new AskImproveUnavailableError();
    throw error;
  }
}

/** نص السؤال بعد القص: 3–500 حرفاً (قيد القاعدة). */
export function cleanImprovementText(text: string): string | null {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const length = Array.from(trimmed).length;
  return length >= IMPROVE_TEXT_MIN && length <= IMPROVE_TEXT_MAX ? trimmed : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * الاستبقاء (القسم 3 من 5-DATABASE.md): أسئلة التحسين 90 يوماً بعد معالجتها،
 * والعدّاد اليومي 90 يوماً، وسجل الطلبات 90 يوماً. كل جدول غائب يُتخطى.
 */
export async function sweepAskRetention(
  db: Db,
  now: number,
): Promise<{ improvement: number; usage: number; callLog: number }> {
  const cutoff = now - IMPROVE_RETENTION_DAYS * DAY_MS;
  const run = async (sql: string): Promise<number> => {
    try {
      const result = await db.prepare(sql).bind(cutoff).run();
      return Number(result.meta.changes ?? 0);
    } catch (error) {
      if (isMissingRelation(error)) return 0;
      throw error;
    }
  };
  return {
    improvement: await run(
      "DELETE FROM ask_improvement_question WHERE handled_at IS NOT NULL AND handled_at < ?",
    ),
    usage: await run("DELETE FROM ask_daily_usage WHERE window_start < ?"),
    callLog: await run("DELETE FROM ask_call_log WHERE called_at < ?"),
  };
}
