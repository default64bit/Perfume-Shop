CREATE TYPE "public"."contact_message_status" AS ENUM('new', 'handled');--> statement-breakpoint
CREATE TABLE "contact_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid,
	"given_name" text,
	"family_name" text,
	"phone_e164" text,
	"body" text,
	"locale" "locale" NOT NULL,
	"ip_hash" text,
	"token_id" text NOT NULL,
	"status" "contact_message_status" DEFAULT 'new' NOT NULL,
	"handled_at" timestamp with time zone,
	"handled_by" uuid,
	"personal_purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contact_messages_handled_consistent" CHECK (("contact_messages"."status" = 'new' AND "contact_messages"."handled_at" IS NULL AND "contact_messages"."handled_by" IS NULL)
        OR ("contact_messages"."status" = 'handled' AND "contact_messages"."handled_at" IS NOT NULL AND "contact_messages"."handled_by" IS NOT NULL)),
	CONSTRAINT "contact_messages_personal_until_purged" CHECK ("contact_messages"."personal_purged_at" IS NOT NULL
        OR ("contact_messages"."given_name" IS NOT NULL AND "contact_messages"."family_name" IS NOT NULL AND "contact_messages"."phone_e164" IS NOT NULL AND "contact_messages"."body" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "contact_messages" ADD CONSTRAINT "contact_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_messages" ADD CONSTRAINT "contact_messages_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contact_messages_token_id_unique" ON "contact_messages" USING btree ("token_id");--> statement-breakpoint
CREATE INDEX "contact_messages_status_created_idx" ON "contact_messages" USING btree ("status","created_at","id");--> statement-breakpoint
CREATE INDEX "contact_messages_ip_hash_created_idx" ON "contact_messages" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "contact_messages_phone_created_idx" ON "contact_messages" USING btree ("phone_e164","created_at");--> statement-breakpoint
CREATE INDEX "contact_messages_user_created_idx" ON "contact_messages" USING btree ("user_id","created_at") WHERE "contact_messages"."user_id" IS NOT NULL;