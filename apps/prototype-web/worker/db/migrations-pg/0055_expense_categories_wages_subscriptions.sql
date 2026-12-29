-- نق11 (أمر المالك 28/12/2026 — manage-batch-a): نوعان جديدان للمصروف —
-- wages «رواتب وأجور» وsubscriptions «اشتراكات» في قيود الأنواع الثلاثة.
-- باقي شروط كل قيد حرفية كما كانت؛ وsale_delivery تبقى ممنوعة في مواعيد
-- الدفع. لا نقل لأي مصروف قديم ولا تغيير لأسماء الأنواع الحالية.
-- ترتيب القيم هو ترتيب العرض المعتمد (بعد إيجار وقبل تنقّل).

ALTER TABLE operation DROP CONSTRAINT manage_v2_operation_category_check;
ALTER TABLE operation ADD CONSTRAINT manage_v2_operation_category_check CHECK (category IS NULL OR category IN (
  'materials_packaging', 'utilities', 'gas', 'rent', 'wages', 'subscriptions', 'transport', 'ads',
  'tools', 'equipment', 'other', 'sale_delivery'));

ALTER TABLE ledger_posting DROP CONSTRAINT manage_v2_posting_category_exp_check;
ALTER TABLE ledger_posting ADD CONSTRAINT manage_v2_posting_category_exp_check CHECK (
  (account = 'EXP' AND category IS NOT NULL AND category IN (
    'materials_packaging', 'utilities', 'gas', 'rent', 'wages', 'subscriptions', 'transport', 'ads',
    'tools', 'equipment', 'other', 'sale_delivery'))
  OR (account <> 'EXP' AND category IS NULL));

ALTER TABLE payment_schedule DROP CONSTRAINT manage_v2_payment_schedule_category_check;
ALTER TABLE payment_schedule ADD CONSTRAINT manage_v2_payment_schedule_category_check CHECK (category IN (
  'materials_packaging', 'utilities', 'gas', 'rent', 'wages', 'subscriptions', 'transport', 'ads',
  'tools', 'equipment', 'other'));
