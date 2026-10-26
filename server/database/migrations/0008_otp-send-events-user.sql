ALTER TABLE "otp_send_events" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "otp_send_events" ADD CONSTRAINT "otp_send_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "otp_send_events_user_sent_idx" ON "otp_send_events" USING btree ("user_id","sent_at");