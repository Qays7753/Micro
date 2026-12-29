-- نق1 (أمر المالك 28/12/2026 — manage-batch-a): وقت الطلب ومدته.
-- عمودان يقبلان NULL على sale: وقت التسليم المخطط بالدقائق من منتصف
-- الليل (0 إلى 1439)، والمدة بالدقائق (أكبر من صفر). وقيد يمنع المدة
-- بلا وقت. الإضافة محضة — الكود القديم ما زال يعمل إن وجدهما فارغين.

ALTER TABLE sale ADD COLUMN planned_time_minutes INT;
ALTER TABLE sale ADD COLUMN planned_duration_minutes INT;

ALTER TABLE sale ADD CONSTRAINT manage_v2_sale_duration_requires_time_check CHECK (
  planned_duration_minutes IS NULL OR (
    planned_time_minutes IS NOT NULL
    AND planned_duration_minutes > 0
    AND planned_time_minutes >= 0
    AND planned_time_minutes <= 1439
  )
);
