-- نق12 (أمر المالك 28/12/2026 — manage-batch-a): رقم قصير للطلب.
-- sale.order_no عدد صحيح يقبل NULL وفهرس فريد على (project_id, order_no)
-- (NULLs متعددة مسموحة — التطبيق القديم ما زال يعمل بلا رقم)،
-- وproject.next_order_no يبدأ من 1001. الطلبات الموجودة تُرقّم في كل
-- مشروع حسب created_at ثم id من 1001، والعدّاد يُضبط على ما بعد آخرها.
-- الرقم لا يُعدَّل ولا يُعاد استعماله ولا حد أعلى لعدد خاناته.

ALTER TABLE sale ADD COLUMN order_no INT;
CREATE UNIQUE INDEX manage_v2_sale_project_order_no_unique ON sale (project_id, order_no);
ALTER TABLE project ADD COLUMN next_order_no INT NOT NULL DEFAULT 1001;

WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at, id) AS rn
  FROM sale
)
UPDATE sale s
SET order_no = 1000 + ranked.rn
FROM ranked
WHERE s.id = ranked.id;

UPDATE project p
SET next_order_no = GREATEST(
  1001,
  COALESCE((SELECT MAX(s.order_no) FROM sale s WHERE s.project_id = p.id), 1000) + 1
);
