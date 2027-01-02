/**
 * أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» 22/12/2026 — الجزء 3
 * (مواصفة المنطق §2.2/§2.3، والأمر §4.2): كتابات مواعيد الدفع من جهة
 * العامل — R-17 تعديل بيانات عادية لا عمليات ولا قيود (PS-2: لا قيد في
 * الدفتر من إضافة موعد أو تعديله أو إيقافه — كنمط المنتجات M3.1).
 *
 * ما هنا:
 *  - createPaymentSchedule: إنشاء الموعد ودفعة الأولى (open) في معاملة
 *    واحدة — الدفعة الأولى تُجسَّد صفًا من يوم الإنشاء؛ الأيام المستقبلية
 *    تُشتق من الموعد (PS-1) في وحدة القراءة وتُجسَّد صفوفها عند التفاعل
 *    وحده (دفعت/تخطيت) — لا كتابة في القراءات أبداً.
 *  - updatePaymentSchedule (PS-9): التعديل يسري على الدفعات المفتوحة
 *    القادمة وحدها — صفوف payment_occurrence المفتوحة ذات due_on في
 *    المستقبل تأخذ المبلغ الجديد؛ المدفوع لا يتغير أبدًا، والمشتقّة
 *    تتبع الموعد تلقائياً في القراءة.
 *  - stopPaymentSchedule (PS-10): stopped_on فقط — لا يحذف ما دُفع ولا
 *    ما جُسِّد؛ الاستحقاقات بعد stopped_on لا تُشتق في القراءة.
 *  - skipPaymentOccurrence (PS-8): «لن أدفعه هذه المرة» — تجسيد إن لم
 *    يوجد ثم skipped؛ لا أثر مالي؛ الشهر التالي يبقى.
 *  - setBalanceLineDueOn (§2.2): تاريخ استحقاق اختياري على خط «عليك»
 *    وحده — تعديل مباشر ليس عملية مالية؛ الديون المفتوحة ذات due_on
 *    تدخل قائمة «مواعيد الدفع» وحدها بلا كتابة ثانية.
 *  - ensureOccurrenceRow: تجسيد دفعة بمفتاحها (schedule_id, due_on) —
 *    الاستدعاء الداخلي لإغلاق الدفعة عند الدفع (PS-4 داخل معاملة
 *    العملية في expense.ts).
 *
 * Idempotency (R-25 بنمط المنتجات): الحفظ بمفتاح معرّف العميل — إعادة
 * الطلب تعيد كتابة القيم نفسها بالمعرّف نفسه. حارس الثقة: كل استعلام
 * بمشروع المتصل وحده (R-24) — معرّف غريب لا يُميَّز عن «لا يوجد» (404).
 */
import type postgres from "postgres";
/* أمر أساس القالب 2/1/2027 (البند 6): معاملة جديدة أو نقطة حفظ بحسب موضع
 * الاستدعاء — داخل معاملة الأثر تُفتح نقطة حفظ فتُرجَع معها. */
import { withinTransaction, type ManageSql } from "./operationHandler.ts";
import {
  scheduleDueDatesThrough,
  validatePaymentScheduleForm,
  type PaymentRepeat,
} from "../../../../../src/domain/manage/payments.js";
import { OperationRejected } from "../../../../../src/domain/manage/operations/support.js";
import { isValidLocalDate } from "../../../../../src/domain/shared/index.js";

/** §11-style code لموعد ليس من هذا المشروع — يُرسم 404 في المسار (R-24). */
export class PaymentScheduleNotFound extends Error {
  readonly code = "E-SCHEDULE-NOT-FOUND";
  constructor() {
    super("PaymentScheduleNotFound");
  }
}

/** رمز حالة الدفعة: ليست مفتوحة بعد الآن (دُفعت أو دُفعت لاحقًا) — رفض
 * §11 (400 عبر toHttpError) لا خطأ 500. */
export class OccurrenceNotOpen extends OperationRejected {
  constructor() {
    super("E-OCCURRENCE-STATE");
  }
}

/** موعد كما يُخزَّن ويُقرأ (الأعمدة النصية كما هي — التواريخ YYYY-MM-DD). */
export interface PaymentScheduleRow {
  scheduleId: string;
  name: string;
  amountFils: number;
  firstDueOn: string;
  repeat: PaymentRepeat;
  category: string;
  stoppedOn: string | null;
}

