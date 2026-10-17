CREATE TYPE "public"."actor_type" AS ENUM('user', 'admin', 'system');--> statement-breakpoint
CREATE TYPE "public"."audit_outcome" AS ENUM('success', 'denied', 'failed');--> statement-breakpoint
CREATE TYPE "public"."cancellation_request_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."catalog_event_kind" AS ENUM('detail_view', 'search_appearance');--> statement-breakpoint
CREATE TYPE "public"."contact_link_group" AS ENUM('messaging', 'social');--> statement-breakpoint
CREATE TYPE "public"."discount_reservation_status" AS ENUM('reserved', 'consumed', 'released');--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM('fa', 'en');--> statement-breakpoint
CREATE TYPE "public"."media_bucket" AS ENUM('private', 'public');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('sms', 'telegram');--> statement-breakpoint
CREATE TYPE "public"."order_state" AS ENUM('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'expired', 'cancelled', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."otp_purpose" AS ENUM('login', 'phone_change');--> statement-breakpoint
CREATE TYPE "public"."outbox_status" AS ENUM('queued', 'claimed', 'delivered', 'failed');--> statement-breakpoint
CREATE TYPE "public"."payment_attempt_status" AS ENUM('created', 'redirected', 'superseded', 'succeeded', 'failed', 'cancelled', 'expired', 'pending', 'unknown', 'unsupported');--> statement-breakpoint
CREATE TYPE "public"."payment_intent_kind" AS ENUM('order', 'wallet_topup');--> statement-breakpoint
CREATE TYPE "public"."payment_intent_status" AS ENUM('open', 'settled', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."perfume_availability" AS ENUM('available', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."perfume_gender" AS ENUM('women', 'men', 'both');--> statement-breakpoint
CREATE TYPE "public"."perfume_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."perfume_temperature" AS ENUM('cold', 'warm');--> statement-breakpoint
CREATE TYPE "public"."policy_page_key" AS ENUM('terms', 'privacy', 'delivery_and_tracking', 'cancellation_and_refunds');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_reason" AS ENUM('unknown', 'late_success', 'superseded_success', 'duplicate_success', 'amount_mismatch', 'no_callback');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_resolution" AS ENUM('wallet_credit', 'manual_return', 'no_funds_received');--> statement-breakpoint
CREATE TYPE "public"."reconciliation_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TYPE "public"."refund_destination_kind" AS ENUM('card', 'iban');--> statement-breakpoint
CREATE TYPE "public"."refund_method" AS ENUM('wallet', 'bank_transfer');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('pending', 'verified', 'rejected', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."telegram_binding_status" AS ENUM('active', 'stopped', 'invalidated');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."wallet_hold_status" AS ENUM('active', 'consumed', 'released');--> statement-breakpoint
CREATE TYPE "public"."wallet_ledger_entry_type" AS ENUM('topup_credit', 'late_topup_credit', 'order_debit', 'refund_credit', 'adjustment');--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"user_agent" text,
	CONSTRAINT "auth_sessions_expiry_order" CHECK ("auth_sessions"."absolute_expires_at" > "auth_sessions"."created_at")
);
--> statement-breakpoint
CREATE TABLE "otp_challenges" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"phone_e164" text NOT NULL,
	"purpose" "otp_purpose" NOT NULL,
	"user_id" uuid,
	"code" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"invalidated_at" timestamp with time zone,
	CONSTRAINT "otp_challenges_phone_format" CHECK ("otp_challenges"."phone_e164" ~ '^\+989[0-9]{9}$'),
	CONSTRAINT "otp_challenges_code_format" CHECK ("otp_challenges"."code" IS NULL OR "otp_challenges"."code" ~ '^[0-9]{5}$'),
	CONSTRAINT "otp_challenges_code_cleared_when_closed" CHECK (("otp_challenges"."consumed_at" IS NULL AND "otp_challenges"."invalidated_at" IS NULL) OR "otp_challenges"."code" IS NULL),
	CONSTRAINT "otp_challenges_attempts_range" CHECK ("otp_challenges"."attempt_count" BETWEEN 0 AND 10),
	CONSTRAINT "otp_challenges_expiry_order" CHECK ("otp_challenges"."expires_at" > "otp_challenges"."issued_at")
);
--> statement-breakpoint
CREATE TABLE "otp_send_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"phone_e164" text NOT NULL,
	"ip_hash" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" uuid NOT NULL,
	"permission_key" text NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_key_pk" PRIMARY KEY("role_id","permission_key")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"is_super" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"phone_e164" text NOT NULL,
	"phone_verified_at" timestamp with time zone,
	"given_name" text,
	"family_name" text,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"is_default_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_phone_e164_format" CHECK ("users"."phone_e164" ~ '^\+989[0-9]{9}$'),
	CONSTRAINT "users_default_admin_never_disabled" CHECK (NOT ("users"."is_default_admin" AND "users"."status" = 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "bottle_sizes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"size_ml" integer NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bottle_sizes_size_positive" CHECK ("bottle_sizes"."size_ml" > 0)
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name_en" text NOT NULL,
	"name_fa" text,
	"image_media_object_id" uuid,
	"image_alt_fa" text,
	"image_alt_en" text,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_name_en_not_blank" CHECK (btrim("brands"."name_en") <> ''),
	CONSTRAINT "brands_image_requires_alt" CHECK ("brands"."image_media_object_id" IS NULL OR (btrim(coalesce("brands"."image_alt_fa", '')) <> '' AND btrim(coalesce("brands"."image_alt_en", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "media_objects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"bucket" "media_bucket" NOT NULL,
	"object_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_objects_mime_allowed" CHECK ("media_objects"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "media_objects_size_limit" CHECK ("media_objects"."byte_size" > 0 AND "media_objects"."byte_size" <= 10485760),
	CONSTRAINT "media_objects_dimensions_positive" CHECK ("media_objects"."width" > 0 AND "media_objects"."height" > 0)
);
--> statement-breakpoint
CREATE TABLE "occasions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name_fa" text NOT NULL,
	"name_en" text NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "occasions_names_not_blank" CHECK (btrim("occasions"."name_fa") <> '' AND btrim("occasions"."name_en") <> '')
);
--> statement-breakpoint
CREATE TABLE "perfume_detail_rows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfume_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"label_fa" text NOT NULL,
	"value_fa" text NOT NULL,
	"label_en" text NOT NULL,
	"value_en" text NOT NULL,
	CONSTRAINT "perfume_detail_rows_position_nonnegative" CHECK ("perfume_detail_rows"."position" >= 0),
	CONSTRAINT "perfume_detail_rows_not_blank" CHECK (btrim("perfume_detail_rows"."label_fa") <> '' AND btrim("perfume_detail_rows"."value_fa") <> '' AND btrim("perfume_detail_rows"."label_en") <> '' AND btrim("perfume_detail_rows"."value_en") <> '')
);
--> statement-breakpoint
CREATE TABLE "perfume_images" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfume_id" uuid NOT NULL,
	"media_object_id" uuid NOT NULL,
	"alt_fa" text,
	"alt_en" text,
	"position" integer NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perfume_images_position_nonnegative" CHECK ("perfume_images"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "perfume_occasions" (
	"perfume_id" uuid NOT NULL,
	"occasion_id" uuid NOT NULL,
	CONSTRAINT "perfume_occasions_perfume_id_occasion_id_pk" PRIMARY KEY("perfume_id","occasion_id")
);
--> statement-breakpoint
CREATE TABLE "perfume_scent_notes" (
	"perfume_id" uuid NOT NULL,
	"scent_note_id" uuid NOT NULL,
	CONSTRAINT "perfume_scent_notes_perfume_id_scent_note_id_pk" PRIMARY KEY("perfume_id","scent_note_id")
);
--> statement-breakpoint
CREATE TABLE "perfume_size_prices" (
	"perfume_id" uuid NOT NULL,
	"bottle_size_id" uuid NOT NULL,
	"price_toman" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perfume_size_prices_perfume_id_bottle_size_id_pk" PRIMARY KEY("perfume_id","bottle_size_id"),
	CONSTRAINT "perfume_size_prices_positive" CHECK ("perfume_size_prices"."price_toman" > 0)
);
--> statement-breakpoint
CREATE TABLE "perfume_slugs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfume_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perfume_slugs_perfume_slug_unique" UNIQUE("perfume_id","slug"),
	CONSTRAINT "perfume_slugs_url_safe" CHECK ("perfume_slugs"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "perfumes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text,
	"name_fa" text,
	"name_en" text,
	"description_fa" text,
	"description_en" text,
	"brand_id" uuid,
	"gender" "perfume_gender",
	"temperature" "perfume_temperature",
	"status" "perfume_status" DEFAULT 'draft' NOT NULL,
	"availability" "perfume_availability" DEFAULT 'available' NOT NULL,
	"published_at" timestamp with time zone,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "perfumes_published_complete" CHECK ("perfumes"."status" <> 'published' OR (
        btrim(coalesce("perfumes"."slug", '')) <> ''
        AND btrim(coalesce("perfumes"."name_fa", '')) <> '' AND btrim(coalesce("perfumes"."name_en", '')) <> ''
        AND btrim(coalesce("perfumes"."description_fa", '')) <> '' AND btrim(coalesce("perfumes"."description_en", '')) <> ''
        AND "perfumes"."brand_id" IS NOT NULL AND "perfumes"."gender" IS NOT NULL AND "perfumes"."temperature" IS NOT NULL
        AND "perfumes"."published_at" IS NOT NULL
      ))
);
--> statement-breakpoint
CREATE TABLE "scent_notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name_fa" text NOT NULL,
	"name_en" text NOT NULL,
	"image_media_object_id" uuid,
	"image_alt_fa" text,
	"image_alt_en" text,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scent_notes_names_not_blank" CHECK (btrim("scent_notes"."name_fa") <> '' AND btrim("scent_notes"."name_en") <> ''),
	CONSTRAINT "scent_notes_image_requires_alt" CHECK ("scent_notes"."image_media_object_id" IS NULL OR (btrim(coalesce("scent_notes"."image_alt_fa", '')) <> '' AND btrim(coalesce("scent_notes"."image_alt_en", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"label" text,
	"province" text NOT NULL,
	"city" text NOT NULL,
	"postal_code" text NOT NULL,
	"address_text" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "addresses_postal_code_format" CHECK ("addresses"."postal_code" ~ '^[0-9]{10}$'),
	CONSTRAINT "addresses_required_text" CHECK (btrim("addresses"."province") <> '' AND btrim("addresses"."city") <> '' AND btrim("addresses"."address_text") <> '' AND btrim("addresses"."recipient_phone") <> '')
);
--> statement-breakpoint
CREATE TABLE "catalog_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" "catalog_event_kind" NOT NULL,
	"perfume_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"normalized_query" text,
	"event_day" date NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_events_query_matches_kind" CHECK (("catalog_events"."kind" = 'search_appearance') = ("catalog_events"."normalized_query" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "favorites" (
	"user_id" uuid NOT NULL,
	"perfume_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_user_id_perfume_id_pk" PRIMARY KEY("user_id","perfume_id")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"perfume_id" uuid NOT NULL,
	"ranking" smallint NOT NULL,
	"body" text NOT NULL,
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"moderation_reason" text,
	"moderated_by" uuid,
	"verified_at" timestamp with time zone,
	"moderated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_ranking_range" CHECK ("reviews"."ranking" BETWEEN 1 AND 5),
	CONSTRAINT "reviews_body_length" CHECK (btrim("reviews"."body") <> '' AND char_length("reviews"."body") <= 1000),
	CONSTRAINT "reviews_reason_required" CHECK ("reviews"."status" NOT IN ('rejected', 'hidden') OR btrim(coalesce("reviews"."moderation_reason", '')) <> ''),
	CONSTRAINT "reviews_verified_has_timestamp" CHECK ("reviews"."status" <> 'verified' OR "reviews"."verified_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"position" integer NOT NULL,
	"question_fa" text NOT NULL,
	"question_en" text NOT NULL,
	"answer_fa" text NOT NULL,
	"answer_en" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faqs_not_blank" CHECK (btrim("faqs"."question_fa") <> '' AND btrim("faqs"."question_en") <> '' AND btrim("faqs"."answer_fa") <> '' AND btrim("faqs"."answer_en") <> '')
);
--> statement-breakpoint
CREATE TABLE "policy_pages" (
	"key" "policy_page_key" PRIMARY KEY NOT NULL,
	"body_html_fa" text,
	"body_html_en" text,
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "policy_pages_published_has_both_locales" CHECK ("policy_pages"."published_at" IS NULL OR (btrim(coalesce("policy_pages"."body_html_fa", '')) <> '' AND btrim(coalesce("policy_pages"."body_html_en", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "shop_about" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"excerpt_fa" text,
	"excerpt_en" text,
	"body_html_fa" text,
	"body_html_en" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "shop_about_singleton" CHECK ("shop_about"."id" = 1),
	CONSTRAINT "shop_about_all_or_nothing" CHECK (("shop_about"."excerpt_fa" IS NULL AND "shop_about"."excerpt_en" IS NULL AND "shop_about"."body_html_fa" IS NULL AND "shop_about"."body_html_en" IS NULL)
        OR (btrim(coalesce("shop_about"."excerpt_fa", '')) <> '' AND btrim(coalesce("shop_about"."excerpt_en", '')) <> ''
        AND btrim(coalesce("shop_about"."body_html_fa", '')) <> '' AND btrim(coalesce("shop_about"."body_html_en", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "shop_contact" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"support_phone" text,
	"support_email" text,
	"business_hours_fa" text,
	"business_hours_en" text,
	"physical_address_fa" text,
	"physical_address_en" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "shop_contact_singleton" CHECK ("shop_contact"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "shop_contact_links" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"group" "contact_link_group" NOT NULL,
	"platform" text NOT NULL,
	"url" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_contact_links_url_scheme" CHECK ("shop_contact_links"."url" ~* '^https?://')
);
--> statement-breakpoint
CREATE TABLE "shop_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"delivery_fee_toman" bigint,
	"free_delivery_threshold_toman" bigint,
	"gift_wrap_fee_toman" bigint,
	"tracking_url_prefix" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "shop_settings_singleton" CHECK ("shop_settings"."id" = 1),
	CONSTRAINT "shop_settings_delivery_fee_nonnegative" CHECK ("shop_settings"."delivery_fee_toman" IS NULL OR "shop_settings"."delivery_fee_toman" >= 0),
	CONSTRAINT "shop_settings_threshold_positive" CHECK ("shop_settings"."free_delivery_threshold_toman" IS NULL OR "shop_settings"."free_delivery_threshold_toman" > 0),
	CONSTRAINT "shop_settings_gift_wrap_positive" CHECK ("shop_settings"."gift_wrap_fee_toman" IS NULL OR "shop_settings"."gift_wrap_fee_toman" > 0),
	CONSTRAINT "shop_settings_tracking_prefix_scheme" CHECK ("shop_settings"."tracking_url_prefix" IS NULL OR "shop_settings"."tracking_url_prefix" ~* '^https?://'),
	CONSTRAINT "shop_settings_revision_positive" CHECK ("shop_settings"."revision" >= 1)
);
--> statement-breakpoint
CREATE TABLE "checkout_quotes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"fingerprint" text NOT NULL,
	"total_toman" bigint NOT NULL,
	"settings_revision" integer NOT NULL,
	"locale" "locale" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkout_quotes_total_positive" CHECK ("checkout_quotes"."total_toman" > 0)
);
--> statement-breakpoint
CREATE TABLE "order_cancellation_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"status" "cancellation_request_status" DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"rejection_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_cancellation_requests_reason_not_blank" CHECK (btrim("order_cancellation_requests"."reason") <> ''),
	CONSTRAINT "order_cancellation_requests_decision_consistent" CHECK (("order_cancellation_requests"."status" = 'pending' AND "order_cancellation_requests"."decided_by" IS NULL AND "order_cancellation_requests"."decided_at" IS NULL)
        OR ("order_cancellation_requests"."status" <> 'pending' AND "order_cancellation_requests"."decided_by" IS NOT NULL AND "order_cancellation_requests"."decided_at" IS NOT NULL)),
	CONSTRAINT "order_cancellation_requests_rejection_reason" CHECK ("order_cancellation_requests"."status" <> 'rejected' OR btrim(coalesce("order_cancellation_requests"."rejection_reason", '')) <> '')
);
--> statement-breakpoint
CREATE TABLE "order_delivery_corrections" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"corrected_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"delivery_province" text NOT NULL,
	"delivery_city" text NOT NULL,
	"delivery_postal_code" text NOT NULL,
	"delivery_address_text" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_delivery_corrections_postal_code_format" CHECK ("order_delivery_corrections"."delivery_postal_code" ~ '^[0-9]{10}$'),
	CONSTRAINT "order_delivery_corrections_reason_not_blank" CHECK (btrim("order_delivery_corrections"."reason") <> '')
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"perfume_id" uuid NOT NULL,
	"bottle_size_id" uuid NOT NULL,
	"perfume_slug" text NOT NULL,
	"perfume_name_fa" text NOT NULL,
	"perfume_name_en" text NOT NULL,
	"size_ml" integer NOT NULL,
	"unit_price_toman" bigint NOT NULL,
	"quantity" smallint NOT NULL,
	"line_subtotal_toman" bigint NOT NULL,
	"image_media_object_id" uuid NOT NULL,
	"image_object_key" text NOT NULL,
	CONSTRAINT "order_items_quantity_range" CHECK ("order_items"."quantity" BETWEEN 1 AND 5),
	CONSTRAINT "order_items_unit_price_positive" CHECK ("order_items"."unit_price_toman" > 0),
	CONSTRAINT "order_items_subtotal_consistent" CHECK ("order_items"."line_subtotal_toman" = "order_items"."unit_price_toman" * "order_items"."quantity")
);
--> statement-breakpoint
CREATE TABLE "order_state_history" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"from_state" "order_state",
	"to_state" "order_state" NOT NULL,
	"actor_type" "actor_type" NOT NULL,
	"actor_user_id" uuid,
	"reason" text,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_state_history_actor_consistent" CHECK ("order_state_history"."actor_type" = 'system' OR "order_state_history"."actor_user_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_number" bigint GENERATED ALWAYS AS IDENTITY (sequence name "orders_order_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 100001 CACHE 1),
	"user_id" uuid NOT NULL,
	"state" "order_state" DEFAULT 'pending_payment' NOT NULL,
	"checkout_locale" "locale" NOT NULL,
	"purchaser_given_name" text NOT NULL,
	"purchaser_family_name" text NOT NULL,
	"purchaser_phone_snapshot" text NOT NULL,
	"extra_phone" text,
	"delivery_province" text NOT NULL,
	"delivery_city" text NOT NULL,
	"delivery_postal_code" text NOT NULL,
	"delivery_address_text" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"merchandise_subtotal_toman" bigint NOT NULL,
	"discount_code" text,
	"discount_percentage" smallint,
	"discount_qualifying_subtotal_toman" bigint,
	"discount_toman" bigint DEFAULT 0 NOT NULL,
	"delivery_base_fee_toman" bigint NOT NULL,
	"free_delivery_threshold_toman" bigint NOT NULL,
	"qualifying_subtotal_toman" bigint NOT NULL,
	"free_delivery_applied" boolean NOT NULL,
	"delivery_charge_toman" bigint NOT NULL,
	"gift_wrap_selected" boolean DEFAULT false NOT NULL,
	"gift_wrap_fee_toman" bigint DEFAULT 0 NOT NULL,
	"payable_total_toman" bigint NOT NULL,
	"paid_at" timestamp with time zone,
	"tracking_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_delivery_postal_code_format" CHECK ("orders"."delivery_postal_code" ~ '^[0-9]{10}$'),
	CONSTRAINT "orders_amounts_nonnegative" CHECK ("orders"."merchandise_subtotal_toman" > 0 AND "orders"."discount_toman" >= 0 AND "orders"."delivery_charge_toman" >= 0 AND "orders"."gift_wrap_fee_toman" >= 0),
	CONSTRAINT "orders_payable_total_consistent" CHECK ("orders"."payable_total_toman" = "orders"."merchandise_subtotal_toman" - "orders"."discount_toman" + "orders"."delivery_charge_toman" + "orders"."gift_wrap_fee_toman"),
	CONSTRAINT "orders_discount_not_above_subtotal" CHECK ("orders"."discount_toman" < "orders"."merchandise_subtotal_toman"),
	CONSTRAINT "orders_discount_snapshot_complete" CHECK (("orders"."discount_code" IS NULL AND "orders"."discount_percentage" IS NULL AND "orders"."discount_qualifying_subtotal_toman" IS NULL AND "orders"."discount_toman" = 0)
        OR ("orders"."discount_code" IS NOT NULL AND "orders"."discount_percentage" BETWEEN 1 AND 99 AND "orders"."discount_qualifying_subtotal_toman" IS NOT NULL)),
	CONSTRAINT "orders_gift_wrap_fee_matches_choice" CHECK ("orders"."gift_wrap_selected" OR "orders"."gift_wrap_fee_toman" = 0),
	CONSTRAINT "orders_free_delivery_consistent" CHECK (NOT "orders"."free_delivery_applied" OR "orders"."delivery_charge_toman" = 0),
	CONSTRAINT "orders_paid_at_matches_state" CHECK ("orders"."state" NOT IN ('paid', 'processing', 'shipped', 'delivered', 'refunded') OR "orders"."paid_at" IS NOT NULL),
	CONSTRAINT "orders_unpaid_terminal_states_have_no_paid_at" CHECK ("orders"."state" NOT IN ('pending_payment', 'expired') OR "orders"."paid_at" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"intent_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"sequence" smallint NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" "payment_attempt_status" DEFAULT 'created' NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"authority" text,
	"provider_reference" text,
	"amount_toman" bigint NOT NULL,
	"safe_response_code" text,
	"redirected_at" timestamp with time zone,
	"callback_received_at" timestamp with time zone,
	"verification_started_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_id_intent_amount_unique" UNIQUE("id","intent_id","amount_toman"),
	CONSTRAINT "payment_attempts_sequence_range" CHECK ("payment_attempts"."sequence" BETWEEN 1 AND 3),
	CONSTRAINT "payment_attempts_amount_positive" CHECK ("payment_attempts"."amount_toman" > 0),
	CONSTRAINT "payment_attempts_superseded_not_current" CHECK (NOT ("payment_attempts"."status" = 'superseded' AND "payment_attempts"."is_current")),
	CONSTRAINT "payment_attempts_succeeded_is_verified" CHECK ("payment_attempts"."status" <> 'succeeded' OR ("payment_attempts"."verified_at" IS NOT NULL AND "payment_attempts"."provider_reference" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" "payment_intent_kind" NOT NULL,
	"user_id" uuid NOT NULL,
	"order_id" uuid,
	"amount_toman" bigint NOT NULL,
	"status" "payment_intent_status" DEFAULT 'open' NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"redirect_count" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_intents_id_kind_unique" UNIQUE("id","kind"),
	CONSTRAINT "payment_intents_amount_positive" CHECK ("payment_intents"."amount_toman" > 0),
	CONSTRAINT "payment_intents_redirect_cap" CHECK ("payment_intents"."redirect_count" BETWEEN 0 AND 3),
	CONSTRAINT "payment_intents_order_link_matches_kind" CHECK (("payment_intents"."kind" = 'order') = ("payment_intents"."order_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "wallet_accounts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"posted_balance_toman" bigint DEFAULT 0 NOT NULL,
	"held_total_toman" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_accounts_posted_nonnegative" CHECK ("wallet_accounts"."posted_balance_toman" >= 0),
	CONSTRAINT "wallet_accounts_held_nonnegative" CHECK ("wallet_accounts"."held_total_toman" >= 0),
	CONSTRAINT "wallet_accounts_available_nonnegative" CHECK ("wallet_accounts"."posted_balance_toman" >= "wallet_accounts"."held_total_toman")
);
--> statement-breakpoint
CREATE TABLE "wallet_holds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"wallet_account_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"amount_toman" bigint NOT NULL,
	"status" "wallet_hold_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "wallet_holds_amount_positive" CHECK ("wallet_holds"."amount_toman" > 0),
	CONSTRAINT "wallet_holds_resolved_matches_status" CHECK (("wallet_holds"."status" = 'active') = ("wallet_holds"."resolved_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "wallet_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"wallet_account_id" uuid NOT NULL,
	"type" "wallet_ledger_entry_type" NOT NULL,
	"amount_toman" bigint NOT NULL,
	"balance_after_toman" bigint NOT NULL,
	"order_id" uuid,
	"payment_intent_id" uuid,
	"actor_user_id" uuid,
	"reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_ledger_entries_id_intent_amount_unique" UNIQUE("id","payment_intent_id","amount_toman"),
	CONSTRAINT "wallet_ledger_entries_amount_nonzero" CHECK ("wallet_ledger_entries"."amount_toman" <> 0),
	CONSTRAINT "wallet_ledger_entries_balance_after_nonnegative" CHECK ("wallet_ledger_entries"."balance_after_toman" >= 0),
	CONSTRAINT "wallet_ledger_entries_sign_matches_type" CHECK (("wallet_ledger_entries"."type" IN ('topup_credit', 'late_topup_credit', 'refund_credit') AND "wallet_ledger_entries"."amount_toman" > 0)
        OR ("wallet_ledger_entries"."type" = 'order_debit' AND "wallet_ledger_entries"."amount_toman" < 0)
        OR "wallet_ledger_entries"."type" = 'adjustment'),
	CONSTRAINT "wallet_ledger_entries_links_match_type" CHECK (("wallet_ledger_entries"."type" IN ('order_debit', 'refund_credit') AND "wallet_ledger_entries"."order_id" IS NOT NULL)
        OR ("wallet_ledger_entries"."type" IN ('topup_credit', 'late_topup_credit') AND "wallet_ledger_entries"."payment_intent_id" IS NOT NULL)
        OR ("wallet_ledger_entries"."type" = 'adjustment' AND "wallet_ledger_entries"."actor_user_id" IS NOT NULL AND btrim(coalesce("wallet_ledger_entries"."reason", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "order_refunds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"order_id" uuid NOT NULL,
	"amount_toman" bigint NOT NULL,
	"method" "refund_method" NOT NULL,
	"refund_destination_id" uuid,
	"approved_by" uuid NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_by" uuid,
	"completed_at" timestamp with time zone,
	"external_reference" text,
	"wallet_ledger_entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_refunds_amount_positive" CHECK ("order_refunds"."amount_toman" > 0),
	CONSTRAINT "order_refunds_wallet_has_no_destination" CHECK ("order_refunds"."method" <> 'wallet' OR "order_refunds"."refund_destination_id" IS NULL),
	CONSTRAINT "order_refunds_completion_consistent" CHECK (("order_refunds"."completed_at" IS NULL AND "order_refunds"."completed_by" IS NULL AND "order_refunds"."wallet_ledger_entry_id" IS NULL AND "order_refunds"."external_reference" IS NULL)
        OR ("order_refunds"."completed_at" IS NOT NULL AND "order_refunds"."completed_by" IS NOT NULL AND (
          ("order_refunds"."method" = 'wallet' AND "order_refunds"."wallet_ledger_entry_id" IS NOT NULL)
          OR ("order_refunds"."method" = 'bank_transfer' AND "order_refunds"."refund_destination_id" IS NOT NULL AND btrim(coalesce("order_refunds"."external_reference", '')) <> '')
        )))
);
--> statement-breakpoint
CREATE TABLE "payment_reconciliation_cases" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"payment_intent_id" uuid NOT NULL,
	"payment_attempt_id" uuid NOT NULL,
	"intent_kind" "payment_intent_kind" NOT NULL,
	"expected_amount_toman" bigint NOT NULL,
	"reason" "reconciliation_reason" NOT NULL,
	"status" "reconciliation_status" DEFAULT 'open' NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolution" "reconciliation_resolution",
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"evidence_reference" text,
	"resolution_reason" text,
	"confirmed_amount_toman" bigint,
	"amount_mismatch_reason" text,
	"wallet_ledger_entry_id" uuid,
	"refund_destination_id" uuid,
	"external_reference" text,
	CONSTRAINT "payment_reconciliation_cases_resolution_consistent" CHECK (("payment_reconciliation_cases"."status" = 'open' AND "payment_reconciliation_cases"."resolution" IS NULL AND "payment_reconciliation_cases"."resolved_by" IS NULL AND "payment_reconciliation_cases"."resolved_at" IS NULL AND "payment_reconciliation_cases"."wallet_ledger_entry_id" IS NULL)
        OR ("payment_reconciliation_cases"."status" = 'resolved' AND "payment_reconciliation_cases"."resolution" IS NOT NULL AND "payment_reconciliation_cases"."resolved_by" IS NOT NULL AND "payment_reconciliation_cases"."resolved_at" IS NOT NULL
            AND btrim(coalesce("payment_reconciliation_cases"."evidence_reference", '')) <> '' AND btrim(coalesce("payment_reconciliation_cases"."resolution_reason", '')) <> '')),
	CONSTRAINT "payment_reconciliation_cases_outcome_fields" CHECK ("payment_reconciliation_cases"."resolution" IS NULL
        OR ("payment_reconciliation_cases"."resolution" = 'wallet_credit' AND "payment_reconciliation_cases"."intent_kind" = 'wallet_topup' AND "payment_reconciliation_cases"."wallet_ledger_entry_id" IS NOT NULL AND "payment_reconciliation_cases"."confirmed_amount_toman" > 0)
        OR ("payment_reconciliation_cases"."resolution" = 'manual_return' AND "payment_reconciliation_cases"."refund_destination_id" IS NOT NULL AND "payment_reconciliation_cases"."confirmed_amount_toman" > 0
            AND btrim(coalesce("payment_reconciliation_cases"."external_reference", '')) <> '')
        OR ("payment_reconciliation_cases"."resolution" = 'no_funds_received' AND "payment_reconciliation_cases"."wallet_ledger_entry_id" IS NULL)),
	CONSTRAINT "payment_reconciliation_cases_mismatch_reason" CHECK ("payment_reconciliation_cases"."confirmed_amount_toman" IS NULL OR "payment_reconciliation_cases"."confirmed_amount_toman" = "payment_reconciliation_cases"."expected_amount_toman"
        OR btrim(coalesce("payment_reconciliation_cases"."amount_mismatch_reason", '')) <> '')
);
--> statement-breakpoint
CREATE TABLE "refund_destinations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "refund_destination_kind" NOT NULL,
	"envelope" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_destinations_envelope_not_empty" CHECK (octet_length("refund_destinations"."envelope") > 0)
);
--> statement-breakpoint
CREATE TABLE "discount_codes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" text NOT NULL,
	"percentage" smallint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"min_subtotal_toman" bigint,
	"max_redemptions" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_codes_code_trimmed" CHECK ("discount_codes"."code" = btrim("discount_codes"."code") AND "discount_codes"."code" <> ''),
	CONSTRAINT "discount_codes_percentage_range" CHECK ("discount_codes"."percentage" BETWEEN 1 AND 99),
	CONSTRAINT "discount_codes_window_order" CHECK ("discount_codes"."starts_at" < "discount_codes"."ends_at"),
	CONSTRAINT "discount_codes_min_subtotal_positive" CHECK ("discount_codes"."min_subtotal_toman" IS NULL OR "discount_codes"."min_subtotal_toman" > 0),
	CONSTRAINT "discount_codes_max_positive" CHECK ("discount_codes"."max_redemptions" IS NULL OR "discount_codes"."max_redemptions" > 0),
	CONSTRAINT "discount_codes_used_within_cap" CHECK ("discount_codes"."used_count" >= 0 AND ("discount_codes"."max_redemptions" IS NULL OR "discount_codes"."used_count" <= "discount_codes"."max_redemptions"))
);
--> statement-breakpoint
CREATE TABLE "discount_reservations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"discount_code_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" "discount_reservation_status" DEFAULT 'reserved' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "discount_reservations_resolved_matches_status" CHECK (("discount_reservations"."status" = 'reserved') = ("discount_reservations"."resolved_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "admin_notification_reads" (
	"notification_id" uuid NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_notification_reads_notification_id_admin_user_id_pk" PRIMARY KEY("notification_id","admin_user_id")
);
--> statement-breakpoint
CREATE TABLE "admin_telegram_bindings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"telegram_user_id" bigint NOT NULL,
	"chat_id" bigint NOT NULL,
	"phone_e164" text NOT NULL,
	"status" "telegram_binding_status" DEFAULT 'active' NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_telegram_bindings_end_matches_status" CHECK (("admin_telegram_bindings"."status" = 'active') = ("admin_telegram_bindings"."ended_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "notification_outbox" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"dedupe_key" text NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"event_key" text NOT NULL,
	"locale" "locale",
	"recipient" text,
	"tokens" text[],
	"source_entity_type" text NOT NULL,
	"source_entity_id" text NOT NULL,
	"notification_id" uuid,
	"status" "outbox_status" DEFAULT 'queued' NOT NULL,
	"attempt_count" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"leased_until" timestamp with time zone,
	"leased_by" text,
	"delivered_at" timestamp with time zone,
	"terminal_failed_at" timestamp with time zone,
	"last_failure_category" text,
	"payload_purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_outbox_attempts_range" CHECK ("notification_outbox"."attempt_count" BETWEEN 0 AND 5),
	CONSTRAINT "notification_outbox_token_limit" CHECK ("notification_outbox"."tokens" IS NULL OR cardinality("notification_outbox"."tokens") <= 3),
	CONSTRAINT "notification_outbox_status_timestamps" CHECK (("notification_outbox"."status" = 'delivered') = ("notification_outbox"."delivered_at" IS NOT NULL)
        AND ("notification_outbox"."status" = 'failed') = ("notification_outbox"."terminal_failed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"type" text NOT NULL,
	"required_permission" text NOT NULL,
	"source_entity_type" text NOT NULL,
	"source_entity_id" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "admin_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"outcome" "audit_outcome" NOT NULL,
	"change_summary" jsonb,
	"reason" text,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_audit_events_action_not_blank" CHECK (btrim("admin_audit_events"."action") <> '')
);
--> statement-breakpoint
CREATE TABLE "seed_versions" (
	"version" text PRIMARY KEY NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "otp_challenges" ADD CONSTRAINT "otp_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_permissions_key_fk" FOREIGN KEY ("permission_key") REFERENCES "public"."permissions"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_image_media_object_id_media_objects_id_fk" FOREIGN KEY ("image_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_detail_rows" ADD CONSTRAINT "perfume_detail_rows_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_images" ADD CONSTRAINT "perfume_images_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_images" ADD CONSTRAINT "perfume_images_media_object_id_media_objects_id_fk" FOREIGN KEY ("media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_occasions" ADD CONSTRAINT "perfume_occasions_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_occasions" ADD CONSTRAINT "perfume_occasions_occasion_id_occasions_id_fk" FOREIGN KEY ("occasion_id") REFERENCES "public"."occasions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_scent_notes" ADD CONSTRAINT "perfume_scent_notes_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_scent_notes" ADD CONSTRAINT "perfume_scent_notes_scent_note_id_scent_notes_id_fk" FOREIGN KEY ("scent_note_id") REFERENCES "public"."scent_notes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_size_prices" ADD CONSTRAINT "perfume_size_prices_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_size_prices" ADD CONSTRAINT "perfume_size_prices_bottle_size_id_bottle_sizes_id_fk" FOREIGN KEY ("bottle_size_id") REFERENCES "public"."bottle_sizes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfume_slugs" ADD CONSTRAINT "perfume_slugs_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfumes" ADD CONSTRAINT "perfumes_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfumes" ADD CONSTRAINT "perfumes_slug_owned_fk" FOREIGN KEY ("id","slug") REFERENCES "public"."perfume_slugs"("perfume_id","slug") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scent_notes" ADD CONSTRAINT "scent_notes_image_media_object_id_media_objects_id_fk" FOREIGN KEY ("image_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_events" ADD CONSTRAINT "catalog_events_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_moderated_by_users_id_fk" FOREIGN KEY ("moderated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_pages" ADD CONSTRAINT "policy_pages_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_about" ADD CONSTRAINT "shop_about_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_contact" ADD CONSTRAINT "shop_contact_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkout_quotes" ADD CONSTRAINT "checkout_quotes_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_cancellation_requests" ADD CONSTRAINT "order_cancellation_requests_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_cancellation_requests" ADD CONSTRAINT "order_cancellation_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_cancellation_requests" ADD CONSTRAINT "order_cancellation_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_delivery_corrections" ADD CONSTRAINT "order_delivery_corrections_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_delivery_corrections" ADD CONSTRAINT "order_delivery_corrections_corrected_by_users_id_fk" FOREIGN KEY ("corrected_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_bottle_size_id_bottle_sizes_id_fk" FOREIGN KEY ("bottle_size_id") REFERENCES "public"."bottle_sizes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_image_media_object_id_media_objects_id_fk" FOREIGN KEY ("image_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_state_history" ADD CONSTRAINT "order_state_history_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_state_history" ADD CONSTRAINT "order_state_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_intent_id_payment_intents_id_fk" FOREIGN KEY ("intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_holds" ADD CONSTRAINT "wallet_holds_wallet_account_id_wallet_accounts_id_fk" FOREIGN KEY ("wallet_account_id") REFERENCES "public"."wallet_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_holds" ADD CONSTRAINT "wallet_holds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_ledger_entries" ADD CONSTRAINT "wallet_ledger_entries_wallet_account_id_wallet_accounts_id_fk" FOREIGN KEY ("wallet_account_id") REFERENCES "public"."wallet_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_ledger_entries" ADD CONSTRAINT "wallet_ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_ledger_entries" ADD CONSTRAINT "wallet_ledger_entries_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_ledger_entries" ADD CONSTRAINT "wallet_ledger_entries_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_refund_destination_id_refund_destinations_id_fk" FOREIGN KEY ("refund_destination_id") REFERENCES "public"."refund_destinations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_completed_by_users_id_fk" FOREIGN KEY ("completed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_wallet_ledger_entry_id_wallet_ledger_entries_id_fk" FOREIGN KEY ("wallet_ledger_entry_id") REFERENCES "public"."wallet_ledger_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_wallet_ledger_entry_id_wallet_ledger_entries_id_fk" FOREIGN KEY ("wallet_ledger_entry_id") REFERENCES "public"."wallet_ledger_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_refund_destination_id_refund_destinations_id_fk" FOREIGN KEY ("refund_destination_id") REFERENCES "public"."refund_destinations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_attempt_fk" FOREIGN KEY ("payment_attempt_id","payment_intent_id","expected_amount_toman") REFERENCES "public"."payment_attempts"("id","intent_id","amount_toman") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_intent_fk" FOREIGN KEY ("payment_intent_id","intent_kind") REFERENCES "public"."payment_intents"("id","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD CONSTRAINT "payment_reconciliation_cases_ledger_fk" FOREIGN KEY ("wallet_ledger_entry_id","payment_intent_id","confirmed_amount_toman") REFERENCES "public"."wallet_ledger_entries"("id","payment_intent_id","amount_toman") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_destinations" ADD CONSTRAINT "refund_destinations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_reservations" ADD CONSTRAINT "discount_reservations_discount_code_id_discount_codes_id_fk" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_reservations" ADD CONSTRAINT "discount_reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_reservations" ADD CONSTRAINT "discount_reservations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_notification_reads" ADD CONSTRAINT "admin_notification_reads_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_notification_reads" ADD CONSTRAINT "admin_notification_reads_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_telegram_bindings" ADD CONSTRAINT "admin_telegram_bindings_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_required_permission_permissions_key_fk" FOREIGN KEY ("required_permission") REFERENCES "public"."permissions"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit_events" ADD CONSTRAINT "admin_audit_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_sessions_token_hash_unique" ON "auth_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_idx" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "otp_challenges_one_active_unique" ON "otp_challenges" USING btree ("phone_e164","purpose") WHERE "otp_challenges"."consumed_at" IS NULL AND "otp_challenges"."invalidated_at" IS NULL;--> statement-breakpoint
CREATE INDEX "otp_send_events_phone_sent_idx" ON "otp_send_events" USING btree ("phone_e164","sent_at");--> statement-breakpoint
CREATE INDEX "otp_send_events_ip_sent_idx" ON "otp_send_events" USING btree ("ip_hash","sent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_name_unique" ON "roles" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_single_super_unique" ON "roles" USING btree ("is_super") WHERE "roles"."is_super";--> statement-breakpoint
CREATE INDEX "user_roles_role_idx" ON "user_roles" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_phone_e164_unique" ON "users" USING btree ("phone_e164");--> statement-breakpoint
CREATE UNIQUE INDEX "users_single_default_admin_unique" ON "users" USING btree ("is_default_admin") WHERE "users"."is_default_admin";--> statement-breakpoint
CREATE UNIQUE INDEX "bottle_sizes_size_ml_unique" ON "bottle_sizes" USING btree ("size_ml");--> statement-breakpoint
CREATE INDEX "brands_search_trgm_idx" ON "brands" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "media_objects_bucket_key_unique" ON "media_objects" USING btree ("bucket","object_key");--> statement-breakpoint
CREATE INDEX "occasions_search_trgm_idx" ON "occasions" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "perfume_detail_rows_order_idx" ON "perfume_detail_rows" USING btree ("perfume_id","position","id");--> statement-breakpoint
CREATE INDEX "perfume_images_order_idx" ON "perfume_images" USING btree ("perfume_id","position","id");--> statement-breakpoint
CREATE UNIQUE INDEX "perfume_images_media_unique" ON "perfume_images" USING btree ("perfume_id","media_object_id");--> statement-breakpoint
CREATE UNIQUE INDEX "perfume_images_one_primary_unique" ON "perfume_images" USING btree ("perfume_id") WHERE "perfume_images"."is_primary";--> statement-breakpoint
CREATE INDEX "perfume_occasions_occasion_idx" ON "perfume_occasions" USING btree ("occasion_id");--> statement-breakpoint
CREATE INDEX "perfume_scent_notes_note_idx" ON "perfume_scent_notes" USING btree ("scent_note_id");--> statement-breakpoint
CREATE UNIQUE INDEX "perfume_slugs_slug_unique" ON "perfume_slugs" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "perfume_slugs_one_current_unique" ON "perfume_slugs" USING btree ("perfume_id") WHERE "perfume_slugs"."is_current";--> statement-breakpoint
CREATE UNIQUE INDEX "perfumes_slug_unique" ON "perfumes" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "perfumes_listing_idx" ON "perfumes" USING btree ("status","published_at" DESC NULLS LAST,"slug");--> statement-breakpoint
CREATE INDEX "perfumes_brand_idx" ON "perfumes" USING btree ("brand_id");--> statement-breakpoint
CREATE INDEX "perfumes_gender_idx" ON "perfumes" USING btree ("gender");--> statement-breakpoint
CREATE INDEX "perfumes_temperature_idx" ON "perfumes" USING btree ("temperature");--> statement-breakpoint
CREATE INDEX "perfumes_search_trgm_idx" ON "perfumes" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "scent_notes_search_trgm_idx" ON "scent_notes" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "addresses_user_idx" ON "addresses" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "addresses_one_default_per_user_unique" ON "addresses" USING btree ("user_id") WHERE "addresses"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_events_detail_view_daily_unique" ON "catalog_events" USING btree ("visitor_id","perfume_id","event_day") WHERE "catalog_events"."kind" = 'detail_view';--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_events_search_daily_unique" ON "catalog_events" USING btree ("visitor_id","perfume_id","normalized_query","event_day") WHERE "catalog_events"."kind" = 'search_appearance';--> statement-breakpoint
CREATE INDEX "catalog_events_perfume_time_idx" ON "catalog_events" USING btree ("perfume_id","occurred_at");--> statement-breakpoint
CREATE INDEX "catalog_events_time_idx" ON "catalog_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "favorites_user_recent_idx" ON "favorites" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "favorites_perfume_idx" ON "favorites" USING btree ("perfume_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_one_active_per_user_perfume_unique" ON "reviews" USING btree ("user_id","perfume_id") WHERE "reviews"."status" IN ('pending', 'verified');--> statement-breakpoint
CREATE INDEX "reviews_public_list_idx" ON "reviews" USING btree ("perfume_id","verified_at" DESC NULLS LAST,"created_at" DESC NULLS LAST,"id") WHERE "reviews"."status" = 'verified';--> statement-breakpoint
CREATE INDEX "reviews_moderation_queue_idx" ON "reviews" USING btree ("created_at") WHERE "reviews"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "faqs_order_idx" ON "faqs" USING btree ("position","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_contact_links_platform_unique" ON "shop_contact_links" USING btree ("group","platform");--> statement-breakpoint
CREATE UNIQUE INDEX "checkout_quotes_token_hash_unique" ON "checkout_quotes" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "checkout_quotes_order_unique" ON "checkout_quotes" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "checkout_quotes_user_idx" ON "checkout_quotes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "checkout_quotes_expiry_idx" ON "checkout_quotes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "order_cancellation_requests_one_pending_unique" ON "order_cancellation_requests" USING btree ("order_id") WHERE "order_cancellation_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "order_cancellation_requests_order_idx" ON "order_cancellation_requests" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_cancellation_requests_requested_by_idx" ON "order_cancellation_requests" USING btree ("requested_by");--> statement-breakpoint
CREATE INDEX "order_cancellation_requests_decided_by_idx" ON "order_cancellation_requests" USING btree ("decided_by");--> statement-breakpoint
CREATE INDEX "order_cancellation_requests_queue_idx" ON "order_cancellation_requests" USING btree ("created_at") WHERE "order_cancellation_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "order_delivery_corrections_order_idx" ON "order_delivery_corrections" USING btree ("order_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "order_items_line_unique" ON "order_items" USING btree ("order_id","perfume_id","bottle_size_id");--> statement-breakpoint
CREATE INDEX "order_items_perfume_idx" ON "order_items" USING btree ("perfume_id");--> statement-breakpoint
CREATE INDEX "order_items_media_idx" ON "order_items" USING btree ("image_media_object_id");--> statement-breakpoint
CREATE INDEX "order_state_history_order_idx" ON "order_state_history" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_order_number_unique" ON "orders" USING btree ("order_number");--> statement-breakpoint
CREATE INDEX "orders_user_recent_idx" ON "orders" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_state_recent_idx" ON "orders" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "orders_paid_at_idx" ON "orders" USING btree ("paid_at") WHERE "orders"."paid_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_intent_sequence_unique" ON "payment_attempts" USING btree ("intent_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_idempotency_key_unique" ON "payment_attempts" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_one_current_unique" ON "payment_attempts" USING btree ("intent_id") WHERE "payment_attempts"."is_current";--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_provider_authority_unique" ON "payment_attempts" USING btree ("provider","authority") WHERE "payment_attempts"."authority" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_provider_reference_unique" ON "payment_attempts" USING btree ("provider","provider_reference") WHERE "payment_attempts"."provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intents_order_unique" ON "payment_intents" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "payment_intents_open_deadline_idx" ON "payment_intents" USING btree ("deadline_at") WHERE "payment_intents"."status" = 'open';--> statement-breakpoint
CREATE INDEX "payment_intents_user_idx" ON "payment_intents" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_accounts_user_unique" ON "wallet_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_holds_order_unique" ON "wallet_holds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "wallet_holds_active_idx" ON "wallet_holds" USING btree ("wallet_account_id") WHERE "wallet_holds"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_ledger_entries_idempotency_key_unique" ON "wallet_ledger_entries" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_ledger_entries_one_order_debit_unique" ON "wallet_ledger_entries" USING btree ("order_id") WHERE "wallet_ledger_entries"."type" = 'order_debit';--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_ledger_entries_one_refund_credit_unique" ON "wallet_ledger_entries" USING btree ("order_id") WHERE "wallet_ledger_entries"."type" = 'refund_credit';--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_ledger_entries_one_topup_credit_unique" ON "wallet_ledger_entries" USING btree ("payment_intent_id") WHERE "wallet_ledger_entries"."type" IN ('topup_credit', 'late_topup_credit');--> statement-breakpoint
CREATE INDEX "wallet_ledger_entries_history_idx" ON "wallet_ledger_entries" USING btree ("wallet_account_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "order_refunds_order_unique" ON "order_refunds" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_refunds_ledger_entry_unique" ON "order_refunds" USING btree ("wallet_ledger_entry_id");--> statement-breakpoint
CREATE INDEX "order_refunds_approved_by_idx" ON "order_refunds" USING btree ("approved_by");--> statement-breakpoint
CREATE INDEX "order_refunds_pending_idx" ON "order_refunds" USING btree ("approved_at") WHERE "order_refunds"."completed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_reconciliation_cases_attempt_unique" ON "payment_reconciliation_cases" USING btree ("payment_attempt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_reconciliation_cases_ledger_entry_unique" ON "payment_reconciliation_cases" USING btree ("wallet_ledger_entry_id");--> statement-breakpoint
CREATE INDEX "payment_reconciliation_cases_open_idx" ON "payment_reconciliation_cases" USING btree ("opened_at") WHERE "payment_reconciliation_cases"."status" = 'open';--> statement-breakpoint
CREATE INDEX "payment_reconciliation_cases_intent_idx" ON "payment_reconciliation_cases" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "refund_destinations_user_idx" ON "refund_destinations" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_codes_code_lower_unique" ON "discount_codes" USING btree (lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "discount_reservations_order_unique" ON "discount_reservations" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_reservations_one_use_per_user_unique" ON "discount_reservations" USING btree ("discount_code_id","user_id") WHERE "discount_reservations"."status" IN ('reserved', 'consumed');--> statement-breakpoint
CREATE UNIQUE INDEX "admin_telegram_bindings_one_active_per_admin_unique" ON "admin_telegram_bindings" USING btree ("admin_user_id") WHERE "admin_telegram_bindings"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "admin_telegram_bindings_one_active_per_telegram_unique" ON "admin_telegram_bindings" USING btree ("telegram_user_id") WHERE "admin_telegram_bindings"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "notification_outbox_dedupe_key_unique" ON "notification_outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "notification_outbox_due_idx" ON "notification_outbox" USING btree ("next_attempt_at") WHERE "notification_outbox"."status" IN ('queued', 'claimed');--> statement-breakpoint
CREATE INDEX "notification_outbox_retention_idx" ON "notification_outbox" USING btree ("status","delivered_at","terminal_failed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_key_unique" ON "notifications" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "notifications_unresolved_idx" ON "notifications" USING btree ("required_permission","created_at" DESC NULLS LAST) WHERE "notifications"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "admin_audit_events_time_idx" ON "admin_audit_events" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_audit_events_entity_idx" ON "admin_audit_events" USING btree ("entity_type","entity_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_audit_events_actor_idx" ON "admin_audit_events" USING btree ("actor_user_id","created_at" DESC NULLS LAST);