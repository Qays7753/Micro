/**
 * بيانات الحالة الكاملة (B) لمخطط public بعد تطبيق هجرات
 * worker/db/migrations-pg كلها (الملفات الـ26 الحالية 0001–0026) بالترتيب —
 * مصدر تعرّف أداة db:migrate على «قاعدة بلا سجل وكل الهجرات مطبقة» (واقع
 * قاعدة Neon الحالية: هجرات العشرين الأولى مطبقة فيها قبل وجود أداة السجل،
 * و0021_delivery_v2_foundation.sql أساس ديليفري 2أ و0022_delivery_v2_driver.sql
 * سائق ديليفري v2 للجزء 3أ و0023_delivery_v2_booking.sql الدليل والحجز
 * والرد للجزء 3ب و0024_delivery_v2_execution.sql التنفيذ والإغلاق
 * والمال للجزء 3ج و0025_delivery_v2_rating.sql التقييم والسمعة للجزء 3د
 * و0026_delivery_v2_part4a.sql اقتراحات الاتفاق وقرار اعتراض التقييم
 * للجزء 4أ) وعلى
 * طباعة الفرق عند أي حالة أخرى بلا سجل. البيانات مولّدة آليًا فوق
 * PostgreSQL 17 من ملفات الهجرات نفسها، واختبار scripts/db-migrate.test.mjs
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
  absence_event ask_consent ask_daily_usage balance_line
  box daily_statement delivery_admin_case delivery_booking delivery_booking_event
  delivery_case delivery_change_proposal delivery_consent_proposal delivery_driver_event
  delivery_event delivery_flag delivery_project_profile delivery_execution delivery_favorite_driver delivery_proposal delivery_quote delivery_rating delivery_request
  delivery_route_request   driver_evidence driver_invitation driver_profile driver_profile_change
  driver_route driver_route_price driver_vehicle idempotency
  identity_suspension ledger_entry ledger_posting listing_media
  manage_migration manage_owner_link manage_v2_idempotency market_moderation_event
  market_phone_reveal market_report market_saved_item media_object
  network_audit_event network_identity network_membership network_notification
  network_project network_session network_settings no_show_report
  oauth_flow operation product product_component
  project project_export rate_counter recipient_data_consent
  reconciliation reconciliation_box sale sale_line
  saved_driver supplier_listing supplier_profile task_rating
  web_push_subscription workspace workspace_member
`
  .trim()
  .split(/\s+/);

/** أعمدة كل جدول في الحالة B (سلسلة مفصولة بمسافات، أبجديًا). */
export const B_COLUMNS = {
  absence_event: "complete ended_on id project_id started_on",
  ask_consent: "granted_at identity_id revoked_at",
  ask_daily_usage: "identity_id neurons_used question_count window_start",
  balance_line: "counterparty_name direction id kind origin_on origin_operation_id project_id sale_id",
  box: "created_at created_on id kind opening_status project_id status",
  daily_statement:
    "confirmed_at created_at difference_note driver_profile_id id items_json requester_identity_id statement_date status supplement_of total_minor",
  delivery_booking:
    "admin_case_id admin_counted_on admin_note agreed_fare_minor agreement_copy_json apology_reason arrival_end arrival_start auto_close_reminded_at booking_no closed_at closed_kind cod_amount_minor cod_confirmed_at cod_handed_at cod_not_received_reason cod_received_minor cod_recorded_by cod_status created_at delivered_at delivery_day_reminded_at draft_key driver_profile_id driver_responded_at expired_at failed_at failure_reason full_day full_day_price_minor id load_class modified_at need_type no_reply_reminded_at no_show_objected_at no_show_reported_at no_show_settled_at not_completed_reason offered_fare_minor payload_json pickup_at pickup_recorded_at pickup_reminded_at piece_count price_decided_at project_id rating_reminded_at rating_window_until ready_from requester_identity_id returned_at status status_reason updated_at vehicle_type_required weight_band",
  delivery_admin_case:
    "booking_id counted_on created_at id kind note opened_at reason reporter_identity_id reporter_side resolution_note resolved_at resolved_by_identity_id",
  delivery_booking_event: "actor_identity_id actor_kind axis booking_id created_at detail_json event_type id",
  delivery_case:
    "closed_at closed_by created_at details id reason reporter_identity_id request_id resolution_note status",
  delivery_change_proposal:
    "changes_json created_at decided_at decided_by_identity_id decision_note id proposed_by_identity_id request_id resulting_agreement_version status updated_at",
  delivery_consent_proposal:
    "applied_execution created_at decided_at decided_by_identity_id decision_note id kind proposed_by_identity_id request_id status terms_json updated_at",
  delivery_driver_event:
    "actor_identity_id actor_kind created_at detail_json driver_profile_id event_type id",
  delivery_project_profile:
    "booking_consent_at booking_consent_text created_at location_area location_description location_governorate owner_display_name owner_phone project_id updated_at",
  delivery_proposal:
    "answered_at booking_id created_at expires_at from_side id kind proposed_arrival_end proposed_arrival_start proposed_fare_minor proposed_pickup_at status",
  delivery_event: "actor_identity_id axis created_at event_type from_value id reason request_id to_value",
  delivery_flag: "booking_id created_at driver_profile_id id ignored_at kind project_id reason side",
  delivery_execution:
    "confirmation_requested_at confirmation_status contact_status execution_status goods_location money_status request_id updated_at",
  delivery_favorite_driver: "created_at driver_profile_id id project_id",
  delivery_rating:
    "author_identity_id booking_id created_at driver_profile_id id objection_at objection_note objection_removed objection_resolved_at project_id reason_key stars",
  delivery_quote:
    "created_at driver_profile_id fare_minor id request_id scope_json superseded_by valid_until",
  delivery_route_request: "created_at day_of_week from_governorate id project_id to_governorate",
  delivery_request:
    "agreement_copy_json agreement_version collection_content collection_minor created_at driver_profile_id id load_class need_type offered_fare_minor payload_json piece_count pricing_mode quote_id requester_identity_id response_deadline_at scheduled_end_at scheduled_start_at status updated_at weight_band workspace_id",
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
  listing_media: "kind listing_id media_id",
  manage_migration:
    "applied_at applied_by_identity_id content_checksum export_fingerprint export_version family_counts_json rolled_back_at schema_version status total_records workspace_id",
  manage_owner_link: "created_at identity_id nonce proof_hash status updated_at workspace_id",
  manage_v2_idempotency:
    "created_at project_id request_hash request_id reserved_at response_body response_status",
  market_moderation_event: "action actor_identity_id created_at id object_id object_type reason",
  market_phone_reveal: "created_at identity_id supplier_profile_id window_start",
  market_report:
    "created_at details id object_id object_type reason reporter_identity_id resolution_note resolved_at resolved_by status",
  market_saved_item: "created_at identity_id listing_id",
  media_object: "content_type created_at id owner_identity_id purpose r2_key size_bytes status",
  network_audit_event: "action actor_identity_id created_at id meta_json object_id object_type result",
  network_identity: "created_at display_name email email_verified google_sub id last_seen_at picture_url",
  network_membership: "granted_at granted_by identity_id role status",
  network_notification: "created_at id idempotency_key identity_id payload_json read_at target_path type",
  network_project:
    "created_at delivery_suspended_at delivery_suspended_reason id manage_enabled name ordinal owner_identity_id updated_at",
  network_session: "created_at expires_at id identity_id revoked_at token_hash",
  network_settings: "key updated_at updated_by value_json",
  no_show_report: "driver_profile_id id reported_at reporter_identity_id request_id scheduled_start_at",
  oauth_flow: "created_at expires_at nonce return_to state_hash",
  operation:
    "amount_minor balance_line_id box_id category corrects_operation_id counterparty_name created_at created_by_account_id delivery_cost_minor effective_on id kind note payload project_id reversed_by_operation_id sale_id status",
  product: "archived created_at id name project_id unit_label unit_price_minor updated_at",
  product_component: "cost_minor id name position product_id project_id",
  project: "created_at id name owner_account_id",
  project_export: "digest id record_count requested_at requested_by workspace_id",
  rate_counter: "bucket count window_start",
  recipient_data_consent:
    "fields_json granted_at granted_by_identity_id policy_version request_id revoked_at",
  reconciliation: "context created_at id performed_on project_id",
  reconciliation_box: "box_id counted_minor project_id reconciliation_id recorded_minor",
  sale: "cancelled_on created_at customer_name final_price_minor hidden_from_tracker id note planned_delivery_on project_id registered_on tracked updated_at",
  sale_line:
    "components_snapshot description id position product_id project_id quantity_milli sale_id unit_cost_minor unit_price_minor",
  saved_driver: "created_at driver_profile_id owner_identity_id",
  supplier_listing:
    "availability_confirmed_at availability_status category contact_channel_json created_at description freshness_state governorate hidden_at id identity_id min_quantity_milli price_basis_json price_micro_jod price_mode public_copy_json published_at quantity_step_milli quantity_unit review_reason reviewed_at reviewed_by revision_status status submitted_at supplier_profile_id title updated_at verification_call_at verification_call_note work_copy_json",
  supplier_profile:
    "activated_at created_at delivery_option id identity_id public_copy_json removed_at review_reason reviewed_at reviewed_by status submitted_at supplier_type terms_accepted_at updated_at work_copy_json workspace_id",
  task_rating: "comment created_at driver_profile_id id rater_identity_id request_id stars status",
  web_push_subscription: "created_at endpoint id identity_id keys_json",
  workspace:
    "created_at created_by_identity_id deleted_at deleted_by delivery_enabled display_name id manage_enabled manage_online_only market_enabled updated_at",
  workspace_member: "granted_at granted_by_identity_id identity_id role status workspace_id",
};