type ScheduleRecord = {
  id: string;
  name: string;
  amount_minor: string | number;
  first_due_on: string;
  repeat: string;
  category: string;
  stopped_on: string | null;
};

function rowOf(record: ScheduleRecord): PaymentScheduleRow {
  return {
    scheduleId: String(record.id),
    name: String(record.name),
    amountFils: Number(record.amount_minor),
    firstDueOn: String(record.first_due_on),
    repeat: record.repeat === "monthly" ? "monthly" : "none",
    category: String(record.category),
    stoppedOn: record.stopped_on === null ? null : String(record.stopped_on),
  };
}

async function scheduleOf(
  sql: ManageSql,
  projectId: string,
  scheduleId: string,
): Promise<PaymentScheduleRow> {
  /* الاتحاد (Sql | TransactionSql) لا يُستدعى كوسم مباشرة في الأنواع،
   * والمعاملة توارث Sql — فالمحو إلى Sql آمن للحالتين. */
  const db = sql as postgres.Sql;
  const rows = (await db`
    SELECT id, name, amount_minor, first_due_on::text AS first_due_on, repeat, category, stopped_on::text AS stopped_on
    FROM payment_schedule WHERE id = ${scheduleId} AND project_id = ${projectId}`) as ScheduleRecord[];
  const row = rows[0];
  if (row === undefined) throw new PaymentScheduleNotFound();
  return rowOf(row);
}

/** تحقق معرّف موعد (UUID من العميل أو أي سلسلة غير فارغة — كمعرّف المنتج). */
function requireScheduleId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new OperationRejected("E-AMOUNT");
  }
  return value;
}

/** إنشاء موعد ودفعة الأولى (open) في معاملة واحدة (PS-2: لا قيد مالي). */
export async function createPaymentSchedule(
  sql: ManageSql,
  input: { projectId: string; scheduleId: unknown } & Record<string, unknown>,
): Promise<PaymentScheduleRow> {
  const scheduleId = requireScheduleId(input.scheduleId);
  const form = validatePaymentScheduleForm({
    name: input.name,
    amountFils: input.amountFils,
    firstDueOn: input.firstDueOn,
    repeat: input.repeat,
    category: input.category,
  });
  const now = new Date().toISOString();
  /* القراءة بعد الكتابة من المعاملة نفسها — فتُرى داخل معاملة الأثر الراجعة. */
  return withinTransaction(sql, async tx => {
    const inserted = await tx`
      INSERT INTO payment_schedule (id, project_id, name, amount_minor, first_due_on, repeat, category, created_at, updated_at)
      VALUES (${scheduleId}, ${input.projectId}, ${form.name}, ${form.amountFils}, ${form.firstDueOn},
              ${form.repeat}, ${form.category}, ${now}, ${now})
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        amount_minor = EXCLUDED.amount_minor,
        first_due_on = EXCLUDED.first_due_on,
        repeat = EXCLUDED.repeat,
        category = EXCLUDED.category,
        stopped_on = NULL,
        updated_at = EXCLUDED.updated_at
      WHERE payment_schedule.project_id = ${input.projectId}
      RETURNING id`;
    if (inserted.length === 0) throw new PaymentScheduleNotFound();
    /* دفعة الأولى تُجسَّد مفتوحة من يوم الإنشاء (تخطٍّ/دفع يستهدفانها)؛
     * إعادة الطلب بالمعرّف نفسه تعيد الدفعة إلى حالتها الأولى إن كانت
     * لا تزال مفتوحة (DO NOTHING يحفظ المدفوعة — PS-9: المدفوع لا يتغير). */
    await tx`
      INSERT INTO payment_occurrence (id, schedule_id, project_id, due_on, amount_minor, status)
      VALUES (${crypto.randomUUID()}, ${scheduleId}, ${input.projectId}, ${form.firstDueOn}, ${form.amountFils}, 'open')
      ON CONFLICT (schedule_id, due_on) DO NOTHING`;
    return scheduleOf(tx, input.projectId, scheduleId);
  });
}

