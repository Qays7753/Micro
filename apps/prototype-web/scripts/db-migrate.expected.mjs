/**
 * بيانات الحالة الكاملة (B) لمخطط public بعد تطبيق هجرات
 * worker/db/migrations-pg كلها (الملفات الـ61 الحالية 0001–0061 كاملة بلا فجوة) بالترتيب —
 * أمر «اسأل مايكرو» — خادم المساعد الذكي (31/12/2026): ترحيل 0060_ask_assistant.sql — عمود consent_version في ask_consent وعمودا العدّاد اليومي في ask_daily_usage، وخمسة جداول (ask_memory وask_improvement_question وask_usage_total وask_call_log وask_settings) بفهارسها وقيودها — إضافة محضة، والقيود أدناه من القاعدة المشتقة فوق الهجرات الحية
 * أمر «أقسام خارج نماذج المال» (2/1/2027): ترحيل 0062_problem_report_number.sql — عمود رقم البلاغ report_no (identity) وفهرس تفرده؛ إضافة محضة، الترقيم 61→62
 * أمر «المكونات المحفوظة» (31/12/2026): ترحيل 0059_saved_components.sql — جدول المكوّنات المحفوظة (معرّف من العميل وname_norm وفهرس فريد جزئي على أسماء الفعّالة وعمودا المشروع والتكلفة)، وثلاثة أعمدة اختيارية في product_component (saved_component_id وquantity_milli وunit_cost_minor) بقيد كلها-أو-لا-شيء ومفتاح أجنبي وفهرس الربط، والترحيل إضافة محضة — تم إرساء القيود أدناه من القاعدة المشتقة فوق الهجرات الحية
 * دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): اكتمال القائمة 0001–0057 — 0054_client_crash_report من هذا الفرع و0055 و0056 و0057 من main (أمر manage-batch-a)
 * نق11 (أمر manage-batch-a 28/12/2026): ترحيل 0055_expense_categories_wages_subscriptions.sql — القيود الثلاثة المعاد تعريفها بأسمائها (أسماء القيود كما هي)
 * أمر «أبلغ عن مشكلة» (30/12/2026): ترحيل 0058_user_problem_report.sql — جدول بلاغات المستخدمين (سطر واحد لكل بلاغ، وقيدا طول النص وشكل القالب والنسخة، وثلاثة فهارس)
 * ح3 (أمر pre-trial-hardening 28/12/2026): ترحيل 0054_client_crash_report.sql — جدول أعطال شاشات العميل (سطر واحد لكل عطل مختلف ومفتاحه المركب الخماسي، وقيدا الرمز والنوع المغلقان، وفهرس آخر مرة)
 * سوق-73 (أمر phase4-final 27/12/2026): ترحيل 0053_market_settings_dedupe.sql — حذف مفاتيح mk_settings الأربعة غير المقروءة (بيانات محضة، الحالة B كما هي)
 * دمج التمويل (أمر المتابعة 27/12/2026): ترحيل 0050_sale_title.sql (عمود عنوان البيع) فوق دمج العموم (0046-0049) وترحيلا السوق (0051 و0052)
 * مصدر تعرّف أداة db:migrate على «قاعدة بلا سجل وكل الهجرات مطبقة» (واقع
 * قاعدة Neon الحالية: هجرات العشرين الأولى مطبقة فيها قبل وجود أداة السجل،
 * و0021_delivery_v2_foundation.sql أساس ديليفري 2أ و0022_delivery_v2_driver.sql
 * سائق ديليفري v2 للجزء 3أ و0023_delivery_v2_booking.sql الدليل والحجز
 * والرد للجزء 3ب و0024_delivery_v2_execution.sql التنفيذ والإغلاق
 * والمال للجزء 3ج و0025_delivery_v2_rating.sql التقييم والسمعة للجزء 3د
 * و0026_delivery_v2_part4a.sql اقتراحات الاتفاق وقرار اعتراض التقييم
 * للجزء 4أ و0027_delivery_v2_removal.sql إزالة القديم للجزء 4ب —
 * إسقاط مخطط v1 الصفري بالكامل بقرار D-003 وإزالة العمود الميت
 * admin_case_id الوحيد من delivery_booking — و0028_delivery_v2_part4c.sql
 * شواهد قبر المشروع الموحد للجزء 4ج (عمودا deleted_at/deleted_by على
 * network_project — إضافة محضة بلا مساس بيانات D-003 — وفهرس التفرد
 * (المالك، الترتيب) يُعاد جزئيًا على النشطة حيث deleted_at IS NULL) — و0036_market_notifications.sql الموجة 6 للسوق (علم «مرة واحدة» لـ S-10 في mk_user_market_state ونوع وثيقة التوثيق في mk_vendor — العمودان الإضافيان اللذان يجيزهما أمر الخطوة 0) — و0037_market_vendor_phone.sql الموجة 7 للسوق (جدول أرقام المورد mk_vendor_phone — الجدول الوحيد الذي يجيزه أمر الخطوة 0 بتصميم MK-28: الرقم بعد التطبيع مع verified_at/verified_by ومفتاح (vendor_id, phone) الفريد) — و0038_market_legacy_drop.sql الموجة 8 للسوق (إسقاط مخطط السوق القديم كاملاً بترتيب المفاتيح الأجنبية الصريح بلا CASCADE: listing_media وmarket_saved_item وmarket_report وmarket_moderation_event وmarket_phone_reveal ثم supplier_listing ثم supplier_profile — أمر wave-8.md الخطوة 4) — و0039_identity_deleted_at.sql أمر ما قبل الإطلاق 4.1 (عمود شاهد قبر الهوية deleted_at على network_identity — إضافة محضة) — و0040_manage_v2_payment_schedules.sql أمر منطق «الطلبات» و«مواعيد الدفع» و«راجع فلوسك» الجزء 3 (جدولا payment_schedule وpayment_occurrence وعمود balance_line.due_on لخطوط by_me وحدها — إضافة محضة بلا مساس بيانات D-003) — و0041_market_contact_hours.sql سوق-5 أمر المرحلة 1-ب (ترحيل بيانات محض: فك ترميز ساعات التواصل المخزنة نص jsonb مرتين متتاليتين لأن بعض الصفوف مرمّلة مرتين — لا جدول ولا عمود ولا فهرس ولا قيد، فالحالة B أدناه كما هي حرفياً) — و0051_category_tile_order.sql سوق-50 أمر باقي السوق (ترتيب البلاطات 3.7: تحديث sort للأقسام الرئيسية — بيانات محضة) — و0052_market_listing_price_changed_at.sql سوق-54 أمر باقي السوق (عمود price_changed_at على mk_listing لوصل «تغيّر السعر» في المحفوظة §13.1 — إضافة محضة) — وعلى
 * طباعة الفرق عند أي حالة أخرى بلا سجل. البيانات مولّدة آليًا فوق
 * PostgreSQL 18 من ملفات الهجرات نفسها، واختبار scripts/db-migrate.test.mjs
 * يعيد اشتقاقها من الملفات الحية في كل تشغيل ويثبت التطابق حرفيًا
 * (الجداول والأعمدة والفهارس وأسماء القيود والمشغّلات)، فأي تعديل لاحق على
 * الهجرات يُفشل الاختبار — لا الأداة بصمت.
 *
 * استقلال المقارنة عن نسخة PostgreSQL (17/18): PostgreSQL 18 يسجّل قيود
 * NOT NULL في pg_constraint (contype ‹n› بأسماء ‹table_column_not_null›
 * آلية) و17 لا يسجّلها — فتُرشّح هذه القيود من المقارنة كلها في snapshot
 * بالأداة، فتكون النتيجة حرفيًا نفسها فوق 17 و18 (مثبت بالاختبار على
 * النسختين معًا).
 */