/** فهارس الحالة B (160) — A = B − الجديدة + المسقطة. */
export const B_INDEXES = `
  absence_event_pkey ask_consent_pkey ask_daily_usage_pkey balance_line_pkey box_pkey
  daily_statement_pkey delivery_admin_case_pkey delivery_booking_booking_no_key delivery_booking_event_pkey delivery_booking_pkey delivery_case_pkey
  delivery_change_proposal_pkey delivery_consent_proposal_pkey delivery_driver_event_pkey delivery_event_pkey delivery_execution_pkey
  delivery_favorite_driver_pkey delivery_flag_pkey delivery_rating_pkey delivery_rating_booking_id_key idx_delivery_rating_driver idx_delivery_rating_project delivery_project_profile_pkey delivery_proposal_pkey idx_delivery_proposal_booking uq_delivery_proposal_open delivery_quote_pkey delivery_request_pkey delivery_route_request_pkey driver_evidence_pkey driver_invitation_pkey driver_profile_change_pkey
  driver_profile_pkey driver_route_pkey driver_route_price_pkey driver_vehicle_pkey idempotency_pkey
  identity_suspension_pkey idx_audit_object idx_change_request_status idx_consent_request_status uq_delivery_booking_draft_key idx_delivery_admin_case_booking idx_delivery_admin_case_open idx_delivery_booking_driver idx_delivery_booking_driver_cod idx_delivery_booking_driver_status
  idx_delivery_booking_event_booking idx_delivery_booking_execution_open idx_delivery_booking_project idx_delivery_booking_project_cod idx_delivery_booking_rating_open idx_delivery_booking_project_status idx_delivery_booking_status_arrival idx_delivery_case_reporter idx_delivery_case_request
  idx_delivery_driver_event_driver idx_delivery_event_request idx_delivery_favorite_driver idx_delivery_flag_booking idx_delivery_flag_side_driver idx_delivery_flag_side_project idx_driver_profile_change_driver idx_driver_profile_change_status idx_driver_profile_identity
  idx_driver_route_driver idx_driver_route_price_driver idx_driver_vehicle_plate idx_evidence_driver idx_execution_confirmation_pending
  idx_identity_suspension_active idx_identity_suspension_identity idx_listing_media_media idx_listing_public idx_listing_vendor
  idx_manage_migration_workspace idx_manage_owner_identity idx_manage_owner_linked_one idx_manage_v2_balance_line_origin idx_manage_v2_balance_line_party
  idx_manage_v2_balance_line_sale idx_manage_v2_idempotency_created idx_manage_v2_ledger_entry_operation idx_manage_v2_ledger_entry_project_date idx_manage_v2_ledger_posting_account
  idx_manage_v2_ledger_posting_entry idx_manage_v2_operation_project_date idx_manage_v2_product_component_product idx_manage_v2_product_project idx_manage_v2_reconciliation_box_box
  idx_manage_v2_reconciliation_project idx_manage_v2_sale_line_sale idx_manage_v2_sale_project_planned idx_media_owner idx_moderation_object
  idx_network_project_owner idx_no_show_driver_time idx_notification_recipient idx_phone_reveal_window idx_project_export_workspace
  idx_quote_request idx_rating_driver idx_request_driver idx_request_driver_window idx_request_requester
  idx_request_workspace idx_delivery_route_request_recent idx_session_identity idx_statement_pair_day idx_statement_requester idx_supplier_identity
  idx_supplier_workspace idx_vehicle_driver idx_workspace_member_identity idx_workspace_member_one_owned ledger_entry_pkey
  ledger_posting_pkey listing_media_pkey manage_migration_pkey manage_owner_link_pkey manage_v2_box_project_kind_unique
  manage_v2_idempotency_pkey manage_v2_project_owner_unique market_moderation_event_pkey market_phone_reveal_pkey market_report_pkey
  market_saved_item_pkey media_object_pkey media_object_r2_key_key network_audit_event_pkey network_identity_google_sub_key
  network_identity_pkey network_membership_pkey network_notification_idempotency_key_key network_notification_pkey network_project_pkey
  network_session_pkey network_session_token_hash_key network_settings_pkey no_show_report_pkey no_show_report_request_id_key
  oauth_flow_pkey operation_pkey product_component_pkey product_pkey project_export_pkey
  project_pkey rate_counter_pkey recipient_data_consent_pkey reconciliation_box_pkey reconciliation_pkey
  sale_line_pkey sale_pkey saved_driver_pkey supplier_listing_pkey supplier_profile_pkey
  task_rating_pkey task_rating_request_id_key uq_delivery_favorite_pair uq_driver_profile_driver_no uq_driver_route_price_route uq_manage_migration_applied
  uq_network_project_owner_ordinal uq_push_identity_endpoint uq_statement_pending_pair_day web_push_subscription_pkey workspace_member_pkey
  workspace_pkey
`
  .trim()
  .split(/\s+/);

