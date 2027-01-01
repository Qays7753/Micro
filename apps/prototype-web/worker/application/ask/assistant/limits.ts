/**
 * حدود «اسأل مايكرو» (أمر خادم المساعد الذكي 31/12/2026 — ذ3).
 *
 * عدّادان:
 *  - `ask_usage_total`: استهلاك الحساب كله بوحدة Neurons، بنافذة يوم UTC
 *    (حصة Cloudflare تعود 00:00 UTC). يُحجز قبل الطلب ويُصحَّح بعده، كل واحد
 *    في جملة SQL واحدة، حتى لا تتجاوز طلبات متزامنة السقف.
 *  - `ask_daily_usage`: عدّاد المستخدم اليومي بنافذة يوم عمّان — الشرح
 *    والاستشارة (`question_count`)، والفهم (`understand_count`)، والصوت
 *    (`voice_count`).
 *
 * حجز الطلب يُوسَم بصف في `ask_call_log` بحالة `reserved` يحمل مقدار الحجز،
 * ويُختم بالنتيجة بعد الطلب. صف بقي `reserved` أكثر من دقيقة (أطول مهلة
 * 20 ثانية) يعني أن الطلب مات قبل التصحيح، فيُنظَّف حجزه من العدّاد في
 * المهمة المجدولة وعند كل تعذّر بسبب السقف.
 *
 * الشرح والاستشارة يتوقفان عند 90% من السقف والفهم يستمر حتى 100%: حد
 * الحجز يُمرَّر لكل مهمة. وعند 80% تنبيه واحد في اليوم للمدير بمركز
 * الإشعارات الموجود (`network_notification` بمفتاح يومي فريد).
 */
import { randomUUID } from "node:crypto";
import { withDbTransaction, type Db } from "../../../db/db.ts";
import { utcDayStartMs } from "./clock.ts";
import { isMissingRelationError } from "./settings.ts";

export type AskTask = "understand" | "explain" | "consult" | "voice";
export type AskUserCounter = "question_count" | "understand_count" | "voice_count";

/** حجز أقدم من هذا يُعدّ من طلب مات (أطول مهلة 20 ثانية). */
export const ASK_RESERVATION_STALE_MS = 60_000;
/** الشرح والاستشارة يتوقفان هنا من السقف. */
export const ASK_EXPLAIN_STOP_RATIO = 0.9;
/** تنبيه المدير عند هذا الجزء من السقف. */
export const ASK_CAPACITY_WARN_RATIO = 0.8;

/** حد الحجز لمهمة: السقف كله، أو 90% للشرح والاستشارة. */
export function askReserveLimit(task: AskTask, cap: number): number {
  return task === "explain" || task === "consult" ? Math.floor(cap * ASK_EXPLAIN_STOP_RATIO) : cap;
}

/** عمود عدّاد المستخدم لمهمة. */
export function askUserCounterOf(task: AskTask): AskUserCounter {
  if (task === "understand") return "understand_count";
  if (task === "voice") return "voice_count";
  return "question_count";
}

/**
 * الحجز قبل الطلب — جملة واحدة: زيادة `neurons_reserved` بشرط ألا يتجاوز
 * (المستعمل + المحجوز + هذا الحجز) الحد. تعيد false إن لم يُحجز.
 */
export async function reserveAskNeurons(
  db: Db,
  windowStart: number,
  amount: number,
  limit: number,
): Promise<boolean> {
  if (!Number.isInteger(amount) || amount <= 0 || amount > limit) return false;
  const result = await db
    .prepare(
      "INSERT INTO ask_usage_total (window_start, neurons_reserved, neurons_used) VALUES (?, ?, 0) " +
        "ON CONFLICT (window_start) DO UPDATE SET neurons_reserved = ask_usage_total.neurons_reserved + excluded.neurons_reserved " +
        "WHERE ask_usage_total.neurons_used + ask_usage_total.neurons_reserved + excluded.neurons_reserved <= ?",
    )
    .bind(windowStart, amount, limit)
    .run();
  return Number(result.meta.changes ?? 0) === 1;
}

/**
 * التصحيح بعد الطلب — جملة واحدة: يُنقص الحجز ويُضاف الاستهلاك الفعلي، حتى
 * عند الفشل (0 حين لم يُستهلك شيء).
 */