export const B_TABLES = `
absence_event account_setup ask_call_log ask_consent ask_daily_usage ask_improvement_question ask_memory ask_settings ask_usage_total balance_line box client_crash_report delivery_admin_case delivery_booking delivery_booking_event delivery_driver_event delivery_favorite_driver delivery_flag delivery_project_profile delivery_proposal delivery_rating delivery_route_request driver_evidence driver_invitation driver_profile driver_profile_change driver_route driver_route_price driver_vehicle idempotency identity_suspension ledger_entry ledger_posting manage_migration manage_owner_link manage_v2_idempotency media_object mk_area mk_category mk_city mk_contact_event mk_listing mk_listing_media mk_listing_option mk_listing_property_value mk_listing_tier mk_listing_view mk_listing_view_identity mk_notification mk_property mk_property_value mk_reachability mk_report mk_saved mk_settings mk_user_location mk_user_market_state mk_vendor mk_vendor_phone network_audit_event network_identity network_membership network_notification network_project network_session network_settings notification_preference oauth_flow operation payment_occurrence payment_schedule product product_component project project_export rate_counter reconciliation reconciliation_box sale sale_line saved_component user_problem_report web_push_subscription workspace workspace_member`
  .trim()
  .split(/\s+/);

/** أعمدة كل جدول في الحالة B (سلسلة مفصولة بمسافات، أبجديًا). */
export const B_COLUMNS = {
  absence_event: "complete ended_on id project_id started_on",
  account_setup:
    "area_name city_name identity_id owner_name owner_phone project_name role_browser role_driver role_manage_project role_vendor setup_step updated_at",
  ask_call_log: "called_at duration_ms id model neurons outcome prompt_version task tokens_in tokens_out",
  ask_consent: "consent_version granted_at identity_id revoked_at",
  ask_daily_usage: "identity_id neurons_used question_count understand_count voice_count window_start",
  ask_improvement_question: "created_at handled_at id identity_id question_text",
  ask_memory: "created_at id line_text project_id",
  ask_settings:
    "assistant_enabled daily_neurons_cap id model_explain model_fallback model_understand model_voice updated_at updated_by user_daily_advice user_daily_understand user_daily_voice voice_enabled",
  ask_usage_total: "neurons_reserved neurons_used window_start",
  balance_line: "counterparty_name direction due_on id kind origin_on origin_operation_id project_id sale_id",
  box: "created_at created_on id kind opening_status project_id status",
  client_crash_report: "app_version code error_type first_seen_at last_seen_at location occurrences screen",
  delivery_admin_case:
    "booking_id counted_on created_at id kind note opened_at reason reporter_identity_id reporter_side resolution_note resolved_at resolved_by_identity_id",
  delivery_booking:
    "admin_counted_on admin_note agreed_fare_minor agreement_copy_json apology_reason arrival_end arrival_start auto_close_reminded_at booking_no closed_at closed_kind cod_amount_minor cod_confirmed_at cod_handed_at cod_not_received_reason cod_received_minor cod_recorded_by cod_status created_at delivered_at delivery_day_reminded_at draft_key driver_profile_id driver_responded_at expired_at failed_at failure_reason full_day full_day_price_minor id load_class modified_at need_type no_reply_reminded_at no_show_objected_at no_show_reported_at no_show_settled_at not_completed_reason offered_fare_minor payload_json pickup_at pickup_recorded_at pickup_reminded_at piece_count price_decided_at project_id rating_reminded_at rating_window_until ready_from requester_identity_id returned_at status status_reason updated_at vehicle_type_required weight_band",
  delivery_booking_event: "actor_identity_id actor_kind axis booking_id created_at detail_json event_type id",
  delivery_driver_event:
    "actor_identity_id actor_kind created_at detail_json driver_profile_id event_type id",
  delivery_favorite_driver: "created_at driver_profile_id id project_id",
  delivery_flag: "booking_id created_at driver_profile_id id ignored_at kind project_id reason side",
  delivery_project_profile:
    "booking_consent_at booking_consent_text created_at location_area location_description location_governorate owner_display_name owner_phone project_id updated_at",
  delivery_proposal:
    "answered_at booking_id created_at expires_at from_side id kind proposed_arrival_end proposed_arrival_start proposed_fare_minor proposed_pickup_at status",
  delivery_rating:
    "author_identity_id booking_id created_at driver_profile_id id objection_at objection_note objection_removed objection_resolved_at project_id reason_key stars",
  delivery_route_request: "created_at day_of_week from_governorate id project_id to_governorate",
  driver_evidence:
    "category created_at driver_profile_id expires_at id media_id review_reason reviewed_at reviewed_by status updated_at",
  driver_invitation: "code created_at created_by_identity_id expires_at used_at used_by_identity_id",
  driver_profile:
    "accepting_new consent_micro_at consent_personal_at consent_text created_at driver_no full_day_enabled full_day_price_minor home_area home_governorate id identity_id max_concurrent_bookings national_id_no photo_media_id public_copy_json removed_at review_reason reviewed_at reviewed_by serving_governorates_json status submitted_at suspended_reason updated_at v2_changed_json v2_draft_json v2_fix_steps_json v2_last_submitted_json v2_resubmitted_at v2_submitted_at work_copy_json",
  driver_profile_change: "created_at decided_at decided_by driver_profile_id fields_json id reason status",
  driver_route:
    "created_at days_json driver_profile_id from_governorate id paused_week pickup_time to_governorates_json updated_at",
  driver_route_price:
    "created_at driver_profile_id from_governorate id price_minor to_governorate updated_at",
  driver_vehicle:
    "created_at driver_profile_id id info_json ownership_proof_media_id plate_no status updated_at vehicle_type",
  idempotency: "created_at key request_hash reserved_at response_body response_status",
  identity_suspension: "id identity_id lift_reason lifted_at lifted_by reason suspended_at suspended_by",
  ledger_entry: "created_at effective_on entry_type id operation_id project_id reverses_entry_id",
  ledger_posting: "account category delta_minor entry_id id project_id ref_id rev_kind",
  manage_migration:
    "applied_at applied_by_identity_id content_checksum export_fingerprint export_version family_counts_json rolled_back_at schema_version status total_records workspace_id",
  manage_owner_link: "created_at identity_id nonce proof_hash status updated_at workspace_id",
  manage_v2_idempotency:
    "created_at project_id request_hash request_id reserved_at response_body response_status",
  media_object: "content_hash content_type created_at id owner_identity_id purpose r2_key size_bytes status",
  mk_area: "city_id id name_ar name_latin sort",
  mk_category: "icon id is_active kind name_full name_short parent_id sort",
  mk_city: "id name_ar name_latin sort",
  mk_contact_event: "channel created_at id identity_id listing_id",
  mk_listing:
    "admin_reason area_id availability category_id city_id condition contact_hours contact_phone created_at deleted_at deliver_city_ids delivery_mode description description_norm id kind last_confirmed_at listing_no made_in_jordan min_qty multiplier payment_methods preferred_channel price price_changed_at price_mode price_note published_at rejection_reason revision_copy revision_status serves_city_ids status status_before_suspension subcategory_id title title_norm unit unit_other updated_at vendor_id views_count whatsapp_mode whatsapp_phone" /* سوق-17 أمر market-part1 (26/12/2026): +status_before_suspension (ترحيل 0042). */,
  /* الموجة 3 (سوق Micro): حالة سوق الحساب (نصيحة الأمان — MK-15/0033)،
   * وجدول أحداث التواصل 0032 موحداً على mk_contact_event وحذفاً.
   * الموجة 4 (سوق Micro — محرر 0034): عمود بصمة محتوى الرفع
   * content_hash على media_object لمنع تكرار الإعلان (الكونسبت §8.7)
   * — عمود إضافي قابل للفراغ وحده؛ لا جدول ولا فهرس جديد. */
  mk_listing_media: "kind listing_id media_id sort",
  mk_listing_option: "availability id listing_id min_qty name price sort",
  mk_listing_property_value: "listing_id property_value_id",
  mk_listing_tier: "from_qty id listing_id sort unit_price",
  mk_listing_view: "count day listing_id",
  mk_listing_view_identity:
    "day identity_id listing_id" /* سوق-32 أمر market-part1 (26/12/2026): +الجدول (ترحيل 0045). */,
  mk_notification: "created_at dedupe_key id identity_id kind listing_id params read_at",
  mk_property: "category_id id name sort",
  mk_property_value: "id property_id sort value",
  mk_reachability: "answer day identity_id listing_id reason",
  mk_report:
    "created_at decided_at decided_by decision_note details id listing_id notified_at reason reporter_identity_id source status" /* سوق-20 أمر market-part1 (26/12/2026): +source (ترحيل 0043) — البلاغ الآلي. */,
  mk_saved: "created_at identity_id listing_id price_at_save",
  mk_settings: "key value",
  mk_user_location: "area_id city_id identity_id updated_at",
  mk_user_market_state: "identity_id install_invite_state safety_ack_at",
  mk_vendor:
    "area_id city_id created_at display_name id identity_id removed_at terms_version trust_level updated_at vendor_type verified_doc_type verified_media_id verified_reason verified_status" /* M-15 أمر market-part1 (26/12/2026): +removed_at (ترحيل 0044). */,
  mk_vendor_phone: "created_at phone vendor_id verified_at verified_by",
  network_audit_event: "action actor_identity_id created_at id meta_json object_id object_type result",
  network_identity:
    "created_at deleted_at display_name email email_verified google_sub id last_seen_at photo_media_id picture_url",
  network_membership: "granted_at granted_by identity_id role status",
  network_notification: "created_at id idempotency_key identity_id payload_json read_at target_path type",
  network_project:
    "created_at deleted_at deleted_by delivery_suspended_at delivery_suspended_reason id manage_enabled manage_project_id name ordinal owner_identity_id photo_media_id updated_at",
  network_session: "created_at expires_at id identity_id revoked_at token_hash",
  network_settings: "key updated_at updated_by value_json",
  notification_preference: "category identity_id push_enabled updated_at",
  oauth_flow: "created_at expires_at nonce return_to state_hash",
  operation:
    "amount_minor balance_line_id box_id category corrects_operation_id counterparty_name created_at created_by_account_id delivery_cost_minor effective_on id kind note payload project_id reversed_by_operation_id sale_id status",
  payment_occurrence: "amount_minor due_on id operation_id project_id schedule_id status",
  payment_schedule:
    "amount_minor category created_at first_due_on id name project_id repeat stopped_on updated_at",
  product: "archived created_at id name project_id unit_label unit_price_minor updated_at",
  product_component:
    "cost_minor id name position product_id project_id quantity_milli saved_component_id unit_cost_minor",
  saved_component: "archived cost_minor created_at id name name_norm project_id unit updated_at",
  project: "created_at id name next_order_no owner_account_id",
  project_export: "digest id record_count requested_at requested_by workspace_id",
  rate_counter: "bucket count window_start",
  reconciliation: "context created_at id performed_on project_id",
  reconciliation_box: "box_id counted_minor project_id reconciliation_id recorded_minor",
  sale: "cancelled_on created_at customer_name final_price_minor hidden_from_tracker id note order_no planned_delivery_on planned_duration_minutes planned_time_minutes project_id registered_on title tracked updated_at",
  sale_line:
    "components_snapshot description id position product_id project_id quantity_milli sale_id unit_cost_minor unit_price_minor",
  user_problem_report: "app_version created_at handled_at id identity_id report_no report_text screen",
  web_push_subscription: "created_at endpoint id identity_id keys_json",
  workspace:
    "created_at created_by_identity_id deleted_at deleted_by delivery_enabled display_name id manage_enabled manage_online_only market_enabled updated_at",
  workspace_member: "granted_at granted_by_identity_id identity_id role status workspace_id",
};