/** أسماء قيود الحالة B (268) — A = B − الجديدة + المسقطة. */
export const B_CONSTRAINT_NAMES = `
  absence_event_pkey ask_consent_identity_id_fkey ask_consent_pkey ask_daily_usage_identity_id_fkey
  ask_daily_usage_pkey balance_line_pkey box_pkey daily_statement_driver_profile_id_fkey
  daily_statement_pkey daily_statement_requester_identity_id_fkey daily_statement_status_check delivery_admin_case_booking_id_fkey delivery_admin_case_counted_on_check delivery_admin_case_kind_check delivery_admin_case_pkey delivery_admin_case_reporter_identity_id_fkey delivery_admin_case_reporter_side_check delivery_admin_case_resolved_by_identity_id_fkey
  delivery_booking_admin_case_id_fkey delivery_booking_admin_counted_on_check delivery_booking_booking_no_key delivery_booking_closed_kind_check delivery_booking_cod_recorded_by_check delivery_booking_cod_status_check delivery_booking_driver_profile_id_fkey delivery_booking_event_actor_identity_id_fkey
  delivery_booking_event_actor_kind_check delivery_booking_event_axis_check delivery_booking_event_booking_id_fkey delivery_booking_event_pkey
  delivery_booking_load_class_check delivery_booking_need_type_check delivery_booking_not_completed_reason_check delivery_booking_piece_count_check
  delivery_booking_pkey delivery_booking_project_id_fkey delivery_booking_requester_identity_id_fkey delivery_booking_status_check
  delivery_booking_vehicle_type_required_check delivery_booking_weight_band_check delivery_case_pkey delivery_case_reporter_identity_id_fkey
  delivery_case_request_id_fkey delivery_case_status_check delivery_change_proposal_pkey delivery_change_proposal_proposed_by_identity_id_fkey
  delivery_change_proposal_request_id_fkey delivery_change_proposal_status_check delivery_consent_proposal_kind_check delivery_consent_proposal_pkey
  delivery_consent_proposal_proposed_by_identity_id_fkey delivery_consent_proposal_request_id_fkey delivery_consent_proposal_status_check delivery_driver_event_actor_identity_id_fkey
  delivery_driver_event_actor_kind_check delivery_driver_event_driver_profile_id_fkey delivery_driver_event_pkey delivery_event_axis_check
  delivery_event_pkey delivery_event_request_id_fkey delivery_execution_confirmation_status_check delivery_execution_contact_status_check
  delivery_execution_execution_status_check delivery_execution_goods_location_check delivery_execution_money_status_check delivery_execution_pkey
  delivery_execution_request_id_fkey delivery_favorite_driver_driver_profile_id_fkey
  delivery_flag_booking_id_fkey delivery_flag_driver_profile_id_fkey delivery_rating_pkey delivery_rating_booking_id_key delivery_rating_booking_id_fkey delivery_rating_project_id_fkey delivery_rating_driver_profile_id_fkey delivery_rating_author_identity_id_fkey delivery_rating_stars_check delivery_rating_reason_key_check delivery_flag_pkey delivery_flag_project_id_fkey delivery_flag_side_check delivery_favorite_driver_pkey delivery_favorite_driver_project_id_fkey delivery_project_profile_pkey delivery_proposal_booking_id_fkey delivery_proposal_from_side_check delivery_proposal_kind_check delivery_proposal_pkey delivery_proposal_status_check
  delivery_project_profile_project_id_fkey delivery_quote_pkey delivery_quote_request_id_fkey delivery_request_collection_content_check
  delivery_request_driver_profile_id_fkey delivery_request_load_class_check delivery_request_need_type_check delivery_request_piece_count_check
  delivery_request_pkey delivery_request_pricing_mode_check delivery_request_requester_identity_id_fkey delivery_request_status_check
  delivery_request_weight_band_check delivery_request_workspace_id_fkey delivery_route_request_day_of_week_check delivery_route_request_pkey
  delivery_route_request_project_id_fkey driver_evidence_category_check driver_evidence_driver_profile_id_fkey
  driver_evidence_media_id_fkey driver_evidence_pkey driver_evidence_status_check driver_invitation_created_by_identity_id_fkey
  driver_invitation_pkey driver_profile_change_driver_profile_id_fkey driver_profile_change_pkey driver_profile_change_status_check
  driver_profile_identity_id_fkey driver_profile_max_concurrent_bookings_check driver_profile_photo_media_id_fkey driver_profile_pkey
  driver_profile_status_check driver_route_driver_profile_id_fkey driver_route_pkey driver_route_price_direction
  driver_route_price_driver_profile_id_fkey driver_route_price_pkey driver_vehicle_driver_profile_id_fkey driver_vehicle_ownership_proof_media_id_fkey
  driver_vehicle_pkey driver_vehicle_status_check driver_vehicle_vehicle_type_check idempotency_pkey
  identity_suspension_identity_id_fkey identity_suspension_pkey identity_suspension_suspended_by_fkey ledger_entry_pkey
  ledger_posting_pkey listing_media_kind_check listing_media_listing_id_fkey listing_media_media_id_fkey
  listing_media_pkey manage_migration_applied_by_identity_id_fkey manage_migration_pkey manage_migration_status_check
  manage_migration_workspace_id_fkey manage_owner_link_identity_id_fkey manage_owner_link_pkey manage_owner_link_status_check
  manage_owner_link_workspace_id_fkey manage_v2_absence_event_project_fkey manage_v2_balance_counterparty_check manage_v2_balance_direction_check
  manage_v2_balance_direction_kind_check manage_v2_balance_kind_check manage_v2_balance_line_operation_fkey manage_v2_balance_line_project_fkey
  manage_v2_box_kind_check manage_v2_box_opening_status_check manage_v2_box_project_fkey manage_v2_box_project_kind_unique
  manage_v2_box_status_check manage_v2_entry_reversal_q20_check manage_v2_entry_type_check manage_v2_idempotency_pkey
  manage_v2_idempotency_project_fkey manage_v2_ledger_entry_operation_fkey manage_v2_ledger_entry_project_fkey manage_v2_ledger_posting_entry_fkey
  manage_v2_ledger_posting_project_fkey manage_v2_operation_category_check manage_v2_operation_kind_check manage_v2_operation_project_fkey
  manage_v2_operation_status_check manage_v2_posting_account_check manage_v2_posting_category_exp_check manage_v2_posting_delta_nonzero
  manage_v2_posting_ref_id_check manage_v2_posting_rev_kind_rev_check manage_v2_product_component_cost_nonneg manage_v2_product_component_product_fkey
  manage_v2_product_component_project_fkey manage_v2_product_project_fkey manage_v2_product_unit_price_nonneg manage_v2_project_name_nonempty
  manage_v2_project_owner_unique manage_v2_reconciliation_box_box_fkey manage_v2_reconciliation_box_project_fkey manage_v2_reconciliation_box_reconciliation_fkey
  manage_v2_reconciliation_context_check manage_v2_reconciliation_project_fkey manage_v2_sale_final_price_positive manage_v2_sale_line_project_fkey
  manage_v2_sale_line_quantity_positive manage_v2_sale_line_sale_fkey manage_v2_sale_project_fkey market_moderation_event_object_type_check
  market_moderation_event_pkey market_phone_reveal_identity_id_fkey market_phone_reveal_pkey market_phone_reveal_supplier_profile_id_fkey
  market_report_pkey market_report_reporter_identity_id_fkey market_report_status_check market_saved_item_identity_id_fkey
  market_saved_item_listing_id_fkey market_saved_item_pkey media_object_owner_identity_id_fkey media_object_pkey
  media_object_purpose_check media_object_r2_key_key media_object_status_check network_audit_event_pkey
  network_identity_google_sub_key network_identity_pkey network_membership_identity_id_fkey network_membership_pkey
  network_membership_role_check network_notification_idempotency_key_key network_notification_pkey network_project_name_nonempty
  network_project_ordinal_check network_project_owner_identity_id_fkey network_project_pkey network_session_identity_id_fkey
  network_session_pkey network_session_token_hash_key network_settings_pkey no_show_report_driver_profile_id_fkey
  no_show_report_pkey no_show_report_reporter_identity_id_fkey no_show_report_request_id_fkey no_show_report_request_id_key
  oauth_flow_pkey operation_pkey product_component_pkey product_pkey
  project_export_pkey project_export_requested_by_fkey project_export_workspace_id_fkey project_pkey
  rate_counter_pkey recipient_data_consent_granted_by_identity_id_fkey recipient_data_consent_pkey recipient_data_consent_request_id_fkey
  reconciliation_box_pkey reconciliation_pkey sale_line_pkey sale_pkey
  saved_driver_driver_profile_id_fkey saved_driver_owner_identity_id_fkey saved_driver_pkey supplier_listing_availability_status_check
  supplier_listing_freshness_state_check supplier_listing_identity_id_fkey supplier_listing_pkey supplier_listing_price_mode_check
  supplier_listing_revision_status_check supplier_listing_status_check supplier_listing_supplier_profile_id_fkey supplier_profile_delivery_option_check
  supplier_profile_identity_id_fkey supplier_profile_pkey supplier_profile_status_check supplier_profile_supplier_type_check
  supplier_profile_workspace_id_fkey task_rating_driver_profile_id_fkey task_rating_pkey task_rating_rater_identity_id_fkey
  task_rating_request_id_fkey task_rating_request_id_key task_rating_stars_check task_rating_status_check
  web_push_subscription_identity_id_fkey web_push_subscription_pkey workspace_created_by_identity_id_fkey workspace_member_identity_id_fkey
  workspace_member_pkey workspace_member_role_check workspace_member_status_check workspace_member_workspace_id_fkey
  workspace_pkey
`
  .trim()
  .split(/\s+/);

/**
 * القيود المُعاد تعريفها: الاسم + قيمة يجب أن تتضمنها صيغته في B — علامات
 * تطبيق 0002 (market_report) و0008/0010 (active وremoved وperiod_booking)
 * على القيود المُعاد تعريفها فوق جداول قائمة؛ تُفحص في المقارنة فتظهر
 * هجرةً مطبقة قبل أوانها إذا وُجدت علامة معزولة بلا بقية الحالة.
 */
export const CONSTRAINT_MARKS = [
  ["market_moderation_event_object_type_check", "market_report"],
  ["supplier_profile_status_check", "active"],
  ["supplier_profile_status_check", "removed"],
  ["driver_profile_status_check", "removed"],
  ["delivery_request_need_type_check", "period_booking"],
  ["media_object_purpose_check", "driver_photo"],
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
