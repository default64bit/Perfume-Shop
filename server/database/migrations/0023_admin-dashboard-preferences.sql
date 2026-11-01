CREATE TABLE "admin_dashboard_preferences" (
	"admin_user_id" uuid PRIMARY KEY NOT NULL,
	"arrangement" jsonb,
	"ranges" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"chart_style" text DEFAULT 'soft' NOT NULL,
	"arrangement_updated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_dashboard_preferences_chart_style" CHECK ("admin_dashboard_preferences"."chart_style" IN ('soft', 'glow', 'pro'))
);
--> statement-breakpoint
ALTER TABLE "admin_dashboard_preferences" ADD CONSTRAINT "admin_dashboard_preferences_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;