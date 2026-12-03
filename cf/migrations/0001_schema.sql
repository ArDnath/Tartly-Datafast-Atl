-- ---------------------------------------------------------------------------
-- GENERATED FILE - do not edit by hand.
--
-- Baseline schema for the Cloudflare D1 database. Generated from
-- prisma/schema.d1.prisma by scripts/build-d1-migration.mjs, so the tables the
-- Prisma D1 client queries and the tables D1 actually has cannot drift apart.
--
-- Prisma is configured with relationMode = "prisma", so there are no FOREIGN
-- KEY clauses: referential integrity is emulated by the client. D1 does not
-- enforce foreign keys by default either, so this is not a behaviour change.
--
-- Timestamps are ISO-8601 TEXT (the format Prisma's D1 adapter reads and
-- writes), never epoch integers. The default is rewritten to
--   strftime('%Y-%m-%dT%H:%M:%f+00:00','now')
-- so a database-defaulted value and an application-written
-- Date#toISOString() value are byte-identical in shape and sort correctly as
-- text.
--
-- This file is the baseline for a database that has never been deployed. Any
-- later change to prisma/schema.d1.prisma must be a NEW migration file, not an
-- edit here.
-- ---------------------------------------------------------------------------

-- CreateTable
CREATE TABLE "oss_installation_identity" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "installation_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "workspace" (
    "workspace_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logo_url" TEXT,
    "owner_id" TEXT NOT NULL,
    "plan_id" TEXT,
    "subscription_status" TEXT NOT NULL DEFAULT 'incomplete',
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME,
    "suspended_at" DATETIME,
    "suspension_reason" TEXT,
    "setup_events_count" INTEGER NOT NULL DEFAULT 0,
    "onboarding_completed_at" DATETIME
);