export async function settleAskNeurons(
  db: Db,
  windowStart: number,
  reserved: number,
  used: number,
): Promise<void> {
  await db
    .prepare(
      "UPDATE ask_usage_total SET neurons_reserved = GREATEST(neurons_reserved - ?, 0), neurons_used = neurons_used + ? " +
        "WHERE window_start = ?",
    )
    .bind(Math.max(0, Math.trunc(reserved)), Math.max(0, Math.trunc(used)), windowStart)
    .run();
}

/** قراءة عدّاد الحساب في نافذة (0 بلا صف). */
export async function readAskUsageTotal(
  db: Db,
  windowStart: number,
): Promise<{ reserved: number; used: number }> {
  const row = await db
    .prepare("SELECT neurons_reserved, neurons_used FROM ask_usage_total WHERE window_start = ?")
    .bind(windowStart)
    .first<{ neurons_reserved: number; neurons_used: number }>();
  return { reserved: Number(row?.neurons_reserved ?? 0), used: Number(row?.neurons_used ?? 0) };
}

/**
 * تنظيف حجوزات الطلبات الميتة في نافذة اليوم، في معاملة واحدة: صفوف
 * `ask_call_log` التي بقيت `reserved` أكثر من دقيقة تُختم `failed`، ومجموع
 * حجزها يُنقص من عدّاد النافذة. تعيد مقدار ما نُقِص.
 */
export async function sweepStaleAskReservations(db: Db, now: number): Promise<number> {
  const windowStart = utcDayStartMs(now);
  try {
    return await withDbTransaction(db, async tx => {
      /* المجموع يُقرأ قبل التحديث (كل أجزاء WITH ترى اللقطة نفسها)، ثم يُختم
       * الصف `failed` واستهلاكه صفر: الطلب مات قبل أن يعرف هل استُهلك شيء،
       * فلا يُحسب مستهلكاً في السقف ولا في لوحة الإدارة (مراجعة الإغلاق 01/01/2027). */
      const stale = await tx
        .prepare(
          "WITH ids AS (" +
            "SELECT id FROM ask_call_log WHERE outcome = 'reserved' AND called_at >= ? AND called_at < ?" +
            "), total AS (" +
            "SELECT COALESCE(SUM(neurons), 0)::bigint AS total FROM ask_call_log WHERE id IN (SELECT id FROM ids)" +
            "), updated AS (" +
            "UPDATE ask_call_log SET outcome = 'failed', neurons = 0 WHERE id IN (SELECT id FROM ids)" +
            ") SELECT total FROM total",
        )
        .bind(windowStart, now - ASK_RESERVATION_STALE_MS)
        .first<{ total: number }>();
      const total = Number(stale?.total ?? 0);
      if (total > 0) {
        await tx
          .prepare(
            "UPDATE ask_usage_total SET neurons_reserved = GREATEST(neurons_reserved - ?, 0) WHERE window_start = ?",
          )
          .bind(total, windowStart)
          .run();
      }
      return total;
    });
  } catch (error) {
    /* بلا ترحيل 0060: لا جدول فلا حجز، والنبضة لا تفشل. */
    if (isMissingRelationError(error)) return 0;
    throw error;
  }
}

/** وسم بداية الطلب في السجل (الحجز معلَّم عليه ليُنظَّف إن مات الطلب). */
export async function startAskCallLog(
  db: Db,
  entry: { id: string; now: number; task: AskTask; model: string; promptVersion: string; reserved: number },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms, neurons) " +
        "VALUES (?, ?, ?, ?, ?, 'reserved', 0, ?)",
    )
    .bind(entry.id, entry.now, entry.task, entry.model, entry.promptVersion, entry.reserved)
    .run();
}

/**
 * وسم رفض الفحص في سجل الطلبات (ذ8): النداء نجح عند المزوّد (وله سطره
 * واستهلاكه)، والجواب رُفض قبل العرض — فسطر مستقل بنتيجة `rejected:<code>`
 * من مجموعة مغلقة، بلا نص الجواب وبلا استهلاك إضافي. السجل أفضل جهد.
 */
