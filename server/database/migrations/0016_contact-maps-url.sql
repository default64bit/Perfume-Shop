DROP INDEX "shop_contact_links_platform_unique";--> statement-breakpoint
ALTER TABLE "shop_contact" ADD COLUMN "maps_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "shop_contact_links_platform_unique" ON "shop_contact_links" USING btree ("group",lower("platform"));--> statement-breakpoint
ALTER TABLE "shop_contact" ADD CONSTRAINT "shop_contact_maps_url_scheme" CHECK ("shop_contact"."maps_url" IS NULL OR ("shop_contact"."maps_url" ~* '^https?://' AND char_length("shop_contact"."maps_url") <= 2000));