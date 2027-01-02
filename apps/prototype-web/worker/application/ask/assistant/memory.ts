/**
 * ذاكرة «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026 — ذ7): سطور قالها
 * صاحب المشروع بنفسه («لا أعمل يوم الجمعة»)، حتى 50 سطراً و200 حرفاً
 * لكل سطر، والمعرّف من العميل فإعادة الإرسال لا تكرر. تدخل في تصدير المشروع
 * واستيراده ومسحه (exportDelete/importTransfer).
 *
 * الجدول غائب (ترحيل 0060 لم يُطبَّق): القراءة فارغة، والحفظ خطأ واضح لا
 * يقول «تم».
 */
import { randomUUID } from "node:crypto";
import type { Db } from "../../../db/db.ts";
import {
  ASK_MEMORY_LINE_MAX_CHARS,
  ASK_MEMORY_MAX_LINES,
  type AskMemoryLine,
} from "../../../../../../src/domain/ask/conversation.js";
import { isMissingRelationError } from "./settings.ts";
import { isMemoryOrder } from "./explainCheck.ts";

/** خطأ واضح: الجدول غائب. */
export class AskMemoryUnavailableError extends Error {
  constructor() {
    super("ask_memory_unavailable");
    this.name = "AskMemoryUnavailableError";
  }
}

/** معرّف السطر من العميل: UUID. */
export const ASK_MEMORY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MemoryRow {
  id: string;
  line_text: string;
  created_at: Date | string;
}

function toLine(row: MemoryRow): AskMemoryLine {
  return {
    id: String(row.id),
    text: String(row.line_text),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** سطور الذاكرة لمشروع، الأحدث أولاً. الجدول الغائب = فارغ. */
export async function listAskMemory(db: Db, projectId: string): Promise<AskMemoryLine[]> {
  try {
    const rows = await db
      .prepare(
        "SELECT id, line_text, created_at FROM ask_memory WHERE project_id = ? ORDER BY created_at DESC",
      )
      .bind(projectId)
      .all<MemoryRow>();
    return rows.results.map(toLine);
  } catch (error) {
    if (isMissingRelationError(error)) return [];
    throw error;
  }
}

/** إضافة سطر: يعيد "added" أو "duplicate" (المعرّف نفسه أعيد إرساله). */
export async function addAskMemoryLine(
  db: Db,
  projectId: string,
  line: { id: string; text: string },
  now: number,
): Promise<"added" | "duplicate" | "full"> {
  try {
    const count = await db
      .prepare("SELECT COUNT(*)::int AS n FROM ask_memory WHERE project_id = ?")
      .bind(projectId)
      .first<{ n: number }>();
    const insert = async (id: string): Promise<boolean> => {
      const result = await db
        .prepare(
          "INSERT INTO ask_memory (id, project_id, line_text, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
        )
        .bind(id, projectId, line.text, new Date(now))
        .run();
      return Number(result.meta.changes ?? 0) === 1;
    };
    const owned = async (): Promise<boolean> => {
      const row = await db
        .prepare("SELECT 1 AS one FROM ask_memory WHERE id = ? AND project_id = ?")
        .bind(line.id, projectId)
        .first<{ one: number }>();
      return row !== null;
    };
    /* الذاكرة ممتلئة: إعادة إرسال سطر محفوظ للمشروع نجاح حتمي، لا «ممتلئة». */
    if (Number(count?.n ?? 0) >= ASK_MEMORY_MAX_LINES) return (await owned()) ? "duplicate" : "full";
    if (await insert(line.id)) return "added";
    if (await owned()) return "duplicate";
    /* المعرّف مأخوذ لمشروع آخر (المفتاح عام): يُحفظ السطر بمعرّف جديد من
     * الخادم فلا يضيع، ولا يُقال «تم» بلا حفظ (مراجعة الإغلاق 01/01/2027). */
    await insert(randomUUID());
    return "added";
  } catch (error) {
    if (isMissingRelationError(error)) throw new AskMemoryUnavailableError();
    throw error;
  }
}

/** حذف سطر لمشروع الطالب وحده؛ يعيد true إن حُذف. */
export async function deleteAskMemoryLine(db: Db, projectId: string, id: string): Promise<boolean> {
  try {
    const result = await db
      .prepare("DELETE FROM ask_memory WHERE id = ? AND project_id = ?")
      .bind(id, projectId)
      .run();
    return Number(result.meta.changes ?? 0) === 1;
  } catch (error) {
    /* بلا ترحيل 0060: تعذّر واضح (503) لا خطأ خادم. */
    if (isMissingRelationError(error)) throw new AskMemoryUnavailableError();
    throw error;
  }
}

/** نص السطر بعد القص: 3–200 حرفاً (قيد القاعدة)، وليس أمراً للمساعد (النسخة الثالثة أ5ج). */
export function cleanMemoryText(text: string): string | null {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const length = Array.from(trimmed).length;
  if (length < 3 || length > ASK_MEMORY_LINE_MAX_CHARS) return null;
  return isMemoryOrder(trimmed) ? null : trimmed;
}
