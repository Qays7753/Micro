-- د4 (أمر phase3-general — 27/12/2026 — DOC-054): صورة للمشروع وصورة منفصلة
-- للشخص — كلاهما اختياري، بنظام رفع الصور القائم وسياسة الصور نفسها.
--
-- عمودان قابلان للفراغ (نمط driver_profile.photo_media_id نفسه في 0022):
--   * network_project.photo_media_id  — صورة المشروع (يقرأها صاحبها وحده
--     الآن؛ عرضها لغيره يأتي مع ديليفري 6.2).
--   * network_identity.photo_media_id  — الصورة الشخصية (صاحبها وحده).
-- الأغراض الجديدة project_photo / identity_photo في MediaPurpose والرفع
-- بصور خاصة محضة — القراءة للمالك حصراً (نمط readMedia القائم).
-- الاستبدال/الحذف يحذف ملف القديمة، وحذف الحساب يحذف الصورتين داخل معاملة
-- الحذف الواحدة. صورة السائق driver_photo نظام قائم منفصل بمراجعة الإدارة
-- — لا تُمس. لا حذف لأي صف أو جدول قائم — إضافة محضة (D-003).

ALTER TABLE network_project ADD COLUMN photo_media_id TEXT REFERENCES media_object(id);

ALTER TABLE network_identity ADD COLUMN photo_media_id TEXT REFERENCES media_object(id);

-- توسيع قائمة أغراض الوسائط (إضافة محضة — نمط 0022/0036 نفسه): الغرضان
-- الجديدان project_photo وidentity_photo في قيد media_object_purpose_check.
ALTER TABLE media_object DROP CONSTRAINT IF EXISTS media_object_purpose_check;
ALTER TABLE media_object ADD CONSTRAINT media_object_purpose_check
  CHECK (purpose IN ('market_listing_media', 'driver_evidence', 'driver_vehicle_proof', 'driver_photo', 'market_vendor_document', 'project_photo', 'identity_photo'));
