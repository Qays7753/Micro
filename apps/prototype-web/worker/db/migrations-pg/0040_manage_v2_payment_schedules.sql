-- 0040_manage_v2_payment_schedules.sql — أمر منطق «الطلبات» و«مواعيد الدفع»
-- و«راجع فلوسك» 22/12/2026 (الجزء 3 — الأمر §4.1): جدولا «مواعيد الدفع»
-- وحقل تاريخ الاستحقاق على خطوط «عليك».
--
-- payment_schedule (مواصفة المنطق §2.3): بيانات عادية تُعدَّل (R-17 — ليس
-- عملية ولا قيداً؛ PS-2: لا قيد في الدفتر من إضافة موعد أو تعديله أو
-- إيقافه). name إجباري، amount_minor أكبر من صفر، first_due_on إجباري
-- والمستقبل مسموح، repeat في (none, monthly) افتراضياً none، category من
-- R-10 بلا sale_delivery (كنموذج المصروف — يُنتَج بالعملية لا يُدخل)
-- افتراضياً «other» (أخرى)، stopped_on فارغ ما دام نشطاً (PS-10: الإيقاف
-- لا يحذف ما دُفع).
--
-- payment_occurrence (§2.3): الدفعة — due_on والمبلغ والحالة المخزّنة
-- (open/paid/skipped — «قادم/اليوم/فات موعده» تُحسب من التاريخ ولا
-- تُخزَّن §2.4) وoperation_id حين تُدفع (PS-4: الحفظ والإغلاق في معاملة
-- واحدة بمعرّف الطلب نفسه R-25). فريد (schedule_id, due_on): لا تتكرر
-- دفعة شهر واحد. الأيام المستقبلية تُشتق من الموعد (PS-1) وتُجسَّد صفوفها
-- عند التفاعل (دفعت/تخطيت) أو مع إنشاء الموعد (دفعة الأولى) — لا كتابة
-- في القراءات. حقول الجدول كما في الأمر §4.1 حرفياً (بلا طوابع وقت —
-- الأثر المالي مسجَّل في العملية نفسها).
--
-- balance_line.due_on (§2.2): تاريخ استحقاق اختياري لخطوط «عليك» وحدها
-- (قيد CHECK) — الديون المفتوحة ذات due_on تدخل قائمة «مواعيد الدفع»
-- وحدها بلا كتابة ثانية، ورد المستحق للزبون (customer_refund) لا يظهر
-- هنا في هذا الإصدار. التعديل ليس عملية مالية (R-17).
--
-- لا يُطبَّق على أي قاعدة حقيقية هنا: ملف الهجرة يُرفع فقط، وتطبيقه قرار
-- المالك لاحقاً عبر db:migrate (الترحيل الوحيد المسموح بهذا الأمر — تحقق
-- قبل الكتابة أن آخر ملف هو 0039).

CREATE TABLE payment_schedule (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  name TEXT NOT NULL,
  amount_minor BIGINT NOT NULL,
  first_due_on DATE NOT NULL,
  repeat TEXT NOT NULL DEFAULT 'none',
  category TEXT NOT NULL DEFAULT 'other',
  stopped_on DATE,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT manage_v2_payment_schedule_project_fkey FOREIGN KEY (project_id) REFERENCES project (id),
  CONSTRAINT manage_v2_payment_schedule_name_nonempty CHECK (length(btrim(name)) > 0),
  CONSTRAINT manage_v2_payment_schedule_amount_positive CHECK (amount_minor > 0),
  CONSTRAINT manage_v2_payment_schedule_repeat_check CHECK (repeat IN ('none', 'monthly')),
  CONSTRAINT manage_v2_payment_schedule_category_check CHECK (category IN (
    'materials_packaging', 'utilities', 'gas', 'rent', 'transport', 'ads',
    'tools', 'equipment', 'other'))
);
CREATE INDEX idx_manage_v2_payment_schedule_project ON payment_schedule (project_id);

CREATE TABLE payment_occurrence (
  id UUID PRIMARY KEY,
  schedule_id UUID NOT NULL,
  project_id UUID NOT NULL,
  due_on DATE NOT NULL,
  amount_minor BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  operation_id UUID,
  CONSTRAINT manage_v2_payment_occurrence_schedule_fkey FOREIGN KEY (schedule_id) REFERENCES payment_schedule (id),
  CONSTRAINT manage_v2_payment_occurrence_project_fkey FOREIGN KEY (project_id) REFERENCES project (id),
  CONSTRAINT manage_v2_payment_occurrence_operation_fkey FOREIGN KEY (operation_id) REFERENCES operation (id),
  CONSTRAINT manage_v2_payment_occurrence_status_check CHECK (status IN ('open', 'paid', 'skipped')),
  CONSTRAINT manage_v2_payment_occurrence_amount_positive CHECK (amount_minor > 0),
  CONSTRAINT manage_v2_payment_occurrence_schedule_due_unique UNIQUE (schedule_id, due_on)
);
CREATE INDEX idx_manage_v2_payment_occurrence_project ON payment_occurrence (project_id);

ALTER TABLE balance_line ADD COLUMN due_on DATE NULL;
ALTER TABLE balance_line ADD CONSTRAINT manage_v2_balance_line_due_direction_check
  CHECK (due_on IS NULL OR direction = 'by_me');