/** فهارس الحالة B (176 — أمر «أقسام خارج نماذج المال» 2/1/2027: +1 فهرس تفرد رقم البلاغ idx_user_problem_report_no (ترحيل 0062)؛ الأصل 175 عند 0056 — دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): +1 فهرس التفرد manage_v2_sale_project_order_no_unique (ترحيل 0056 من main) فوق أساس فرعنا (ح3: +2 لمفتاح client_crash_report المركب وفهرس آخر مرة — ترحيل 0054)؛ العدد هنا مطابق للقائمة الفعلية أدناه؛ الأصل 169 عند 0053 — د5 أمر phase3-general (27/12/2026): +1 مفتاح notification_preference_pkey (ترحيل 0049)؛ الأصل 168 عند 0047 — M-12 أمر phase3-general (27/12/2026): +1 مفتاح account_setup_pkey (ترحيل 0047)؛ الأصل 167 عند 0046 — M-06 أمر phase3-general (27/12/2026): +1 مفتاح التفرد uq_network_project_manage_project_id (ترحيل 0046)؛ الأصل 166 عند 0045 — سوق-32 أمر market-part1 (26/12/2026): +1 مفتاح mk_listing_view_identity (ترحيل 0045)؛ الأصل 165 عند 0044. — سوق-20 أمر market-part1 (26/12/2026): +1 فهرس البلاغ الآلي المفتوح الفريد (uq_mk_report_auto_open — ترحيل 0043)؛ الأصل 164 عند 0042. — أمر مواعيد الدفع 0040 (24/12/2026): +3 لجدولي المواعيد — فهارس المشروع للمخططين ومفتاح التفرد (الموعد، due_on)؛ الأصل 161 عند 0039) — الموجة 8: ‎−14 لمخطط السوق القديم المسقوط في 0038 (فهارس الإعلان والمورد والوسائط والاعتدال والكشف)؛ الموجة 7: +1 لمفتاح mk_vendor_phone؛ الموجة 3: ‎−2 لمحذوف 0032 (فهرس المفتاح وفهرس الوقت) و+1 لمفتاح mk_user_market_state) — A = B − الجديدة + المسقطة. */
export const B_INDEXES = `
absence_event_pkey account_setup_pkey ask_call_log_pkey ask_improvement_question_pkey ask_memory_pkey ask_settings_pkey ask_usage_total_pkey idx_ask_call_log_called_at idx_ask_improvement_question_identity idx_ask_improvement_question_list idx_ask_memory_project ask_consent_pkey ask_daily_usage_pkey balance_line_pkey box_pkey client_crash_report_pkey delivery_admin_case_pkey delivery_booking_booking_no_key delivery_booking_event_pkey delivery_booking_pkey delivery_driver_event_pkey delivery_favorite_driver_pkey delivery_flag_pkey delivery_project_profile_pkey delivery_proposal_pkey delivery_rating_booking_id_key delivery_rating_pkey delivery_route_request_pkey driver_evidence_pkey driver_invitation_pkey driver_profile_change_pkey driver_profile_pkey driver_route_pkey driver_route_price_pkey driver_vehicle_pkey idempotency_pkey identity_suspension_pkey idx_audit_object idx_client_crash_report_last_seen idx_delivery_admin_case_booking idx_delivery_admin_case_open idx_delivery_booking_driver idx_delivery_booking_driver_cod idx_delivery_booking_driver_status idx_delivery_booking_event_booking idx_delivery_booking_execution_open idx_delivery_booking_project idx_delivery_booking_project_cod idx_delivery_booking_project_status idx_delivery_booking_rating_open idx_delivery_booking_status_arrival idx_delivery_driver_event_driver idx_delivery_favorite_driver idx_delivery_flag_booking idx_delivery_flag_side_driver idx_delivery_flag_side_project idx_delivery_proposal_booking idx_delivery_rating_driver idx_delivery_rating_project idx_delivery_route_request_recent idx_driver_profile_change_driver idx_driver_profile_change_status idx_driver_profile_identity idx_driver_route_driver idx_driver_route_price_driver idx_driver_vehicle_plate idx_evidence_driver idx_identity_suspension_active idx_identity_suspension_identity idx_manage_migration_workspace idx_manage_owner_identity idx_manage_owner_linked_one idx_manage_v2_balance_line_origin idx_manage_v2_balance_line_party idx_manage_v2_balance_line_sale idx_manage_v2_idempotency_created idx_manage_v2_ledger_entry_operation idx_manage_v2_ledger_entry_project_date idx_manage_v2_ledger_posting_account idx_manage_v2_ledger_posting_entry idx_manage_v2_operation_project_date idx_manage_v2_product_component_product idx_manage_v2_product_component_saved idx_manage_v2_product_component_saved idx_manage_v2_product_project idx_manage_v2_reconciliation_box_box idx_manage_v2_reconciliation_project idx_manage_v2_saved_component_project idx_manage_v2_saved_component_project idx_manage_v2_sale_line_sale idx_manage_v2_sale_project_planned manage_v2_sale_project_order_no_unique idx_media_owner idx_mk_area_city idx_mk_category_parent idx_mk_contact_event_identity idx_mk_contact_event_listing idx_mk_listing_category idx_mk_listing_city_area idx_mk_listing_deliver_cities idx_mk_listing_description_norm idx_mk_listing_payment_methods idx_mk_listing_status_published idx_mk_listing_title_norm idx_mk_listing_vendor idx_mk_notification_identity idx_network_project_owner idx_notification_recipient idx_project_export_workspace idx_session_identity idx_vehicle_driver idx_workspace_member_identity idx_workspace_member_one_owned ledger_entry_pkey ledger_posting_pkey manage_migration_pkey manage_owner_link_pkey manage_v2_box_project_kind_unique manage_v2_idempotency_pkey manage_v2_project_owner_unique manage_v2_saved_component_active_name_unique media_object_pkey media_object_r2_key_key mk_area_pkey mk_category_pkey mk_city_pkey mk_contact_event_pkey mk_listing_media_pkey mk_listing_option_pkey mk_listing_pkey mk_listing_property_value_pkey mk_listing_tier_pkey mk_listing_view_identity_pkey mk_listing_view_pkey mk_notification_pkey mk_property_pkey mk_property_value_pkey mk_reachability_pkey mk_report_pkey uq_mk_report_auto_open mk_saved_pkey mk_settings_pkey mk_user_location_pkey mk_user_market_state_pkey mk_vendor_identity_id_key mk_vendor_phone_pkey mk_vendor_pkey network_audit_event_pkey network_identity_google_sub_key network_identity_pkey network_membership_pkey network_notification_idempotency_key_key network_notification_pkey network_project_pkey network_session_pkey network_session_token_hash_key network_settings_pkey notification_preference_pkey oauth_flow_pkey operation_pkey idx_manage_v2_payment_occurrence_project idx_manage_v2_payment_schedule_project manage_v2_payment_occurrence_schedule_due_unique payment_occurrence_pkey payment_schedule_pkey product_component_pkey product_pkey project_export_pkey project_pkey rate_counter_pkey reconciliation_box_pkey reconciliation_pkey sale_line_pkey sale_pkey saved_component_pkey uq_delivery_booking_draft_key uq_delivery_favorite_pair uq_delivery_proposal_open uq_driver_profile_driver_no uq_driver_route_price_route uq_manage_migration_applied uq_mk_listing_no uq_mk_notification_dedupe uq_mk_report_reporter_listing uq_network_project_manage_project_id uq_network_project_owner_ordinal uq_push_identity_endpoint idx_user_problem_report_handled idx_user_problem_report_identity idx_user_problem_report_list idx_user_problem_report_no user_problem_report_pkey web_push_subscription_pkey workspace_member_pkey workspace_pkey`
  .trim()
  .split(/\s+/);

