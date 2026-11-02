DROP INDEX "order_state_history_to_state_idx";--> statement-breakpoint
DROP INDEX "payment_attempts_redirected_at_idx";--> statement-breakpoint
CREATE INDEX "orders_paid_report_idx" ON "orders" USING btree ("paid_at","id","payable_total_toman","user_id","delivery_province","discount_toman","merchandise_subtotal_toman","discount_code") WHERE "orders"."paid_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_created_report_idx" ON "orders" USING btree ("created_at","state","paid_at");--> statement-breakpoint
CREATE INDEX "orders_user_paid_idx" ON "orders" USING btree ("user_id","paid_at") WHERE "orders"."paid_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_state_history_to_state_idx" ON "order_state_history" USING btree ("to_state","created_at","order_id");--> statement-breakpoint
CREATE INDEX "payment_attempts_redirected_at_idx" ON "payment_attempts" USING btree ("redirected_at","intent_id","status","safe_response_code","sequence","callback_received_at");