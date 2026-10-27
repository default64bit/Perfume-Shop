CREATE TABLE "promotions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title_fa" text NOT NULL,
	"title_en" text NOT NULL,
	"percentage" smallint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotions_titles" CHECK (btrim("promotions"."title_fa") = "promotions"."title_fa" AND btrim("promotions"."title_en") = "promotions"."title_en" AND char_length("promotions"."title_fa") BETWEEN 1 AND 60 AND char_length("promotions"."title_en") BETWEEN 1 AND 60),
	CONSTRAINT "promotions_percentage_range" CHECK ("promotions"."percentage" BETWEEN 1 AND 99),
	CONSTRAINT "promotions_window_order" CHECK ("promotions"."starts_at" < "promotions"."ends_at")
);
--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "promotions_window_idx" ON "promotions" USING btree ("enabled","starts_at","ends_at");