/** أسماء قيود الحالة B (310 — دمج main (1c4f8e0d) في fix/pre-trial-hardening (30/12/2026): +1 قيد المدة manage_v2_sale_duration_requires_time_check (ترحيل 0057 من main) فوق أساس فرعنا (ح3: +3 لجدول أعطال الشاشات — المفتاح المركب وقيدا الرمز والنوع — ترحيل 0054)؛ العدد هنا مطابق للقائمة الفعلية أدناه؛ الأصل 301 عند 0053 — د5 أمر phase3-general (27/12/2026): +3 لجدول تفضيلات الإشعارات (المفتاح والمفتاح الأجنبي وقيد الأنواع — ترحيل 0049)؛ الأصل 298 عند 0048 — د4 أمر phase3-general (27/12/2026): +2 مفتاحان أجنبيان لصورتي المشروع والشخص photo_media_id (ترحيل 0048)؛ الأصل 296 عند 0047 — M-12 أمر phase3-general (27/12/2026): +7 لجدول account_setup (المفتاح والمفتاح الأجنبي وخطوة الإعداد وخمسة قيود شكل — ترحيل 0047)؛ الأصل 289 عند 0046 — M-06 أمر phase3-general (27/12/2026): +1 قيد network_project_manage_project_fkey (ترحيل 0046)؛ الأصل 288 عند 0045 — سوق-32 أمر market-part1 (26/12/2026): +3 لمفتاح mk_listing_view_identity وفهرسَي مفاتيحه الأجنبية (ترحيل 0045)؛ الأصل 285 عند 0044. — سوق-20 أمر market-part1 (26/12/2026): +1 قيد mk_report_source_check (ترحيل 0043)؛ الأصل 284 عند 0042. — أمر مواعيد الدفع 0040 (24/12/2026): +14 لجدولي المواعيد وقيد اتجاه due_on على خطوط الأرصدة؛ الأصل 270 عند 0039) — الموجة 8: ‎−29 لمخطط السوق القديم المسقوط في 0038؛ الموجة 3: ‎−3 لمحذوف 0032 و+2 لجدول حالة السوق) — A = B − الجديدة + المسقطة. */
export const B_CONSTRAINT_NAMES = `
account_setup_pkey account_setup_identity_id_fkey account_setup_project_name_nonempty account_setup_owner_name_nonempty account_setup_phone_shape account_setup_city_nonempty account_setup_area_nonempty account_setup_setup_step_check client_crash_report_pkey client_crash_report_code_check client_crash_report_error_type_check network_identity_pkey network_identity_google_sub_key network_membership_role_check network_membership_pkey network_membership_identity_id_fkey workspace_pkey workspace_created_by_identity_id_fkey network_notification_pkey workspace_member_role_check workspace_member_status_check workspace_member_pkey workspace_member_workspace_id_fkey workspace_member_identity_id_fkey network_identity_photo_media_id_fkey network_project_photo_media_id_fkey network_session_pkey network_session_token_hash_key network_session_identity_id_fkey oauth_flow_pkey network_settings_pkey notification_preference_pkey notification_preference_identity_id_fkey notification_preference_category_check network_audit_event_pkey network_notification_idempotency_key_key idempotency_pkey rate_counter_pkey media_object_status_check media_object_pkey media_object_r2_key_key media_object_owner_identity_id_fkey driver_profile_pkey driver_profile_identity_id_fkey driver_vehicle_status_check driver_vehicle_pkey driver_vehicle_driver_profile_id_fkey driver_vehicle_ownership_proof_media_id_fkey driver_evidence_category_check driver_evidence_status_check driver_evidence_pkey driver_evidence_driver_profile_id_fkey driver_evidence_media_id_fkey driver_invitation_pkey driver_invitation_created_by_identity_id_fkey manage_owner_link_status_check manage_owner_link_pkey manage_owner_link_workspace_id_fkey manage_owner_link_identity_id_fkey manage_migration_status_check manage_migration_pkey manage_migration_workspace_id_fkey manage_migration_applied_by_identity_id_fkey driver_profile_max_concurrent_bookings_check user_problem_report_pkey user_problem_report_text_length_check user_problem_report_screen_check user_problem_report_app_version_check web_push_subscription_pkey web_push_subscription_identity_id_fkey driver_profile_status_check identity_suspension_pkey identity_suspension_identity_id_fkey identity_suspension_suspended_by_fkey ask_call_log_pkey ask_call_log_task_check ask_consent_pkey ask_consent_identity_id_fkey ask_daily_usage_pkey ask_daily_usage_identity_id_fkey ask_improvement_question_pkey ask_improvement_question_length_check ask_memory_pkey ask_memory_project_fkey ask_memory_text_length_check ask_settings_pkey ask_settings_caps_check ask_settings_single_row_check ask_usage_total_nonneg_check ask_usage_total_pkey project_export_pkey project_export_workspace_id_fkey project_export_requested_by_fkey manage_v2_project_name_nonempty project_pkey manage_v2_project_owner_unique manage_v2_box_kind_check manage_v2_box_status_check manage_v2_box_opening_status_check box_pkey manage_v2_box_project_kind_unique manage_v2_box_project_fkey manage_v2_product_unit_price_nonneg product_pkey manage_v2_product_project_fkey manage_v2_product_component_cost_nonneg product_component_pkey manage_v2_product_component_project_fkey manage_v2_product_component_product_fkey manage_v2_product_component_saved_fkey manage_v2_product_component_saved_trio_check manage_v2_saved_component_cost_nonneg manage_v2_saved_component_project_fkey saved_component_pkey manage_v2_sale_final_price_positive manage_v2_sale_duration_requires_time_check sale_pkey manage_v2_sale_project_fkey manage_v2_operation_kind_check manage_v2_operation_status_check manage_v2_operation_category_check operation_pkey manage_v2_operation_project_fkey manage_v2_sale_line_quantity_positive sale_line_pkey manage_v2_sale_line_project_fkey manage_v2_sale_line_sale_fkey manage_v2_balance_direction_check ledger_entry_pkey manage_v2_ledger_entry_project_fkey manage_v2_ledger_entry_operation_fkey manage_v2_balance_kind_check manage_v2_balance_direction_kind_check manage_v2_balance_counterparty_check balance_line_pkey manage_v2_balance_line_project_fkey manage_v2_balance_line_operation_fkey manage_v2_entry_type_check manage_v2_entry_reversal_q20_check manage_v2_posting_account_check manage_v2_posting_delta_nonzero manage_v2_posting_category_exp_check manage_v2_posting_rev_kind_rev_check manage_v2_posting_ref_id_check ledger_posting_pkey manage_v2_ledger_posting_project_fkey manage_v2_ledger_posting_entry_fkey absence_event_pkey manage_v2_absence_event_project_fkey manage_v2_reconciliation_context_check reconciliation_pkey manage_v2_reconciliation_project_fkey reconciliation_box_pkey manage_v2_reconciliation_box_reconciliation_fkey manage_v2_reconciliation_box_box_fkey manage_v2_reconciliation_box_project_fkey manage_v2_idempotency_pkey manage_v2_idempotency_project_fkey network_project_ordinal_check network_project_name_nonempty network_project_pkey network_project_owner_identity_id_fkey network_project_manage_project_fkey delivery_booking_load_class_check delivery_booking_weight_band_check delivery_booking_piece_count_check delivery_booking_vehicle_type_required_check delivery_booking_status_check delivery_booking_cod_status_check delivery_booking_not_completed_reason_check delivery_booking_pkey delivery_booking_booking_no_key delivery_booking_project_id_fkey delivery_booking_driver_profile_id_fkey delivery_booking_requester_identity_id_fkey delivery_booking_event_actor_kind_check driver_route_price_pkey driver_route_price_driver_profile_id_fkey delivery_booking_event_axis_check delivery_booking_event_pkey delivery_booking_event_booking_id_fkey delivery_booking_event_actor_identity_id_fkey delivery_driver_event_actor_kind_check delivery_driver_event_pkey delivery_driver_event_driver_profile_id_fkey delivery_driver_event_actor_identity_id_fkey driver_profile_photo_media_id_fkey driver_vehicle_vehicle_type_check driver_route_price_direction driver_route_pkey driver_route_driver_profile_id_fkey driver_profile_change_status_check driver_profile_change_pkey driver_profile_change_driver_profile_id_fkey media_object_purpose_check delivery_favorite_driver_pkey delivery_favorite_driver_project_id_fkey delivery_favorite_driver_driver_profile_id_fkey delivery_admin_case_pkey delivery_admin_case_booking_id_fkey delivery_admin_case_reporter_identity_id_fkey delivery_admin_case_resolved_by_identity_id_fkey delivery_route_request_day_of_week_check delivery_route_request_pkey delivery_route_request_project_id_fkey delivery_project_profile_pkey delivery_project_profile_project_id_fkey delivery_booking_need_type_check delivery_booking_cod_recorded_by_check delivery_flag_side_check delivery_booking_closed_kind_check delivery_booking_admin_counted_on_check delivery_admin_case_reporter_side_check delivery_admin_case_counted_on_check delivery_flag_pkey delivery_flag_driver_profile_id_fkey delivery_flag_project_id_fkey delivery_flag_booking_id_fkey delivery_rating_stars_check delivery_rating_reason_key_check delivery_rating_pkey delivery_rating_booking_id_key delivery_rating_booking_id_fkey delivery_rating_project_id_fkey delivery_rating_driver_profile_id_fkey delivery_rating_author_identity_id_fkey delivery_proposal_from_side_check delivery_proposal_kind_check mk_category_pkey delivery_proposal_status_check delivery_proposal_pkey delivery_proposal_booking_id_fkey delivery_admin_case_kind_check mk_city_pkey mk_area_pkey mk_area_city_id_fkey mk_category_kind_check mk_category_parent_id_fkey mk_property_pkey mk_property_category_id_fkey mk_property_value_pkey mk_property_value_property_id_fkey mk_vendor_vendor_type_check mk_vendor_verified_status_check mk_vendor_trust_level_check mk_vendor_pkey mk_vendor_identity_id_key mk_vendor_identity_id_fkey mk_vendor_phone_pkey mk_vendor_phone_vendor_id_fkey mk_vendor_verified_media_id_fkey mk_vendor_city_id_fkey mk_vendor_area_id_fkey mk_user_location_pkey mk_user_location_identity_id_fkey mk_user_location_city_id_fkey mk_user_location_area_id_fkey mk_listing_kind_check mk_listing_price_mode_check mk_listing_condition_check mk_listing_availability_check mk_listing_delivery_mode_check mk_listing_whatsapp_mode_check mk_listing_preferred_channel_check mk_listing_status_check mk_listing_revision_status_check mk_listing_pkey mk_listing_vendor_id_fkey mk_listing_category_id_fkey mk_listing_subcategory_id_fkey mk_listing_city_id_fkey mk_listing_area_id_fkey mk_listing_media_kind_check mk_listing_media_pkey mk_listing_media_listing_id_fkey mk_listing_media_media_id_fkey mk_listing_option_availability_check mk_listing_option_pkey mk_listing_option_listing_id_fkey mk_listing_tier_pkey mk_listing_tier_listing_id_fkey mk_listing_property_value_pkey mk_listing_property_value_listing_id_fkey mk_listing_property_value_property_value_id_fkey mk_contact_event_channel_check mk_contact_event_pkey mk_report_pkey mk_contact_event_identity_id_fkey mk_contact_event_listing_id_fkey mk_listing_view_pkey mk_listing_view_listing_id_fkey mk_saved_pkey mk_saved_identity_id_fkey mk_saved_listing_id_fkey mk_report_reason_check mk_report_status_check mk_report_source_check mk_report_other_requires_details mk_report_reporter_identity_id_fkey mk_report_listing_id_fkey mk_reachability_answer_check mk_reachability_reason_check mk_reachability_no_requires_reason mk_reachability_pkey mk_reachability_identity_id_fkey mk_reachability_listing_id_fkey mk_notification_pkey mk_notification_identity_id_fkey mk_notification_listing_id_fkey mk_settings_pkey mk_user_market_state_pkey mk_user_market_state_identity_id_fkey manage_v2_payment_schedule_project_fkey manage_v2_payment_schedule_name_nonempty manage_v2_payment_schedule_amount_positive manage_v2_payment_schedule_repeat_check manage_v2_payment_schedule_category_check payment_schedule_pkey manage_v2_payment_occurrence_schedule_fkey manage_v2_payment_occurrence_project_fkey manage_v2_payment_occurrence_operation_fkey manage_v2_payment_occurrence_status_check manage_v2_payment_occurrence_amount_positive manage_v2_payment_occurrence_schedule_due_unique payment_occurrence_pkey manage_v2_balance_line_due_direction_check mk_user_market_state_install_invite_state_check mk_vendor_verified_doc_type_check mk_listing_view_identity_pkey mk_listing_view_identity_identity_id_fkey mk_listing_view_identity_listing_id_fkey`
  .trim()
  .split(/\s+/);

