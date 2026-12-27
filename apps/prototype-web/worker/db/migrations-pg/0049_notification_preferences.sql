-- د5 (أمر phase3-general — 27/12/2026 — DOC-054): تفضيلات الإشعارات لكل نوع
-- — الطلبات، والمالية، والتوصيل، والسوق — تُخزَّن جميعها وتُطبَّق عند الإرسال
-- من الخادم (attemptWebPush يفحصها قبل قراءة الاشتراكات).
--
-- * المفتاح الأساسي على (identity_id, category) — صف لكل نوع؛ حساب بلا صف
--   = كل شيء مفعّل (الافتراضي الصادق عند إعادة التشغيل).
-- * «التوصيل» لا يُطفأ لمن هو سائق (رفض خادمي برسالة، لا واجهة وحدها).
-- * إشعار أمان الحساب يصل دائماً — لا صف له ولا مفتاح (بلا تصنيف).
-- * التفضيل للحساب لا للجهاز (يظهر نفسه على جهاز ثانٍ) ويُحذف مع حذف
--   الحساب داخل معاملة الحذف الواحدة. إضافة محضة (D-003) بلا حذف شيء.

CREATE TABLE IF NOT EXISTS notification_preference (
  identity_id TEXT NOT NULL REFERENCES network_identity(id),
  category TEXT NOT NULL CHECK (category IN ('orders', 'finance', 'delivery', 'market')),
  push_enabled BOOLEAN NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (identity_id, category)
);
