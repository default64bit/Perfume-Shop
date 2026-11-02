ALTER TYPE "public"."outbox_status" ADD VALUE 'skipped';--> statement-breakpoint
CREATE TABLE "admin_notification_channel_preferences" (
	"admin_user_id" uuid NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_notification_channel_preferences_admin_user_id_channel_pk" PRIMARY KEY("admin_user_id","channel")
);
--> statement-breakpoint
CREATE TABLE "admin_notification_settings" (
	"admin_user_id" uuid PRIMARY KEY NOT NULL,
	"message_locale" "locale" DEFAULT 'fa' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_channel_health" (
	"channel" "notification_channel" PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'operational' NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_failure_category" text,
	"next_probe_at" timestamp with time zone,
	CONSTRAINT "notification_channel_health_status" CHECK ("notification_channel_health"."status" IN ('operational', 'degraded')),
	CONSTRAINT "notification_channel_health_failures_nonnegative" CHECK ("notification_channel_health"."consecutive_failures" >= 0)
);
--> statement-breakpoint
ALTER TABLE "notification_outbox" DROP CONSTRAINT "notification_outbox_status_timestamps";--> statement-breakpoint
DROP INDEX "notification_outbox_retention_idx";--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD COLUMN "recipient_user_id" uuid;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD COLUMN "skipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "tokens" text[];--> statement-breakpoint
ALTER TABLE "admin_notification_channel_preferences" ADD CONSTRAINT "admin_notification_channel_preferences_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_notification_settings" ADD CONSTRAINT "admin_notification_settings_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_outbox_recipient_user_idx" ON "notification_outbox" USING btree ("recipient_user_id");--> statement-breakpoint
CREATE INDEX "notification_outbox_retention_idx" ON "notification_outbox" USING btree ("status","delivered_at","terminal_failed_at","skipped_at");--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_status_timestamps" CHECK (("notification_outbox"."status" = 'delivered') = ("notification_outbox"."delivered_at" IS NOT NULL)
        AND ("notification_outbox"."status" = 'failed') = ("notification_outbox"."terminal_failed_at" IS NOT NULL)
        AND ("notification_outbox"."status"::text = 'skipped') = ("notification_outbox"."skipped_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_token_limit" CHECK ("notifications"."tokens" IS NULL OR cardinality("notifications"."tokens") <= 3);