/**
 * القيود المُعاد تعريفها: الاسم + قيمة يجب أن تتضمنها صيغته في B — علامات
 * تطبيق 0002 (market_report) و0008/0010 (active وremoved)؛ علامة
 * period_booking غادرت مع جدول delivery_request في 4ب (0027)
 * على القيود المُعاد تعريفها فوق جداول قائمة؛ تُفحص في المقارنة فتظهر
 * هجرةً مطبقة قبل أوانها إذا وُجدت علامة معزولة بلا بقية الحالة.
 */
export const CONSTRAINT_MARKS = [
  /* نق11 (أمر manage-batch-a 28/12/2026): القيود الثلاثة أُعيد تعريفها
   * بترحيل 0055 لإضافة wages وsubscriptions — العلامة قيمة في الصيغة
   * الجديدة وحدها (نمط media_object_purpose_check في د4). */
  ["manage_v2_operation_category_check", "subscriptions"],
  ["manage_v2_posting_category_exp_check", "subscriptions"],
  ["manage_v2_payment_schedule_category_check", "subscriptions"],
  /* الموجة 8 (سوق Micro — أمر wave-8.md الخطوة 4): علامات القيود الثلاث
   * للمخطط القديم (أحداث الاعتدال وحالتي المورد) غادرت مع جداولها
   * المسقطة في 0038. */
  ["driver_profile_status_check", "removed"],
  [
    "media_object_purpose_check",
    "identity_photo",
  ] /* د4 (أمر phase3-general — 27/12/2026): القيد توسّع بغرضَي صورة المشروع والشخص — العلامة آخر قيمة في القيد كما كانت market_vendor_document قبلها. */,
  ["delivery_booking_need_type_check", "full_day"],
  ["delivery_admin_case_kind_check", "rating_objection"],
];

/** المشغّلات الوحيدة المتوقعة: [الاسم، الجدول، tgtype] — 27 = BEFORE ROW UPDATE+DELETE. */
export const EXPECTED_TRIGGERS = [
  ["delivery_booking_event_append_only", "delivery_booking_event", 27],
  ["delivery_driver_event_append_only", "delivery_driver_event", 27],
  ["manage_ledger_entry_append_only", "ledger_entry", 27],
  ["manage_ledger_posting_append_only", "ledger_posting", 27],
];