export async function recordAskRejection(
  db: Db,
  entry: {
    now: number;
    task: AskTask;
    model: string;
    promptVersion: string;
    code: string;
    durationMs: number;
  },
): Promise<void> {
  try {
    await db
      .prepare(
        "INSERT INTO ask_call_log (id, called_at, task, model, prompt_version, outcome, duration_ms, neurons) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, 0)",
      )
      .bind(
        randomUUID(),
        entry.now,
        entry.task,
        entry.model,
        entry.promptVersion,
        `rejected:${entry.code}`,
        Math.max(0, Math.trunc(entry.durationMs)),
      )
      .run();
  } catch {
    /* السجل أفضل جهد: نتيجة الفحص تُرجع كما هي */
  }
}

/** ختم الطلب في السجل بالنتيجة والزمن والاستهلاك. */
export async function finishAskCallLog(
  db: Db,
  id: string,
  result: {
    outcome: string;
    durationMs: number;
    tokensIn: number | null;
    tokensOut: number | null;
    neurons: number;
  },
): Promise<void> {
  await db
    .prepare(
      "UPDATE ask_call_log SET outcome = ?, duration_ms = ?, tokens_in = ?, tokens_out = ?, neurons = ? WHERE id = ?",
    )
    .bind(
      result.outcome,
      Math.max(0, Math.trunc(result.durationMs)),
      result.tokensIn,
      result.tokensOut,
      Math.max(0, Math.trunc(result.neurons)),
      id,
    )
    .run();
}

/**
 * حجز عدّاد المستخدم اليومي لمهمة — جملة واحدة بشرط ألا يتجاوز الحد.
 * يعيد false إن بلغ الحد. يُحرَّر إن فشل الطلب (`releaseAskUserCount`).
 */
export async function reserveAskUserCount(
  db: Db,
  identityId: string,
  windowStart: number,
  column: AskUserCounter,
  limit: number,
): Promise<boolean> {
  if (!Number.isInteger(limit) || limit <= 0) return false;
  const result = await db
    .prepare(
      `INSERT INTO ask_daily_usage (identity_id, window_start, ${column}) VALUES (?, ?, 1) ` +
        `ON CONFLICT (identity_id, window_start) DO UPDATE SET ${column} = ask_daily_usage.${column} + 1 ` +
        `WHERE ask_daily_usage.${column} < ?`,
    )
    .bind(identityId, windowStart, limit)
    .run();
  return Number(result.meta.changes ?? 0) === 1;
}

/** تحرير حجز عدّاد المستخدم (طلب فاشل لا يُنقص من أسئلته). */
export async function releaseAskUserCount(
  db: Db,
  identityId: string,
  windowStart: number,
  column: AskUserCounter,
): Promise<void> {
  await db
    .prepare(
      `UPDATE ask_daily_usage SET ${column} = GREATEST(${column} - 1, 0) WHERE identity_id = ? AND window_start = ?`,
    )
    .bind(identityId, windowStart)
    .run();
}

/** نوع تنبيه المدير لمركز الإشعارات. */
export const ASK_CAPACITY_WARNING_TYPE = "ask_capacity_warning";
/** صفحة الإدارة التي يفتحها التنبيه. */
export const ASK_ADMIN_PATH = "/admin/ask";

/**
 * تنبيه المدير عند 80% من السقف — واحد في اليوم لكل مدير (مفتاح فريد
 * باليوم والهوية، والإعادة لا تكرر). يعيد true إن أُرسل الآن.
 */
export async function warnAskCapacityIfDue(
  db: Db,
  windowStart: number,
  used: number,
  cap: number,
  now: number,
): Promise<boolean> {
  if (cap <= 0 || used < cap * ASK_CAPACITY_WARN_RATIO) return false;
  const admins = await db
    .prepare("SELECT identity_id FROM network_membership WHERE role = 'admin' AND status = 'active'")
    .all<{ identity_id: string }>();
  let sent = 0;
  for (const admin of admins.results) {
    const result = await db
      .prepare(
        "INSERT INTO network_notification (identity_id, type, target_path, payload_json, created_at, idempotency_key) " +
          "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .bind(
        admin.identity_id,
        ASK_CAPACITY_WARNING_TYPE,
        ASK_ADMIN_PATH,
        JSON.stringify({ used, cap }),
        now,
        `${ASK_CAPACITY_WARNING_TYPE}:${windowStart}:${admin.identity_id}`,
      )
      .run();
    sent += Number(result.meta.changes ?? 0);
  }
  return sent > 0;
}
