/**
 * الحالة النهائية المتوقعة (B) لمخطط public بعد تطبيق هجرات
 * worker/db/migrations-pg كلها بالترتيب — والحالة A (0001 + 0018 + 0019
 * فقط) والحالة A2 (0001 + 0002 + 0018 + 0019 — واقع قاعدة Neon الحالي
 * بعد أن طبّق Manus 0002 يدويًا) مشتقتان منها أدناه بالخصم. البيانات
 * مولّدة آليًا فوق PostgreSQL 17 من ملفات الهجرات نفسها، واختبار
 * scripts/db-repair-neon.test.mjs يعيد اشتقاقها من الملفات الحية في كل
 * تشغيل ويثبت التطابق حرفيًا (الجداول والأعمدة والفهارس وأسماء القيود
 * والمشغّلات)، فأي تعديل لاحق على الهجرات يُفشل الاختبار — لا السكربت بصمت.
 *
 * استقلال المقارنة عن نسخة PostgreSQL (17/18): PostgreSQL 18 يسجّل قيود
 * NOT NULL في pg_constraint (contype ‹n› بأسماء ‹table_column_not_null›
 * آلية) و17 لا يسجّلها — فتُرشّح هذه القيود من المقارنة كلها في snapshot
 * بالسكربت، فتكون النتيجة حرفيًا نفسها فوق 17 و18 (مثبت بالاختبار على
 * النسختين معًا، ولا فرق كتالوج آخر بينهما في كل ما يُستقصى هنا).
 */

export const ALREADY_APPLIED = [
  "0001_init.sql",
  "0018_manage_v2_schema.sql",
  "0019_manage_v2_idempotency.sql",
];

/** الملفات التي يطبّقها سكربت الإصلاح للحالة A بهذا الترتيب حرفيًا (كل واحد بمعاملة). */
export const PENDING_FILES = `
  0002_report_moderation.sql 0003_manage_online_foundation.sql
  0004_manage_records.sql 0005_manage_migration.sql
  0006_manage_online_only.sql 0007_explicit_project_context.sql
  0008_market_wave2.sql 0009_delivery_case.sql
  0010_delivery_product.sql 0011_manage_migration_unique.sql
  0012_role_removal.sql 0013_admin_panel.sql
  0014_role_readd.sql 0015_suspension_lift.sql
  0016_ask_governance.sql 0017_project_lifecycle.sql
  0020_drop_manage_record.sql
`
  .trim()
  .split(/\s+/);

/**
 * ملفات الحالة A2 (0001 + 0002 + 0018 + 0019): نفس القائمة بلا 0002 —
 * 0002 مطبّق فيها بالفعل فلا يُعاد تطبيقه أبدًا (هو إعادة تعريف قيد واحد).
 */
export const PENDING_FILES_A2 = PENDING_FILES.filter(file => file !== "0002_report_moderation.sql");

/** جداول الحالة B (56) — A = B − الجداول الـ 11 الجديدة. */
export const B_TABLES = `
  absence_event ask_consent ask_daily_usage balance_line box daily_statement delivery_case delivery_change_proposal
  delivery_consent_proposal delivery_event delivery_execution delivery_quote delivery_request driver_evidence driver_invitation driver_profile
  driver_vehicle idempotency identity_suspension ledger_entry ledger_posting listing_media manage_migration manage_owner_link
  manage_v2_idempotency market_moderation_event market_phone_reveal market_report market_saved_item media_object network_audit_event network_identity
  network_membership network_notification network_session network_settings no_show_report oauth_flow operation product
  product_component project project_export rate_counter recipient_data_consent reconciliation reconciliation_box sale
  sale_line saved_driver supplier_listing supplier_profile task_rating web_push_subscription workspace workspace_member
`
  .trim()
  .split(/\s+/);

/** الجداول الـ 11 التي تنشئها الملفات المعلّقة (0002–0017 + 0020 صافيًا). */
export const NEW_TABLES = `
  ask_consent ask_daily_usage delivery_case identity_suspension manage_migration manage_owner_link
  market_phone_reveal no_show_report project_export recipient_data_consent web_push_subscription
`
  .trim()
  .split(/\s+/);

/** الأعمدة الـ 19 التي تضيفها الملفات المعلّقة على جداول قائمة بالفعل. */
export const ALTER_ADDED_COLUMNS = {
  delivery_request: ["load_class", "piece_count", "scheduled_end_at", "scheduled_start_at", "weight_band"],
  driver_profile: ["max_concurrent_bookings", "removed_at"],
  idempotency: ["reserved_at"],
  supplier_listing: ["verification_call_at", "verification_call_note"],
  supplier_profile: ["activated_at", "delivery_option", "removed_at", "supplier_type", "terms_accepted_at"],
  workspace: ["deleted_at", "deleted_by", "manage_enabled", "manage_online_only"],
};