/** تعديل موعد (PS-9): يسري على الدفعات المفتوحة القادمة وحدها — صفوف
 * المفتوحة ذات due_on في المستقبل تأخذ المبلغ الجديد؛ المدفوع لا يتغير.
 *
 * أمر «مواعيد الدفع» 30/12/2026 (د1): تغيّر التاريخ أو التكرار يعالج صفوف
 * الدفعات داخل المعاملة نفسها حتى لا تظهر الدفعة مرتين بالتاريخ القديم
 * والجديد ولا يُحسب مبلغها مرتين في «عليك حتى»:
 *  - الموعد لمرة واحدة (كما كان وكما صار): دفعته المفتوحة تنتقل إلى التاريخ
 *    الجديد، حتى لو فات موعدها — دفعة واحدة مفتوحة لا اثنتان. وتحويل الشهري
 *    إلى مرة واحدة (ص2) لا ينقل فائتة إلى التاريخ الجديد: الفائت يبقى
 *    صفاً بتاريخه ومبلغه، والقادمة الواحدة تُشتق من التعريف الجديد.
 *  - الشهري: ما فات موعده وبقي مفتوحاً يبقى مفتوحاً بتاريخه ومبلغه (الفائتة
 *    المشتقّة تثبَّت صفاً — تغيّر الاشتقاق لا يمسها)، وما لم يفت موعده بعد
 *    (اليوم وما بعده — ص1) يتبع التاريخ الجديد: لا يبقى صف مفتوح بالتاريخ
 *    القديم.
 *  - المدفوع والمتخطّى لا يتغيران أبداً. تعديل الاسم أو المبلغ وحده (بلا
 *    تاريخ ولا تكرار) يعمل كما اليوم — مسار PS-9 وحده. */