-- CreateTable
CREATE TABLE "billing_customer" (
    "billing_customer_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_customer_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "platform_subscription" (
    "platform_subscription_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_subscription_id" TEXT NOT NULL,
    "provider_customer_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "product_id" TEXT,
    "traffic_tier_index" INTEGER,
    "interval" TEXT NOT NULL DEFAULT 'monthly',
    "lifecycle_status" TEXT NOT NULL,
    "provider_status" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount_cents" INTEGER NOT NULL DEFAULT 0,
    "current_period_start" DATETIME,
    "current_period_end" DATETIME,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "canceled_at" DATETIME,
    "ended_at" DATETIME,
    "payment_confirmed_at" DATETIME,
    "past_due_ends_at" DATETIME,
    "trial_end" DATETIME,
    "last_event_type" TEXT,
    "last_event_at" DATETIME NOT NULL,
    "last_event_priority" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "billing_event" (
    "billing_event_id" TEXT NOT NULL PRIMARY KEY,
    "provider_name" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "workspace_id" TEXT,
    "event_at" DATETIME NOT NULL,
    "payload" JSONB NOT NULL,
    "processing_status" TEXT NOT NULL DEFAULT 'received',
    "error_message" TEXT,
    "received_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "processed_at" DATETIME
);

-- CreateTable
CREATE TABLE "billing_invoice" (
    "billing_invoice_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_invoice_id" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "provider_subscription_id" TEXT,
    "status" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amount_cents" INTEGER NOT NULL DEFAULT 0,
    "period_start" DATETIME,
    "period_end" DATETIME,
    "issued_at" DATETIME NOT NULL,
    "paid_at" DATETIME,
    "hosted_url" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "billing_subscription_change" (
    "billing_subscription_change_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "from_plan_id" TEXT,
    "to_plan_id" TEXT NOT NULL,
    "change_type" TEXT NOT NULL,
    "requested_by" TEXT,
    "effective_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "workspace_addon" (
    "workspace_addon_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "add_on_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_subscription_id" TEXT,
    "product_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "purchased_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "cancelled_at" DATETIME,
    "last_event_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "last_event_priority" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "usage_period" (
    "usage_period_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "period_end" DATETIME NOT NULL,
    "events_count" INTEGER NOT NULL DEFAULT 0,
    "replay_sessions_count" INTEGER NOT NULL DEFAULT 0,
    "warning_notified_at" DATETIME,
    "limit_notified_at" DATETIME,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "usage_replay_session" (
    "usage_replay_session_id" TEXT NOT NULL PRIMARY KEY,
    "usage_period_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "workspace_membership" (
    "workspace_membership_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "workspace_invitation" (
    "workspace_invitation_id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "invitation_token_hash" TEXT NOT NULL,
    "invited_by" TEXT,
    "expires_at" DATETIME NOT NULL,
    "accepted_at" DATETIME,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "user" (
    "user_id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "password" TEXT,
    "google_id" TEXT,
    "role" TEXT NOT NULL,
    "logo_url" TEXT,
    "display_name" TEXT,
    "email_verified_at" DATETIME,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME,
    "suspended_at" DATETIME,
    "suspension_reason" TEXT
);

-- CreateTable
CREATE TABLE "auth_session" (
    "auth_session_id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "last_used_at" DATETIME,
    "revoked_at" DATETIME,
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "email_verification_token" (
    "email_verification_id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "consumed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "password_reset_token" (
    "password_reset_id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "consumed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "rate_limit_bucket" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "window_start" DATETIME NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "session" (
    "session_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "visitor_id" TEXT,
    "browser" TEXT,
    "os" TEXT,
    "device" TEXT,
    "screen" TEXT,
    "language" TEXT,
    "country" TEXT,
    "region" TEXT,
    "city" TEXT,
    "distinct_id" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "website" (
    "website_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "reset_at" DATETIME,
    "user_id" TEXT,
    "team_id" TEXT,
    "workspace_id" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME,
    "replay_enabled" BOOLEAN NOT NULL DEFAULT false,
    "replay_config" JSONB
);

-- CreateTable
CREATE TABLE "website_import" (
    "website_import_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'raw',
    "format" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "file_name" TEXT NOT NULL,
    "file_checksum" TEXT NOT NULL,
    "data_start_at" DATETIME,
    "data_end_at" DATETIME,
    "imported_session_count" INTEGER NOT NULL DEFAULT 0,
    "imported_event_count" INTEGER NOT NULL DEFAULT 0,
    "imported_event_data_count" INTEGER NOT NULL DEFAULT 0,
    "imported_revenue_count" INTEGER NOT NULL DEFAULT 0,
    "imported_metric_count" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "error" TEXT,
    "completed_at" DATETIME,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "website_historical_metric" (
    "website_historical_metric_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "website_import_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "metric_date" DATETIME NOT NULL,
    "dimension" TEXT NOT NULL,
    "dimension_value" TEXT NOT NULL DEFAULT '',
    "visitors" INTEGER NOT NULL DEFAULT 0,
    "pageviews" INTEGER NOT NULL DEFAULT 0,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "events" INTEGER NOT NULL DEFAULT 0,
    "bounce_rate" DECIMAL,
    "visit_duration" INTEGER,
    "revenue" DECIMAL,
    "currency" TEXT,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "website_event" (
    "event_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "visitor_id" TEXT,
    "session_id" TEXT NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "url_path" TEXT NOT NULL,
    "url_query" TEXT,
    "utm_source" TEXT,
    "utm_medium" TEXT,
    "utm_campaign" TEXT,
    "utm_content" TEXT,
    "utm_term" TEXT,
    "referrer_path" TEXT,
    "referrer_query" TEXT,
    "referrer_domain" TEXT,
    "page_title" TEXT,
    "gclid" TEXT,
    "gclsrc" TEXT,
    "wbraid" TEXT,
    "gbraid" TEXT,
    "fbclid" TEXT,
    "msclkid" TEXT,
    "ttclid" TEXT,
    "li_fat_id" TEXT,
    "twclid" TEXT,
    "event_type" INTEGER NOT NULL DEFAULT 1,
    "event_name" TEXT,
    "tag" TEXT,
    "hostname" TEXT,
    "lcp" DECIMAL,
    "inp" DECIMAL,
    "cls" DECIMAL,
    "fcp" DECIMAL,
    "ttfb" DECIMAL
);

-- CreateTable
CREATE TABLE "event_data" (
    "event_data_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "website_event_id" TEXT NOT NULL,
    "data_key" TEXT NOT NULL,
    "string_value" TEXT,
    "number_value" DECIMAL,
    "date_value" DATETIME,
    "data_type" INTEGER NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "session_data" (
    "session_data_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "data_key" TEXT NOT NULL,
    "string_value" TEXT,
    "number_value" DECIMAL,
    "date_value" DATETIME,
    "data_type" INTEGER NOT NULL,
    "distinct_id" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "team" (
    "team_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "access_code" TEXT,
    "logo_url" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "team_user" (
    "team_user_id" TEXT NOT NULL PRIMARY KEY,
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "website_member" (
    "website_member_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "user_id" TEXT,
    "username" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "invited_by_user_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "report" (
    "report_id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "segment" (
    "segment_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "revenue" (
    "revenue_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "revenue" DECIMAL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "link" (
    "link_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "user_id" TEXT,
    "team_id" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "pixel" (
    "pixel_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "user_id" TEXT,
    "team_id" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "board" (
    "board_id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "user_id" TEXT,
    "team_id" TEXT,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "share" (
    "share_id" TEXT NOT NULL PRIMARY KEY,
    "entity_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "share_type" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "expires_at" DATETIME,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "session_replay" (
    "replay_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "events" BLOB NOT NULL,
    "event_count" INTEGER NOT NULL,
    "started_at" DATETIME NOT NULL,
    "ended_at" DATETIME NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "session_replay_saved" (
    "saved_replay_id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "created_at" DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME
);

-- CreateTable
CREATE TABLE "website_attribution_config" (
    "config_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "default_currency" TEXT NOT NULL DEFAULT 'USD',
    "currency_changed_at" DATETIME,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "attribution_model_default" TEXT NOT NULL DEFAULT 'first_touch',
    "enable_payment_url_detection" BOOLEAN NOT NULL DEFAULT true,
    "enable_cross_domain_tracking" BOOLEAN NOT NULL DEFAULT true,
    "enable_external_link_tracking" BOOLEAN NOT NULL DEFAULT true,
    "enable_scroll_tracking" BOOLEAN NOT NULL DEFAULT false,
    "enable_attention_tracking" BOOLEAN NOT NULL DEFAULT false,
    "bot_filtering_mode" TEXT NOT NULL DEFAULT 'standard',
    "internal_traffic_rules" JSONB,
    "ignored_query_params" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "website_domain" (
    "domain_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "domain_type" TEXT NOT NULL DEFAULT 'primary',
    "verification_status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "visitor" (
    "visitor_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "visitor_token" TEXT NOT NULL,
    "first_session_id" TEXT,
    "last_session_id" TEXT,
    "first_seen_at" DATETIME NOT NULL,
    "last_seen_at" DATETIME NOT NULL,
    "first_source" TEXT,
    "first_medium" TEXT,
    "first_campaign" TEXT,
    "first_referrer_domain" TEXT,
    "first_referrer_path" TEXT,
    "first_referrer_query" TEXT,
    "first_landing_path" TEXT,
    "first_country" TEXT,
    "first_device" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "customer_identity" (
    "customer_identity_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "external_customer_id" TEXT,
    "provider_customer_id" TEXT,
    "email_hash" TEXT,
    "email_encrypted" TEXT,
    "name" TEXT,
    "avatar_url" TEXT,
    "metadata" JSONB,
    "first_identified_at" DATETIME,
    "last_identified_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "visitor_identity_link" (
    "link_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "visitor_id" TEXT NOT NULL,
    "session_id" TEXT,
    "customer_identity_id" TEXT,
    "provider_name" TEXT,
    "provider_customer_id" TEXT,
    "email_hash" TEXT,
    "match_method" TEXT NOT NULL,
    "match_confidence" TEXT NOT NULL,
    "first_matched_at" DATETIME NOT NULL,
    "last_matched_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "payment_provider_connection" (
    "connection_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "connection_status" TEXT NOT NULL DEFAULT 'pending',
    "provider_account_id" TEXT,
    "credentials_ref" TEXT,
    "webhook_secret_ref" TEXT,
    "provider_webhook_endpoint_id" TEXT,
    "webhook_status" TEXT NOT NULL DEFAULT 'not_configured',
    "provisioning_token" TEXT,
    "provisioning_started_at" DATETIME,
    "last_sync_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL,
    "disconnected_at" DATETIME
);

-- CreateTable
CREATE TABLE "provider_webhook_cleanup_job" (
    "cleanup_job_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "provider_webhook_endpoint_id" TEXT NOT NULL,
    "credentials_ref" TEXT,
    "job_status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "locked_at" DATETIME,
    "last_error" TEXT,
    "completed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "subscription" (
    "subscription_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "provider_subscription_id" TEXT NOT NULL,
    "provider_customer_id" TEXT,
    "customer_identity_id" TEXT,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "status" TEXT NOT NULL,
    "lifecycle_status" TEXT NOT NULL,
    "product_id" TEXT,
    "product_name" TEXT,
    "plan_id" TEXT,
    "plan_name" TEXT,
    "quantity" INTEGER,
    "currency" TEXT,
    "mrr_amount" DECIMAL,
    "current_period_start" DATETIME,
    "current_period_end" DATETIME,
    "trial_start" DATETIME,
    "trial_end" DATETIME,
    "cancel_at" DATETIME,
    "canceled_at" DATETIME,
    "ended_at" DATETIME,
    "last_event_type" TEXT,
    "last_event_at" DATETIME NOT NULL,
    "last_event_priority" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "provider_event" (
    "provider_event_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "provider_event_key" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "processing_status" TEXT NOT NULL DEFAULT 'received',
    "raw_payload" JSONB,
    "raw_payload_ref" TEXT,
    "error_message" TEXT,
    "received_at" DATETIME NOT NULL,
    "processed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "payment" (
    "payment_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "provider_subscription_id" TEXT,
    "provider_checkout_id" TEXT,
    "provider_customer_id" TEXT,
    "transaction_id" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "reporting_amount" DECIMAL,
    "reporting_currency" TEXT,
    "payment_status" TEXT NOT NULL,
    "customer_identity_id" TEXT,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "email_hash" TEXT,
    "is_renewal" BOOLEAN NOT NULL DEFAULT false,
    "is_refunded" BOOLEAN NOT NULL DEFAULT false,
    "refund_amount" DECIMAL,
    "is_disputed" BOOLEAN NOT NULL DEFAULT false,
    "dispute_amount" DECIMAL,
    "occurred_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL,
    "raw_payload_ref" TEXT
);

-- CreateTable
CREATE TABLE "payment_dispute" (
    "payment_dispute_id" TEXT NOT NULL PRIMARY KEY,
    "payment_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_dispute_id" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "provider_charge_id" TEXT,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "is_revenue_reversed" BOOLEAN NOT NULL DEFAULT false,
    "evidence_due_at" DATETIME,
    "occurred_at" DATETIME NOT NULL,
    "resolved_at" DATETIME,
    "raw_payload" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "payment_detection_event" (
    "detection_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "website_event_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "provider_checkout_id" TEXT NOT NULL,
    "url_path" TEXT,
    "url_query" TEXT,
    "matched_payment_id" TEXT,
    "matching_status" TEXT NOT NULL DEFAULT 'pending',
    "occurred_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "refund" (
    "refund_id" TEXT NOT NULL PRIMARY KEY,
    "payment_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "provider_name" TEXT NOT NULL,
    "provider_refund_id" TEXT,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT,
    "occurred_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "payment_match" (
    "payment_match_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "customer_identity_id" TEXT,
    "payment_detection_id" TEXT,
    "match_method" TEXT NOT NULL,
    "match_confidence" TEXT NOT NULL,
    "match_reason" TEXT,
    "matched_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "payment_attribution" (
    "payment_attribution_id" TEXT NOT NULL PRIMARY KEY,
    "payment_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "visitor_id" TEXT,
    "session_id" TEXT,
    "payment_match_id" TEXT,
    "attribution_model" TEXT NOT NULL,
    "attribution_confidence" TEXT NOT NULL,
    "first_touch_source" TEXT,
    "first_touch_medium" TEXT,
    "first_touch_campaign" TEXT,
    "first_touch_referrer_domain" TEXT,
    "first_touch_referrer_path" TEXT,
    "first_touch_referrer_query" TEXT,
    "first_touch_landing_path" TEXT,
    "last_touch_source" TEXT,
    "last_touch_medium" TEXT,
    "last_touch_campaign" TEXT,
    "last_touch_referrer_domain" TEXT,
    "last_touch_referrer_path" TEXT,
    "last_touch_referrer_query" TEXT,
    "last_touch_landing_path" TEXT,
    "conversion_path" TEXT,
    "conversion_event_id" TEXT,
    "revenue_amount" DECIMAL NOT NULL,
    "revenue_currency" TEXT NOT NULL,
    "is_renewal" BOOLEAN NOT NULL DEFAULT false,
    "is_refunded" BOOLEAN NOT NULL DEFAULT false,
    "unattributed_reason" TEXT,
    "calculated_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "attribution_job" (
    "attribution_job_id" TEXT NOT NULL PRIMARY KEY,
    "website_id" TEXT NOT NULL,
    "payment_id" TEXT,
    "job_type" TEXT NOT NULL,
    "job_status" TEXT NOT NULL DEFAULT 'pending',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "scheduled_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "started_at" DATETIME,
    "completed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now')),
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "api_key" (
    "api_key_id" TEXT NOT NULL PRIMARY KEY,
    "team_id" TEXT,
    "user_id" TEXT,
    "website_id" TEXT,
    "key_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "last_used_at" DATETIME,
    "revoked_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateTable
CREATE TABLE "audit_event" (
    "audit_event_id" TEXT NOT NULL PRIMARY KEY,
    "team_id" TEXT,
    "user_id" TEXT,
    "website_id" TEXT,
    "event_type" TEXT NOT NULL,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))
);

-- CreateIndex
CREATE UNIQUE INDEX "oss_installation_identity_installation_id_key" ON "oss_installation_identity"("installation_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_slug_key" ON "workspace"("slug");

-- CreateIndex
CREATE INDEX "workspace_owner_id_idx" ON "workspace"("owner_id");

-- CreateIndex
CREATE INDEX "workspace_created_at_idx" ON "workspace"("created_at");

-- CreateIndex
CREATE INDEX "workspace_suspended_at_idx" ON "workspace"("suspended_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_customer_workspace_id_key" ON "billing_customer"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_customer_provider_name_provider_customer_id_key" ON "billing_customer"("provider_name", "provider_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_subscription_workspace_id_key" ON "platform_subscription"("workspace_id");

-- CreateIndex
CREATE INDEX "platform_subscription_workspace_id_lifecycle_status_idx" ON "platform_subscription"("workspace_id", "lifecycle_status");

-- CreateIndex
CREATE INDEX "platform_subscription_provider_name_provider_customer_id_idx" ON "platform_subscription"("provider_name", "provider_customer_id");

-- CreateIndex
CREATE INDEX "platform_subscription_current_period_end_idx" ON "platform_subscription"("current_period_end");

-- CreateIndex
CREATE UNIQUE INDEX "billing_event_provider_event_id_key" ON "billing_event"("provider_event_id");

-- CreateIndex
CREATE INDEX "billing_event_provider_name_event_type_idx" ON "billing_event"("provider_name", "event_type");

-- CreateIndex
CREATE INDEX "billing_event_workspace_id_received_at_idx" ON "billing_event"("workspace_id", "received_at");

-- CreateIndex
CREATE INDEX "billing_event_received_at_idx" ON "billing_event"("received_at");

-- CreateIndex
CREATE INDEX "billing_invoice_workspace_id_issued_at_idx" ON "billing_invoice"("workspace_id", "issued_at");

-- CreateIndex
CREATE INDEX "billing_invoice_provider_name_provider_subscription_id_paid_at_idx" ON "billing_invoice"("provider_name", "provider_subscription_id", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoice_provider_name_provider_invoice_id_key" ON "billing_invoice"("provider_name", "provider_invoice_id");

-- CreateIndex
CREATE INDEX "billing_subscription_change_workspace_id_created_at_idx" ON "billing_subscription_change"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "workspace_addon_workspace_id_status_idx" ON "workspace_addon"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "workspace_addon_provider_name_provider_subscription_id_idx" ON "workspace_addon"("provider_name", "provider_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_addon_workspace_id_add_on_id_key" ON "workspace_addon"("workspace_id", "add_on_id");

-- CreateIndex
CREATE INDEX "usage_period_workspace_id_period_end_idx" ON "usage_period"("workspace_id", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "usage_period_workspace_id_period_start_key" ON "usage_period"("workspace_id", "period_start");

-- CreateIndex
CREATE INDEX "usage_replay_session_usage_period_id_idx" ON "usage_replay_session"("usage_period_id");

-- CreateIndex
CREATE UNIQUE INDEX "usage_replay_session_usage_period_id_session_id_key" ON "usage_replay_session"("usage_period_id", "session_id");

-- CreateIndex
CREATE INDEX "workspace_membership_workspace_id_idx" ON "workspace_membership"("workspace_id");

-- CreateIndex
CREATE INDEX "workspace_membership_user_id_idx" ON "workspace_membership"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_membership_workspace_id_user_id_key" ON "workspace_membership"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "workspace_invitation_workspace_id_idx" ON "workspace_invitation"("workspace_id");

-- CreateIndex
CREATE INDEX "workspace_invitation_invitation_token_hash_idx" ON "workspace_invitation"("invitation_token_hash");

-- CreateIndex
CREATE INDEX "workspace_invitation_expires_at_idx" ON "workspace_invitation"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitation_workspace_id_email_key" ON "workspace_invitation"("workspace_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "user_google_id_key" ON "user"("google_id");

-- CreateIndex
CREATE INDEX "user_suspended_at_idx" ON "user"("suspended_at");

-- CreateIndex
CREATE UNIQUE INDEX "auth_session_token_hash_key" ON "auth_session"("token_hash");

-- CreateIndex
CREATE INDEX "auth_session_user_id_idx" ON "auth_session"("user_id");

-- CreateIndex
CREATE INDEX "auth_session_expires_at_idx" ON "auth_session"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_verification_token_token_hash_key" ON "email_verification_token"("token_hash");

-- CreateIndex
CREATE INDEX "email_verification_token_user_id_idx" ON "email_verification_token"("user_id");

-- CreateIndex
CREATE INDEX "email_verification_token_expires_at_idx" ON "email_verification_token"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_token_token_hash_key" ON "password_reset_token"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_token_user_id_idx" ON "password_reset_token"("user_id");

-- CreateIndex
CREATE INDEX "password_reset_token_expires_at_idx" ON "password_reset_token"("expires_at");

-- CreateIndex
CREATE INDEX "rate_limit_bucket_expires_at_idx" ON "rate_limit_bucket"("expires_at");

-- CreateIndex
CREATE INDEX "session_created_at_idx" ON "session"("created_at");

-- CreateIndex
CREATE INDEX "session_website_id_idx" ON "session"("website_id");

-- CreateIndex
CREATE INDEX "session_website_id_visitor_id_idx" ON "session"("website_id", "visitor_id");

-- CreateIndex
CREATE INDEX "session_visitor_id_idx" ON "session"("visitor_id");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_idx" ON "session"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_browser_idx" ON "session"("website_id", "created_at", "browser");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_os_idx" ON "session"("website_id", "created_at", "os");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_device_idx" ON "session"("website_id", "created_at", "device");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_screen_idx" ON "session"("website_id", "created_at", "screen");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_language_idx" ON "session"("website_id", "created_at", "language");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_country_idx" ON "session"("website_id", "created_at", "country");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_region_idx" ON "session"("website_id", "created_at", "region");

-- CreateIndex
CREATE INDEX "session_website_id_created_at_city_idx" ON "session"("website_id", "created_at", "city");

-- CreateIndex
CREATE INDEX "website_user_id_idx" ON "website"("user_id");

-- CreateIndex
CREATE INDEX "website_team_id_idx" ON "website"("team_id");

-- CreateIndex
CREATE INDEX "website_workspace_id_idx" ON "website"("workspace_id");

-- CreateIndex
CREATE INDEX "website_created_at_idx" ON "website"("created_at");

-- CreateIndex
CREATE INDEX "website_created_by_idx" ON "website"("created_by");

-- CreateIndex
CREATE INDEX "website_import_website_id_created_at_idx" ON "website_import"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "website_import_website_id_source_idx" ON "website_import"("website_id", "source");

-- CreateIndex
CREATE UNIQUE INDEX "website_import_website_id_source_file_checksum_key" ON "website_import"("website_id", "source", "file_checksum");

-- CreateIndex
CREATE INDEX "website_historical_metric_website_id_metric_date_idx" ON "website_historical_metric"("website_id", "metric_date");

-- CreateIndex
CREATE INDEX "website_historical_metric_website_id_dimension_metric_date_idx" ON "website_historical_metric"("website_id", "dimension", "metric_date");

-- CreateIndex
CREATE UNIQUE INDEX "website_historical_metric_website_import_id_metric_date_dimension_dimension_value_key" ON "website_historical_metric"("website_import_id", "metric_date", "dimension", "dimension_value");

-- CreateIndex
CREATE INDEX "website_event_created_at_idx" ON "website_event"("created_at");

-- CreateIndex
CREATE INDEX "website_event_session_id_idx" ON "website_event"("session_id");

-- CreateIndex
CREATE INDEX "website_event_visitor_id_idx" ON "website_event"("visitor_id");

-- CreateIndex
CREATE INDEX "website_event_website_id_idx" ON "website_event"("website_id");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_idx" ON "website_event"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_url_path_idx" ON "website_event"("website_id", "created_at", "url_path");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_url_query_idx" ON "website_event"("website_id", "created_at", "url_query");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_referrer_domain_idx" ON "website_event"("website_id", "created_at", "referrer_domain");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_page_title_idx" ON "website_event"("website_id", "created_at", "page_title");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_event_name_idx" ON "website_event"("website_id", "created_at", "event_name");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_tag_idx" ON "website_event"("website_id", "created_at", "tag");

-- CreateIndex
CREATE INDEX "website_event_website_id_session_id_created_at_idx" ON "website_event"("website_id", "session_id", "created_at");

-- CreateIndex
CREATE INDEX "website_event_website_id_visitor_id_created_at_idx" ON "website_event"("website_id", "visitor_id", "created_at");

-- CreateIndex
CREATE INDEX "website_event_website_id_created_at_hostname_idx" ON "website_event"("website_id", "created_at", "hostname");

-- CreateIndex
CREATE INDEX "event_data_created_at_idx" ON "event_data"("created_at");

-- CreateIndex
CREATE INDEX "event_data_website_id_idx" ON "event_data"("website_id");

-- CreateIndex
CREATE INDEX "event_data_website_event_id_idx" ON "event_data"("website_event_id");

-- CreateIndex
CREATE INDEX "event_data_website_id_created_at_idx" ON "event_data"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "event_data_website_id_created_at_data_key_idx" ON "event_data"("website_id", "created_at", "data_key");

-- CreateIndex
CREATE INDEX "session_data_created_at_idx" ON "session_data"("created_at");

-- CreateIndex
CREATE INDEX "session_data_website_id_idx" ON "session_data"("website_id");

-- CreateIndex
CREATE INDEX "session_data_session_id_idx" ON "session_data"("session_id");

-- CreateIndex
CREATE INDEX "session_data_session_id_created_at_idx" ON "session_data"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "session_data_website_id_created_at_data_key_idx" ON "session_data"("website_id", "created_at", "data_key");

-- CreateIndex
CREATE UNIQUE INDEX "session_data_session_id_data_key_key" ON "session_data"("session_id", "data_key");

-- CreateIndex
CREATE UNIQUE INDEX "team_access_code_key" ON "team"("access_code");

-- CreateIndex
CREATE INDEX "team_access_code_idx" ON "team"("access_code");

-- CreateIndex
CREATE INDEX "team_user_team_id_idx" ON "team_user"("team_id");

-- CreateIndex
CREATE INDEX "team_user_user_id_idx" ON "team_user"("user_id");

-- CreateIndex
CREATE INDEX "website_member_website_id_idx" ON "website_member"("website_id");

-- CreateIndex
CREATE INDEX "website_member_user_id_idx" ON "website_member"("user_id");

-- CreateIndex
CREATE INDEX "website_member_username_idx" ON "website_member"("username");

-- CreateIndex
CREATE INDEX "website_member_invited_by_user_id_idx" ON "website_member"("invited_by_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "website_member_website_id_username_key" ON "website_member"("website_id", "username");

-- CreateIndex
CREATE INDEX "report_user_id_idx" ON "report"("user_id");

-- CreateIndex
CREATE INDEX "report_website_id_idx" ON "report"("website_id");

-- CreateIndex
CREATE INDEX "report_type_idx" ON "report"("type");

-- CreateIndex
CREATE INDEX "report_name_idx" ON "report"("name");

-- CreateIndex
CREATE INDEX "segment_website_id_idx" ON "segment"("website_id");

-- CreateIndex
CREATE INDEX "revenue_website_id_idx" ON "revenue"("website_id");

-- CreateIndex
CREATE INDEX "revenue_session_id_idx" ON "revenue"("session_id");

-- CreateIndex
CREATE INDEX "revenue_website_id_created_at_idx" ON "revenue"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "revenue_website_id_session_id_created_at_idx" ON "revenue"("website_id", "session_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "link_slug_key" ON "link"("slug");

-- CreateIndex
CREATE INDEX "link_slug_idx" ON "link"("slug");

-- CreateIndex
CREATE INDEX "link_user_id_idx" ON "link"("user_id");

-- CreateIndex
CREATE INDEX "link_team_id_idx" ON "link"("team_id");

-- CreateIndex
CREATE INDEX "link_created_at_idx" ON "link"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pixel_slug_key" ON "pixel"("slug");

-- CreateIndex
CREATE INDEX "pixel_slug_idx" ON "pixel"("slug");

-- CreateIndex
CREATE INDEX "pixel_user_id_idx" ON "pixel"("user_id");

-- CreateIndex
CREATE INDEX "pixel_team_id_idx" ON "pixel"("team_id");

-- CreateIndex
CREATE INDEX "pixel_created_at_idx" ON "pixel"("created_at");

-- CreateIndex
CREATE INDEX "board_user_id_idx" ON "board"("user_id");

-- CreateIndex
CREATE INDEX "board_team_id_idx" ON "board"("team_id");

-- CreateIndex
CREATE INDEX "board_created_at_idx" ON "board"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "share_slug_key" ON "share"("slug");

-- CreateIndex
CREATE INDEX "share_entity_id_idx" ON "share"("entity_id");

-- CreateIndex
CREATE INDEX "share_expires_at_idx" ON "share"("expires_at");

-- CreateIndex
CREATE INDEX "session_replay_website_id_idx" ON "session_replay"("website_id");

-- CreateIndex
CREATE INDEX "session_replay_session_id_idx" ON "session_replay"("session_id");

-- CreateIndex
CREATE INDEX "session_replay_website_id_session_id_idx" ON "session_replay"("website_id", "session_id");

-- CreateIndex
CREATE INDEX "session_replay_website_id_created_at_idx" ON "session_replay"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "session_replay_session_id_chunk_index_idx" ON "session_replay"("session_id", "chunk_index");

-- CreateIndex
CREATE UNIQUE INDEX "session_replay_session_id_chunk_index_key" ON "session_replay"("session_id", "chunk_index");

-- CreateIndex
CREATE UNIQUE INDEX "session_replay_saved_session_id_key" ON "session_replay_saved"("session_id");

-- CreateIndex
CREATE INDEX "session_replay_saved_website_id_idx" ON "session_replay_saved"("website_id");

-- CreateIndex
CREATE INDEX "session_replay_saved_session_id_idx" ON "session_replay_saved"("session_id");

-- CreateIndex
CREATE INDEX "session_replay_saved_website_id_created_at_idx" ON "session_replay_saved"("website_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "website_attribution_config_website_id_key" ON "website_attribution_config"("website_id");

-- CreateIndex
CREATE INDEX "website_domain_website_id_idx" ON "website_domain"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "website_domain_website_id_hostname_key" ON "website_domain"("website_id", "hostname");

-- CreateIndex
CREATE INDEX "visitor_website_id_first_seen_at_idx" ON "visitor"("website_id", "first_seen_at");

-- CreateIndex
CREATE INDEX "visitor_website_id_last_seen_at_idx" ON "visitor"("website_id", "last_seen_at");

-- CreateIndex
CREATE INDEX "visitor_website_id_first_source_idx" ON "visitor"("website_id", "first_source");

-- CreateIndex
CREATE INDEX "visitor_website_id_first_campaign_idx" ON "visitor"("website_id", "first_campaign");

-- CreateIndex
CREATE INDEX "visitor_website_id_first_referrer_domain_idx" ON "visitor"("website_id", "first_referrer_domain");

-- CreateIndex
CREATE INDEX "visitor_website_id_first_referrer_path_idx" ON "visitor"("website_id", "first_referrer_path");

-- CreateIndex
CREATE INDEX "visitor_first_session_id_idx" ON "visitor"("first_session_id");

-- CreateIndex
CREATE INDEX "visitor_last_session_id_idx" ON "visitor"("last_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_website_id_visitor_token_key" ON "visitor"("website_id", "visitor_token");

-- CreateIndex
CREATE INDEX "customer_identity_website_id_idx" ON "customer_identity"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_identity_website_id_external_customer_id_key" ON "customer_identity"("website_id", "external_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_identity_website_id_provider_customer_id_key" ON "customer_identity"("website_id", "provider_customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_identity_website_id_email_hash_key" ON "customer_identity"("website_id", "email_hash");

-- CreateIndex
CREATE INDEX "visitor_identity_link_website_id_visitor_id_idx" ON "visitor_identity_link"("website_id", "visitor_id");

-- CreateIndex
CREATE INDEX "visitor_identity_link_website_id_customer_identity_id_idx" ON "visitor_identity_link"("website_id", "customer_identity_id");

-- CreateIndex
CREATE INDEX "visitor_identity_link_website_id_provider_name_provider_customer_id_idx" ON "visitor_identity_link"("website_id", "provider_name", "provider_customer_id");

-- CreateIndex
CREATE INDEX "visitor_identity_link_website_id_email_hash_idx" ON "visitor_identity_link"("website_id", "email_hash");

-- CreateIndex
CREATE INDEX "visitor_identity_link_session_id_idx" ON "visitor_identity_link"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_identity_link_visitor_customer_key" ON "visitor_identity_link"("website_id", "visitor_id", "customer_identity_id");

-- CreateIndex
CREATE INDEX "payment_provider_connection_website_id_idx" ON "payment_provider_connection"("website_id");

-- CreateIndex
CREATE INDEX "payment_provider_connection_provider_name_connection_status_idx" ON "payment_provider_connection"("provider_name", "connection_status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_connection_website_id_provider_name_provider_account_id_key" ON "payment_provider_connection"("website_id", "provider_name", "provider_account_id");

-- CreateIndex
CREATE INDEX "provider_webhook_cleanup_job_job_status_next_attempt_at_idx" ON "provider_webhook_cleanup_job"("job_status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "provider_webhook_cleanup_job_provider_name_provider_webhook_endpoint_id_key" ON "provider_webhook_cleanup_job"("provider_name", "provider_webhook_endpoint_id");

-- CreateIndex
CREATE INDEX "subscription_website_id_lifecycle_status_idx" ON "subscription"("website_id", "lifecycle_status");

-- CreateIndex
CREATE INDEX "subscription_website_id_status_idx" ON "subscription"("website_id", "status");

-- CreateIndex
CREATE INDEX "subscription_website_id_provider_name_provider_customer_id_idx" ON "subscription"("website_id", "provider_name", "provider_customer_id");

-- CreateIndex
CREATE INDEX "subscription_website_id_current_period_end_idx" ON "subscription"("website_id", "current_period_end");

-- CreateIndex
CREATE INDEX "subscription_website_id_last_event_at_idx" ON "subscription"("website_id", "last_event_at");

-- CreateIndex
CREATE INDEX "subscription_connection_id_idx" ON "subscription"("connection_id");

-- CreateIndex
CREATE INDEX "subscription_customer_identity_id_idx" ON "subscription"("customer_identity_id");

-- CreateIndex
CREATE INDEX "subscription_visitor_id_idx" ON "subscription"("visitor_id");

-- CreateIndex
CREATE INDEX "subscription_session_id_idx" ON "subscription"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_website_id_provider_name_provider_subscription_id_key" ON "subscription"("website_id", "provider_name", "provider_subscription_id");

-- CreateIndex
CREATE INDEX "provider_event_website_id_received_at_idx" ON "provider_event"("website_id", "received_at");

-- CreateIndex
CREATE INDEX "provider_event_received_at_idx" ON "provider_event"("received_at");

-- CreateIndex
CREATE INDEX "provider_event_connection_id_idx" ON "provider_event"("connection_id");

-- CreateIndex
CREATE INDEX "provider_event_processing_status_idx" ON "provider_event"("processing_status");

-- CreateIndex
CREATE UNIQUE INDEX "provider_event_website_id_provider_name_provider_event_key_key" ON "provider_event"("website_id", "provider_name", "provider_event_key");

-- CreateIndex
CREATE INDEX "payment_website_id_occurred_at_idx" ON "payment"("website_id", "occurred_at");

-- CreateIndex
CREATE INDEX "payment_website_id_provider_name_provider_payment_id_idx" ON "payment"("website_id", "provider_name", "provider_payment_id");

-- CreateIndex
CREATE INDEX "payment_website_id_provider_name_provider_subscription_id_occurred_at_transaction_id_idx" ON "payment"("website_id", "provider_name", "provider_subscription_id", "occurred_at", "transaction_id");

-- CreateIndex
CREATE INDEX "payment_website_id_provider_checkout_id_idx" ON "payment"("website_id", "provider_checkout_id");

-- CreateIndex
CREATE INDEX "payment_website_id_provider_customer_id_idx" ON "payment"("website_id", "provider_customer_id");

-- CreateIndex
CREATE INDEX "payment_website_id_visitor_id_idx" ON "payment"("website_id", "visitor_id");

-- CreateIndex
CREATE INDEX "payment_website_id_session_id_idx" ON "payment"("website_id", "session_id");

-- CreateIndex
CREATE INDEX "payment_website_id_customer_identity_id_idx" ON "payment"("website_id", "customer_identity_id");

-- CreateIndex
CREATE INDEX "payment_website_id_email_hash_idx" ON "payment"("website_id", "email_hash");

-- CreateIndex
CREATE INDEX "payment_website_id_payment_status_idx" ON "payment"("website_id", "payment_status");

-- CreateIndex
CREATE INDEX "payment_connection_id_idx" ON "payment"("connection_id");

-- CreateIndex
CREATE INDEX "payment_customer_identity_id_idx" ON "payment"("customer_identity_id");

-- CreateIndex
CREATE INDEX "payment_visitor_id_idx" ON "payment"("visitor_id");

-- CreateIndex
CREATE INDEX "payment_session_id_idx" ON "payment"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_website_id_provider_name_transaction_id_key" ON "payment"("website_id", "provider_name", "transaction_id");

-- CreateIndex
CREATE INDEX "payment_dispute_payment_id_idx" ON "payment_dispute"("payment_id");

-- CreateIndex
CREATE INDEX "payment_dispute_website_id_occurred_at_idx" ON "payment_dispute"("website_id", "occurred_at");

-- CreateIndex
CREATE INDEX "payment_dispute_website_id_status_idx" ON "payment_dispute"("website_id", "status");

-- CreateIndex
CREATE INDEX "payment_dispute_website_id_provider_payment_id_idx" ON "payment_dispute"("website_id", "provider_payment_id");

-- CreateIndex
CREATE INDEX "payment_dispute_website_id_provider_charge_id_idx" ON "payment_dispute"("website_id", "provider_charge_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_dispute_website_id_provider_name_provider_dispute_id_key" ON "payment_dispute"("website_id", "provider_name", "provider_dispute_id");

-- CreateIndex
CREATE INDEX "payment_detection_event_website_id_occurred_at_idx" ON "payment_detection_event"("website_id", "occurred_at");

-- CreateIndex
CREATE INDEX "payment_detection_event_website_id_provider_checkout_id_idx" ON "payment_detection_event"("website_id", "provider_checkout_id");

-- CreateIndex
CREATE INDEX "payment_detection_event_matched_payment_id_idx" ON "payment_detection_event"("matched_payment_id");

-- CreateIndex
CREATE INDEX "payment_detection_event_visitor_id_idx" ON "payment_detection_event"("visitor_id");

-- CreateIndex
CREATE INDEX "payment_detection_event_session_id_idx" ON "payment_detection_event"("session_id");

-- CreateIndex
CREATE INDEX "payment_detection_event_website_event_id_idx" ON "payment_detection_event"("website_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_detection_event_website_id_provider_name_provider_checkout_id_visitor_id_key" ON "payment_detection_event"("website_id", "provider_name", "provider_checkout_id", "visitor_id");

-- CreateIndex
CREATE INDEX "refund_payment_id_idx" ON "refund"("payment_id");

-- CreateIndex
CREATE INDEX "refund_website_id_occurred_at_idx" ON "refund"("website_id", "occurred_at");

-- CreateIndex
CREATE INDEX "refund_website_id_idx" ON "refund"("website_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_website_id_provider_name_provider_refund_id_key" ON "refund"("website_id", "provider_name", "provider_refund_id");

-- CreateIndex
CREATE INDEX "payment_match_website_id_matched_at_idx" ON "payment_match"("website_id", "matched_at");

-- CreateIndex
CREATE INDEX "payment_match_website_id_visitor_id_idx" ON "payment_match"("website_id", "visitor_id");

-- CreateIndex
CREATE INDEX "payment_match_website_id_session_id_idx" ON "payment_match"("website_id", "session_id");

-- CreateIndex
CREATE INDEX "payment_match_website_id_customer_identity_id_idx" ON "payment_match"("website_id", "customer_identity_id");

-- CreateIndex
CREATE INDEX "payment_match_payment_detection_id_idx" ON "payment_match"("payment_detection_id");

-- CreateIndex
CREATE INDEX "payment_match_visitor_id_idx" ON "payment_match"("visitor_id");

-- CreateIndex
CREATE INDEX "payment_match_session_id_idx" ON "payment_match"("session_id");

-- CreateIndex
CREATE INDEX "payment_match_customer_identity_id_idx" ON "payment_match"("customer_identity_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_match_payment_id_match_method_key" ON "payment_match"("payment_id", "match_method");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_calculated_at_idx" ON "payment_attribution"("website_id", "calculated_at");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_attribution_model_idx" ON "payment_attribution"("website_id", "attribution_model");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_attribution_confidence_idx" ON "payment_attribution"("website_id", "attribution_confidence");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_first_touch_source_idx" ON "payment_attribution"("website_id", "first_touch_source");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_first_touch_campaign_idx" ON "payment_attribution"("website_id", "first_touch_campaign");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_first_touch_referrer_domain_idx" ON "payment_attribution"("website_id", "first_touch_referrer_domain");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_first_touch_referrer_path_idx" ON "payment_attribution"("website_id", "first_touch_referrer_path");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_first_touch_landing_path_idx" ON "payment_attribution"("website_id", "first_touch_landing_path");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_last_touch_source_idx" ON "payment_attribution"("website_id", "last_touch_source");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_last_touch_campaign_idx" ON "payment_attribution"("website_id", "last_touch_campaign");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_last_touch_referrer_domain_idx" ON "payment_attribution"("website_id", "last_touch_referrer_domain");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_last_touch_referrer_path_idx" ON "payment_attribution"("website_id", "last_touch_referrer_path");

-- CreateIndex
CREATE INDEX "payment_attribution_website_id_last_touch_landing_path_idx" ON "payment_attribution"("website_id", "last_touch_landing_path");

-- CreateIndex
CREATE INDEX "payment_attribution_visitor_id_idx" ON "payment_attribution"("visitor_id");

-- CreateIndex
CREATE INDEX "payment_attribution_session_id_idx" ON "payment_attribution"("session_id");

-- CreateIndex
CREATE INDEX "payment_attribution_payment_match_id_idx" ON "payment_attribution"("payment_match_id");

-- CreateIndex
CREATE INDEX "payment_attribution_conversion_event_id_idx" ON "payment_attribution"("conversion_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attribution_payment_id_attribution_model_key" ON "payment_attribution"("payment_id", "attribution_model");

-- CreateIndex
CREATE INDEX "attribution_job_job_status_scheduled_at_idx" ON "attribution_job"("job_status", "scheduled_at");

-- CreateIndex
CREATE INDEX "attribution_job_website_id_created_at_idx" ON "attribution_job"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "attribution_job_website_id_idx" ON "attribution_job"("website_id");

-- CreateIndex
CREATE INDEX "attribution_job_payment_id_idx" ON "attribution_job"("payment_id");

-- CreateIndex
CREATE INDEX "api_key_team_id_idx" ON "api_key"("team_id");

-- CreateIndex
CREATE INDEX "api_key_user_id_idx" ON "api_key"("user_id");

-- CreateIndex
CREATE INDEX "api_key_website_id_idx" ON "api_key"("website_id");

-- CreateIndex
CREATE INDEX "api_key_key_hash_idx" ON "api_key"("key_hash");

-- CreateIndex
CREATE INDEX "audit_event_team_id_created_at_idx" ON "audit_event"("team_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_event_user_id_created_at_idx" ON "audit_event"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_event_website_id_created_at_idx" ON "audit_event"("website_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_event_event_type_idx" ON "audit_event"("event_type");

-- CreateIndex
CREATE INDEX "audit_event_created_at_idx" ON "audit_event"("created_at");