/** أعمدة كل جدول في الحالة B (سلسلة مفصولة بمسافات، أبجديًا). */
export const B_COLUMNS = {
  absence_event: "complete ended_on id project_id started_on",
  ask_consent: "granted_at identity_id revoked_at",
  ask_daily_usage: "identity_id neurons_used question_count window_start",
  balance_line: "counterparty_name direction id kind origin_on origin_operation_id project_id sale_id",
  box: "created_at created_on id kind opening_status project_id status",
  daily_statement:
    "confirmed_at created_at difference_note driver_profile_id id items_json requester_identity_id statement_date status supplement_of total_minor",
  delivery_case:
    "closed_at closed_by created_at details id reason reporter_identity_id request_id resolution_note status",
  delivery_change_proposal:
    "changes_json created_at decided_at decided_by_identity_id decision_note id proposed_by_identity_id request_id resulting_agreement_version status updated_at",
  delivery_consent_proposal:
    "applied_execution created_at decided_at decided_by_identity_id decision_note id kind proposed_by_identity_id request_id status terms_json updated_at",
  delivery_event: "actor_identity_id axis created_at event_type from_value id reason request_id to_value",
  delivery_execution:
    "confirmation_requested_at confirmation_status contact_status execution_status goods_location money_status request_id updated_at",
  delivery_quote:
    "created_at driver_profile_id fare_minor id request_id scope_json superseded_by valid_until",
  delivery_request:
    "agreement_copy_json agreement_version collection_content collection_minor created_at driver_profile_id id load_class need_type offered_fare_minor payload_json piece_count pricing_mode quote_id requester_identity_id response_deadline_at scheduled_end_at scheduled_start_at status updated_at weight_band workspace_id",
  driver_evidence:
    "category created_at driver_profile_id expires_at id media_id review_reason reviewed_at reviewed_by status updated_at",
  driver_invitation: "code created_at created_by_identity_id expires_at used_at used_by_identity_id",
  driver_profile:
    "accepting_new created_at id identity_id max_concurrent_bookings public_copy_json removed_at review_reason reviewed_at reviewed_by status submitted_at updated_at work_copy_json",
  driver_vehicle: "created_at driver_profile_id id info_json ownership_proof_media_id status updated_at",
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

/** فهارس الحالة B (119) — A = B − الجديدة + المسقطة. */
export const B_INDEXES = `
  absence_event_pkey ask_consent_pkey ask_daily_usage_pkey balance_line_pkey box_pkey daily_statement_pkey delivery_case_pkey delivery_change_proposal_pkey
  delivery_consent_proposal_pkey delivery_event_pkey delivery_execution_pkey delivery_quote_pkey delivery_request_pkey driver_evidence_pkey driver_invitation_pkey driver_profile_pkey
  driver_vehicle_pkey idempotency_pkey identity_suspension_pkey idx_audit_object idx_change_request_status idx_consent_request_status idx_delivery_case_reporter idx_delivery_case_request
  idx_delivery_event_request idx_driver_profile_identity idx_evidence_driver idx_execution_confirmation_pending idx_identity_suspension_active idx_identity_suspension_identity idx_listing_media_media idx_listing_public
  idx_listing_vendor idx_manage_migration_workspace idx_manage_owner_identity idx_manage_owner_linked_one idx_manage_v2_balance_line_origin idx_manage_v2_balance_line_party idx_manage_v2_balance_line_sale idx_manage_v2_idempotency_created
  idx_manage_v2_ledger_entry_operation idx_manage_v2_ledger_entry_project_date idx_manage_v2_ledger_posting_account idx_manage_v2_ledger_posting_entry idx_manage_v2_operation_project_date idx_manage_v2_product_component_product idx_manage_v2_product_project idx_manage_v2_reconciliation_box_box
  idx_manage_v2_reconciliation_project idx_manage_v2_sale_line_sale idx_manage_v2_sale_project_planned idx_media_owner idx_moderation_object idx_no_show_driver_time idx_notification_recipient idx_phone_reveal_window
  idx_project_export_workspace idx_quote_request idx_rating_driver idx_request_driver idx_request_driver_window idx_request_requester idx_request_workspace idx_session_identity
  idx_statement_pair_day idx_statement_requester idx_supplier_identity idx_supplier_workspace idx_vehicle_driver idx_workspace_member_identity idx_workspace_member_one_owned ledger_entry_pkey
  ledger_posting_pkey listing_media_pkey manage_migration_pkey manage_owner_link_pkey manage_v2_box_project_kind_unique manage_v2_idempotency_pkey manage_v2_project_owner_unique market_moderation_event_pkey
  market_phone_reveal_pkey market_report_pkey market_saved_item_pkey media_object_pkey media_object_r2_key_key network_audit_event_pkey network_identity_google_sub_key network_identity_pkey
  network_membership_pkey network_notification_idempotency_key_key network_notification_pkey network_session_pkey network_session_token_hash_key network_settings_pkey no_show_report_pkey no_show_report_request_id_key
  oauth_flow_pkey operation_pkey product_component_pkey product_pkey project_export_pkey project_pkey rate_counter_pkey recipient_data_consent_pkey
  reconciliation_box_pkey reconciliation_pkey sale_line_pkey sale_pkey saved_driver_pkey supplier_listing_pkey supplier_profile_pkey task_rating_pkey
  task_rating_request_id_key uq_manage_migration_applied uq_push_identity_endpoint uq_statement_pending_pair_day web_push_subscription_pkey workspace_member_pkey workspace_pkey
`
  .trim()
  .split(/\s+/);

/** الفهارس الجديدة في B (28). */
export const NEW_INDEXES = `
  ask_consent_pkey ask_daily_usage_pkey delivery_case_pkey identity_suspension_pkey idx_delivery_case_reporter idx_delivery_case_request idx_driver_profile_identity
  idx_identity_suspension_active idx_identity_suspension_identity idx_manage_migration_workspace idx_manage_owner_identity idx_manage_owner_linked_one idx_no_show_driver_time idx_phone_reveal_window
  idx_project_export_workspace idx_request_driver_window idx_workspace_member_one_owned manage_migration_pkey manage_owner_link_pkey market_phone_reveal_pkey no_show_report_pkey
  no_show_report_request_id_key project_export_pkey recipient_data_consent_pkey uq_manage_migration_applied uq_push_identity_endpoint uq_statement_pending_pair_day web_push_subscription_pkey
`
  .trim()
  .split(/\s+/);

/** فهارس موجودة في A وأسقطتها الهجرات المعلّقة (0014). */
export const DROPPED_INDEXES = ["driver_profile_identity_id_key"];

/** أسماء قيود الحالة B (208) — A = B − الجديدة + المسقطة. */
export const B_CONSTRAINT_NAMES = `
  absence_event_pkey ask_consent_identity_id_fkey ask_consent_pkey ask_daily_usage_identity_id_fkey ask_daily_usage_pkey balance_line_pkey box_pkey daily_statement_driver_profile_id_fkey
  daily_statement_pkey daily_statement_requester_identity_id_fkey daily_statement_status_check delivery_case_pkey delivery_case_reporter_identity_id_fkey delivery_case_request_id_fkey delivery_case_status_check delivery_change_proposal_pkey
  delivery_change_proposal_proposed_by_identity_id_fkey delivery_change_proposal_request_id_fkey delivery_change_proposal_status_check delivery_consent_proposal_kind_check delivery_consent_proposal_pkey delivery_consent_proposal_proposed_by_identity_id_fkey delivery_consent_proposal_request_id_fkey delivery_consent_proposal_status_check
  delivery_event_axis_check delivery_event_pkey delivery_event_request_id_fkey delivery_execution_confirmation_status_check delivery_execution_contact_status_check delivery_execution_execution_status_check delivery_execution_goods_location_check delivery_execution_money_status_check
  delivery_execution_pkey delivery_execution_request_id_fkey delivery_quote_pkey delivery_quote_request_id_fkey delivery_request_collection_content_check delivery_request_driver_profile_id_fkey delivery_request_load_class_check delivery_request_need_type_check
  delivery_request_piece_count_check delivery_request_pkey delivery_request_pricing_mode_check delivery_request_requester_identity_id_fkey delivery_request_status_check delivery_request_weight_band_check delivery_request_workspace_id_fkey driver_evidence_category_check
  driver_evidence_driver_profile_id_fkey driver_evidence_media_id_fkey driver_evidence_pkey driver_evidence_status_check driver_invitation_created_by_identity_id_fkey driver_invitation_pkey driver_profile_identity_id_fkey driver_profile_max_concurrent_bookings_check
  driver_profile_pkey driver_profile_status_check driver_vehicle_driver_profile_id_fkey driver_vehicle_ownership_proof_media_id_fkey driver_vehicle_pkey driver_vehicle_status_check idempotency_pkey identity_suspension_identity_id_fkey
  identity_suspension_pkey identity_suspension_suspended_by_fkey ledger_entry_pkey ledger_posting_pkey listing_media_kind_check listing_media_listing_id_fkey listing_media_media_id_fkey listing_media_pkey
  manage_migration_applied_by_identity_id_fkey manage_migration_pkey manage_migration_status_check manage_migration_workspace_id_fkey manage_owner_link_identity_id_fkey manage_owner_link_pkey manage_owner_link_status_check manage_owner_link_workspace_id_fkey
  manage_v2_absence_event_project_fkey manage_v2_balance_counterparty_check manage_v2_balance_direction_check manage_v2_balance_direction_kind_check manage_v2_balance_kind_check manage_v2_balance_line_operation_fkey manage_v2_balance_line_project_fkey manage_v2_box_kind_check
  manage_v2_box_opening_status_check manage_v2_box_project_fkey manage_v2_box_project_kind_unique manage_v2_box_status_check manage_v2_entry_reversal_q20_check manage_v2_entry_type_check manage_v2_idempotency_pkey manage_v2_idempotency_project_fkey
  manage_v2_ledger_entry_operation_fkey manage_v2_ledger_entry_project_fkey manage_v2_ledger_posting_entry_fkey manage_v2_ledger_posting_project_fkey manage_v2_operation_category_check manage_v2_operation_kind_check manage_v2_operation_project_fkey manage_v2_operation_status_check
  manage_v2_posting_account_check manage_v2_posting_category_exp_check manage_v2_posting_delta_nonzero manage_v2_posting_ref_id_check manage_v2_posting_rev_kind_rev_check manage_v2_product_component_cost_nonneg manage_v2_product_component_product_fkey manage_v2_product_component_project_fkey
  manage_v2_product_project_fkey manage_v2_product_unit_price_nonneg manage_v2_project_name_nonempty manage_v2_project_owner_unique manage_v2_reconciliation_box_box_fkey manage_v2_reconciliation_box_project_fkey manage_v2_reconciliation_box_reconciliation_fkey manage_v2_reconciliation_context_check
  manage_v2_reconciliation_project_fkey manage_v2_sale_final_price_positive manage_v2_sale_line_project_fkey manage_v2_sale_line_quantity_positive manage_v2_sale_line_sale_fkey manage_v2_sale_project_fkey market_moderation_event_object_type_check market_moderation_event_pkey
  market_phone_reveal_identity_id_fkey market_phone_reveal_pkey market_phone_reveal_supplier_profile_id_fkey market_report_pkey market_report_reporter_identity_id_fkey market_report_status_check market_saved_item_identity_id_fkey market_saved_item_listing_id_fkey
  market_saved_item_pkey media_object_owner_identity_id_fkey media_object_pkey media_object_purpose_check media_object_r2_key_key media_object_status_check network_audit_event_pkey network_identity_google_sub_key
  network_identity_pkey network_membership_identity_id_fkey network_membership_pkey network_membership_role_check network_notification_idempotency_key_key network_notification_pkey network_session_identity_id_fkey network_session_pkey
  network_session_token_hash_key network_settings_pkey no_show_report_driver_profile_id_fkey no_show_report_pkey no_show_report_reporter_identity_id_fkey no_show_report_request_id_fkey no_show_report_request_id_key oauth_flow_pkey
  operation_pkey product_component_pkey product_pkey project_export_pkey project_export_requested_by_fkey project_export_workspace_id_fkey project_pkey rate_counter_pkey
  recipient_data_consent_granted_by_identity_id_fkey recipient_data_consent_pkey recipient_data_consent_request_id_fkey reconciliation_box_pkey reconciliation_pkey sale_line_pkey sale_pkey saved_driver_driver_profile_id_fkey
  saved_driver_owner_identity_id_fkey saved_driver_pkey supplier_listing_availability_status_check supplier_listing_freshness_state_check supplier_listing_identity_id_fkey supplier_listing_pkey supplier_listing_price_mode_check supplier_listing_revision_status_check
  supplier_listing_status_check supplier_listing_supplier_profile_id_fkey supplier_profile_delivery_option_check supplier_profile_identity_id_fkey supplier_profile_pkey supplier_profile_status_check supplier_profile_supplier_type_check supplier_profile_workspace_id_fkey
  task_rating_driver_profile_id_fkey task_rating_pkey task_rating_rater_identity_id_fkey task_rating_request_id_fkey task_rating_request_id_key task_rating_stars_check task_rating_status_check web_push_subscription_identity_id_fkey
  web_push_subscription_pkey workspace_created_by_identity_id_fkey workspace_member_identity_id_fkey workspace_member_pkey workspace_member_role_check workspace_member_status_check workspace_member_workspace_id_fkey workspace_pkey
`
  .trim()
  .split(/\s+/);

/** قيود جديدة في B (على الجداول الجديدة + أعمدة 0010/0008). */
export const NEW_CONSTRAINT_NAMES = `
  ask_consent_identity_id_fkey ask_consent_pkey ask_daily_usage_identity_id_fkey ask_daily_usage_pkey delivery_case_pkey
  delivery_case_reporter_identity_id_fkey delivery_case_request_id_fkey delivery_case_status_check delivery_request_load_class_check delivery_request_piece_count_check
  delivery_request_weight_band_check driver_profile_max_concurrent_bookings_check identity_suspension_identity_id_fkey identity_suspension_pkey identity_suspension_suspended_by_fkey
  manage_migration_applied_by_identity_id_fkey manage_migration_pkey manage_migration_status_check manage_migration_workspace_id_fkey manage_owner_link_identity_id_fkey
  manage_owner_link_pkey manage_owner_link_status_check manage_owner_link_workspace_id_fkey market_phone_reveal_identity_id_fkey market_phone_reveal_pkey
  market_phone_reveal_supplier_profile_id_fkey no_show_report_driver_profile_id_fkey no_show_report_pkey no_show_report_reporter_identity_id_fkey no_show_report_request_id_fkey
  no_show_report_request_id_key project_export_pkey project_export_requested_by_fkey project_export_workspace_id_fkey recipient_data_consent_granted_by_identity_id_fkey
  recipient_data_consent_pkey recipient_data_consent_request_id_fkey supplier_profile_delivery_option_check supplier_profile_supplier_type_check web_push_subscription_identity_id_fkey
  web_push_subscription_pkey
`
  .trim()
  .split(/\s+/);

/** قيد موجود في A وأسقطته الهجرات المعلّقة (0014: UNIQUE(identity_id)). */
export const DROPPED_CONSTRAINT_NAMES = ["driver_profile_identity_id_key"];

/**
 * القيود المُعاد تعريفها: الاسم + قيمة يجب أن تتضمنها صيغته في B (وغائبة في
 * A). العلامة الوحيدة التي يضيفها 0002 وحده هي الأولى — وهي ما يميّز A2 عن
 * A؛ والعلامات الأربع الباقية كلها من 0008/0010/0012 (بعد A2).
 */
export const CONSTRAINT_MARKS = [
  ["market_moderation_event_object_type_check", "market_report"],
  ["supplier_profile_status_check", "active"],
  ["supplier_profile_status_check", "removed"],
  ["driver_profile_status_check", "removed"],
  ["delivery_request_need_type_check", "period_booking"],
];

/** علامة 0002 وحده — العلامة الوحيدة المتوقعة في الحالة A2 (كل ما عداهم من 0008+). */
export const MARK_0002 = CONSTRAINT_MARKS[0];

/** المشغّلات الوحيدة في الحالتين A وB: [الاسم، الجدول، tgtype] — 27 = BEFORE ROW UPDATE+DELETE. */
export const EXPECTED_TRIGGERS = [
  ["manage_ledger_entry_append_only", "ledger_entry", 27],
  ["manage_ledger_posting_append_only", "ledger_posting", 27],
];

/* ── الحالة A مشتقة من B بالخصم (لا نسخ ثانٍ للبيانات) ───────────────── */

export const A_TABLES = B_TABLES.filter(t => !NEW_TABLES.includes(t));

export const A_COLUMNS = Object.fromEntries(
  A_TABLES.map(t => [
    t,
    (B_COLUMNS[t] ?? "")
      .split(" ")
      .filter(c => !(ALTER_ADDED_COLUMNS[t] ?? []).includes(c))
      .join(" "),
  ]),
);

export const A_INDEXES = [...B_INDEXES.filter(i => !NEW_INDEXES.includes(i)), ...DROPPED_INDEXES];

export const A_CONSTRAINT_NAMES = [
  ...B_CONSTRAINT_NAMES.filter(c => !NEW_CONSTRAINT_NAMES.includes(c)),
  ...DROPPED_CONSTRAINT_NAMES,
];