export async function updatePaymentSchedule(
  sql: ManageSql,
  input: { projectId: string; scheduleId: unknown; today: string } & Record<string, unknown>,
): Promise<PaymentScheduleRow> {
  const scheduleId = requireScheduleId(input.scheduleId);
  const existing = await scheduleOf(sql, input.projectId, scheduleId);
  const form = validatePaymentScheduleForm({
    name: input.name === undefined ? existing.name : input.name,
    amountFils: input.amountFils === undefined ? existing.amountFils : input.amountFils,
    firstDueOn: input.firstDueOn === undefined ? existing.firstDueOn : input.firstDueOn,
    repeat: input.repeat === undefined ? existing.repeat : input.repeat,
    category: input.category === undefined ? existing.category : input.category,
  });
  const dateOrRepeatChanged = form.firstDueOn !== existing.firstDueOn || form.repeat !== existing.repeat;
  const now = new Date().toISOString();
  return withinTransaction(sql, async tx => {
    const updated = await tx`
      UPDATE payment_schedule SET name = ${form.name}, amount_minor = ${form.amountFils},
        first_due_on = ${form.firstDueOn}, repeat = ${form.repeat}, category = ${form.category}, updated_at = ${now}
      WHERE id = ${scheduleId} AND project_id = ${input.projectId}
      RETURNING id`;
    if (updated.length === 0) throw new PaymentScheduleNotFound();

    if (dateOrRepeatChanged) {
      /* (١) ما فات موعده من التعريف القديم وبقي مفتوحاً يثبَّت صفاً بمبلغه
       * القديم — كان مشتقّاً فيُجسَّد قبل أن يتبدل الاشتقاق (ON CONFLICT
       * يترك المجسَّدة كما هي: المدفوعة مدفوعة والمفتوحة بمبلغها المخزن). */
      for (const dueOn of scheduleDueDatesThrough(existing.firstDueOn, existing.repeat, input.today)) {
        if (dueOn >= input.today) continue;
        await tx`
          INSERT INTO payment_occurrence (id, schedule_id, project_id, due_on, amount_minor, status)
          VALUES (${crypto.randomUUID()}, ${scheduleId}, ${input.projectId}, ${dueOn}, ${existing.amountFils}, 'open')
          ON CONFLICT (schedule_id, due_on) DO NOTHING`;
      }

      /* (٢) الموعد لمرة واحدة (كما كان وكما صار): دفعته المفتوحة تنتقل إلى
       * التاريخ الجديد — إن وُجد صف هناك (أي حالته) فلا نقل كي لا ينكسر مفتاح
       * التفرد. تصحيح ص2 (30/12/2026): النقل للموعد الذي كان لمرة واحدة فقط —
       * تحويل شهري إلى مرة واحدة لا ينقل أقدم دفعة مفتوحة (فائتة) إلى التاريخ
       * الجديد فيختفي ما فات موعده؛ الفائتة تبقى صفًا بتاريخها ومبلغها من
       * الخطوة (١)، والقادمة الواحدة تُشتق من التعريف الجديد. */
      if (existing.repeat === "none" && form.repeat === "none") {
        const atNewDate = await tx`
          SELECT id FROM payment_occurrence
          WHERE schedule_id = ${scheduleId} AND due_on = ${form.firstDueOn} LIMIT 1`;
        if (atNewDate.length === 0) {
          const earliest = await tx`
            SELECT id FROM payment_occurrence
            WHERE schedule_id = ${scheduleId} AND project_id = ${input.projectId} AND status = 'open'
            ORDER BY due_on LIMIT 1`;
          if (earliest.length > 0) {
            await tx`
              UPDATE payment_occurrence SET due_on = ${form.firstDueOn} WHERE id = ${earliest[0]!.id}`;
          }
        }
      }

      /* (٣) ما لم يفت موعده بعد (اليوم وما بعده) يتبع التاريخ الجديد: المفتوحة
       * من اليوم فصاعداً خارج اشتقاق التعريف الجديد تُحذف (تُشتق من جديد من
       * الموعد) — فلا يبقى صف مفتوح بالتاريخ القديم؛ المدفوع والمتخطّى لا
       * يُمسّان أبداً. تصحيح ص1 (30/12/2026): دفعة اليوم داخلة أيضاً — صف
       * اليوم المُجسَّد منذ الإنشاء كان يبقى مفتوحاً مع القادمة الجديدة
       * فيُحسب مرتين في «عليك حتى». */
      const futureOpen = (await tx`
        SELECT id, due_on::text AS due_on FROM payment_occurrence
        WHERE schedule_id = ${scheduleId} AND project_id = ${input.projectId}
          AND status = 'open' AND due_on >= ${input.today}`) as Array<{
        id: string;
        due_on: string;
      }>;
      if (futureOpen.length > 0) {
        const maxDueOn = futureOpen.reduce((max, row) => (row.due_on > max ? row.due_on : max), input.today);
        const newDerived = new Set(scheduleDueDatesThrough(form.firstDueOn, form.repeat, maxDueOn));
        for (const row of futureOpen) {
          if (newDerived.has(row.due_on)) continue;
          await tx`DELETE FROM payment_occurrence WHERE id = ${row.id}`;
        }
      }
    }

    /* PS-9: الدفعات المفتوحة القادمة وحدها — المفتوحة بتاريخ مستقبلي
     * تأخذ المبلغ الجديد؛ المدفوعة والمتخطاة والفات موعدها كما هي. */
    await tx`
      UPDATE payment_occurrence SET amount_minor = ${form.amountFils}
      WHERE schedule_id = ${scheduleId} AND project_id = ${input.projectId}
        AND status = 'open' AND due_on > ${input.today}`;
    return scheduleOf(tx, input.projectId, scheduleId);
  });
}

/** إيقاف موعد (PS-10): stopped_on فقط — لا يحذف ما دُفع ولا ما جُسِّد. */
export async function stopPaymentSchedule(
  sql: postgres.Sql,
  input: { projectId: string; scheduleId: unknown; stoppedOn: string },
): Promise<PaymentScheduleRow> {
  const scheduleId = requireScheduleId(input.scheduleId);
  if (!isValidLocalDate(input.stoppedOn)) throw new OperationRejected("E-AMOUNT");
  const now = new Date().toISOString();
  const updated = await sql`
    UPDATE payment_schedule SET stopped_on = ${input.stoppedOn}, updated_at = ${now}
    WHERE id = ${scheduleId} AND project_id = ${input.projectId}
    RETURNING id`;
  if (updated.length === 0) throw new PaymentScheduleNotFound();
  return scheduleOf(sql, input.projectId, scheduleId);
}

/** تجسيد دفعة إن لم توجد (فتح افتراضي) — الاستدعاء الداخلي للتخطي.
 * إغلاق الدفعة عند الدفع له مساره الخاص داخل معاملة العملية (PS-4 في
 * expense.ts) — الدومين لا يستورد العامل (M1.6). */
