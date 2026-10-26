ALTER TABLE "order_delivery_corrections" ADD COLUMN "recipient_given_name" text;--> statement-breakpoint
ALTER TABLE "order_delivery_corrections" ADD COLUMN "recipient_family_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_given_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recipient_family_name" text;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD COLUMN "transferred_on" date;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD COLUMN "return_details_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_reconciliation_cases" ADD COLUMN "transferred_on" date;--> statement-breakpoint
CREATE INDEX "orders_user_state_idx" ON "orders" USING btree ("user_id","state");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "orders_purchaser_phone_idx" ON "orders" USING btree ("purchaser_phone_snapshot");--> statement-breakpoint
CREATE INDEX "orders_recipient_phone_idx" ON "orders" USING btree ("recipient_phone");--> statement-breakpoint
CREATE INDEX "orders_paid_queue_idx" ON "orders" USING btree ("created_at","id") WHERE "orders"."state" = 'paid';