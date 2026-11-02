-- Existing orders are backfilled losslessly: the list price equals the price paid, the savings are zero and the
-- Promotion columns stay empty. The columns are added nullable, filled, then made NOT NULL.
ALTER TABLE "order_items" ADD COLUMN "list_unit_price_toman" bigint;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "promotion_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "promotion_title_fa" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "promotion_title_en" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "promotion_percentage" smallint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "list_subtotal_toman" bigint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "promotion_savings_toman" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "order_items" SET "list_unit_price_toman" = "unit_price_toman";--> statement-breakpoint
UPDATE "orders" SET "list_subtotal_toman" = "merchandise_subtotal_toman";--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "list_unit_price_toman" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "list_subtotal_toman" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_items_promotion_idx" ON "order_items" USING btree ("promotion_id") WHERE "order_items"."promotion_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_promotion_snapshot" CHECK (("order_items"."promotion_id" IS NULL AND "order_items"."promotion_title_fa" IS NULL AND "order_items"."promotion_title_en" IS NULL AND "order_items"."promotion_percentage" IS NULL AND "order_items"."list_unit_price_toman" = "order_items"."unit_price_toman")
        OR ("order_items"."promotion_id" IS NOT NULL AND "order_items"."promotion_title_fa" IS NOT NULL AND "order_items"."promotion_title_en" IS NOT NULL AND "order_items"."promotion_percentage" BETWEEN 1 AND 99
          AND "order_items"."unit_price_toman" = "order_items"."list_unit_price_toman" - floor("order_items"."list_unit_price_toman" * "order_items"."promotion_percentage" / 100)));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_promotion_savings_consistent" CHECK ("orders"."promotion_savings_toman" >= 0 AND "orders"."list_subtotal_toman" - "orders"."merchandise_subtotal_toman" = "orders"."promotion_savings_toman");