async function ensureOccurrenceRow(
  tx: postgres.TransactionSql<Record<string, unknown>>,
  input: { projectId: string; scheduleId: string; dueOn: string; amountFils: number },
): Promise<{ id: string; status: string; amountMinor: number }> {
  const rows = (await tx`
    INSERT INTO payment_occurrence (id, schedule_id, project_id, due_on, amount_minor, status)
    VALUES (${crypto.randomUUID()}, ${input.scheduleId}, ${input.projectId}, ${input.dueOn}, ${input.amountFils}, 'open')
    ON CONFLICT (schedule_id, due_on) DO NOTHING
    RETURNING id, status, amount_minor`) as Array<{ id: string; status: string; amount_minor: number }>;
  if (rows.length > 0) {
    return {
      id: String(rows[0]!.id),
      status: String(rows[0]!.status),
      amountMinor: Number(rows[0]!.amount_minor),
    };
  }
  const existing = (await tx`
    SELECT id, status, amount_minor FROM payment_occurrence
    WHERE schedule_id = ${input.scheduleId} AND due_on = ${input.dueOn}`) as Array<{
    id: string;
    status: string;
    amount_minor: number;
  }>;
  const row = existing[0];
  if (row === undefined) throw new OccurrenceNotOpen();
  return { id: String(row.id), status: String(row.status), amountMinor: Number(row.amount_minor) };
}

/** «لن أدفعه هذه المرة» (PS-8): skipped بلا أثر مالي؛ الشهر التالي يبقى.
 * دفعة مدفوعة لا تُتخطى (E-OCCURRENCE-STATE فاشل مغلق). */
export async function skipPaymentOccurrence(
  sql: postgres.Sql,
  input: { projectId: string; scheduleId: unknown; dueOn: unknown },
): Promise<{ occurrenceId: string; status: "skipped" }> {
  const scheduleId = requireScheduleId(input.scheduleId);
  if (typeof input.dueOn !== "string" || !isValidLocalDate(input.dueOn)) {
    throw new OperationRejected("E-AMOUNT");
  }
  const dueOn: string = input.dueOn;
  const schedule = await scheduleOf(sql, input.projectId, scheduleId);
  const result = await sql.begin(async tx => {
    const occurrence = await ensureOccurrenceRow(tx, {
      projectId: input.projectId,
      scheduleId,
      dueOn,
      amountFils: schedule.amountFils,
    });
    if (occurrence.status !== "open") throw new OccurrenceNotOpen();
    const updated = await tx`
      UPDATE payment_occurrence SET status = 'skipped'
      WHERE id = ${occurrence.id} AND status = 'open'
      RETURNING id`;
    if (updated.length === 0) throw new OccurrenceNotOpen();
    return { occurrenceId: occurrence.id, status: "skipped" as const };
  });
  return result;
}

/** تاريخ استحقاق خط «عليك» (§2.2): تعديل مباشر ليس عملية مالية (R-17) —
 * due_on اختياري (null يمسحه) وعلى خطوط by_me وحدها (قيد CHECK يحرس
 * الاتجاه — محاولة وضعه على خط to_me ترفضها القاعدة فاشلة مغلقة). */
export async function setBalanceLineDueOn(
  sql: postgres.Sql,
  input: { projectId: string; lineId: unknown; dueOn: unknown },
): Promise<{ lineId: string; dueOn: string | null }> {
  if (typeof input.lineId !== "string" || input.lineId.length === 0) {
    throw new OperationRejected("E-AMOUNT");
  }
  let dueOn: string | null = null;
  if (input.dueOn !== null && input.dueOn !== undefined) {
    if (typeof input.dueOn !== "string" || !isValidLocalDate(input.dueOn)) {
      throw new OperationRejected("E-AMOUNT");
    }
    dueOn = input.dueOn;
  }
  const updated = (await sql`
    UPDATE balance_line SET due_on = ${dueOn}
    WHERE id = ${input.lineId} AND project_id = ${input.projectId} AND direction = 'by_me'
    RETURNING id, due_on::text AS due_on`) as Array<{ id: string; due_on: string | null }>;
  const row = updated[0];
  /* خط غريب أو ليس «عليك»: لا فرق عن «لا يوجد» (R-24) — E-AMOUNT العام. */
  if (row === undefined) throw new OperationRejected("E-AMOUNT");
  return { lineId: String(row.id), dueOn: row.due_on === null ? null : String(row.due_on) };
}
