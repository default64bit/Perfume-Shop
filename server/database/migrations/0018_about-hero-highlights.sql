ALTER TYPE "public"."media_purpose" ADD VALUE 'about';--> statement-breakpoint
CREATE TABLE "shop_about_highlights" (
	"position" smallint PRIMARY KEY NOT NULL,
	"title_fa" text NOT NULL,
	"title_en" text NOT NULL,
	"line_fa" text NOT NULL,
	"line_en" text NOT NULL,
	CONSTRAINT "shop_about_highlights_position" CHECK ("shop_about_highlights"."position" BETWEEN 1 AND 3),
	CONSTRAINT "shop_about_highlights_texts" CHECK (btrim("shop_about_highlights"."title_fa") <> '' AND btrim("shop_about_highlights"."title_en") <> '' AND btrim("shop_about_highlights"."line_fa") <> '' AND btrim("shop_about_highlights"."line_en") <> ''
        AND char_length("shop_about_highlights"."title_fa") <= 40 AND char_length("shop_about_highlights"."title_en") <= 40 AND char_length("shop_about_highlights"."line_fa") <= 120 AND char_length("shop_about_highlights"."line_en") <= 120)
);
--> statement-breakpoint
ALTER TABLE "shop_about" ADD COLUMN "hero_image_media_object_id" uuid;--> statement-breakpoint
ALTER TABLE "shop_about" ADD COLUMN "hero_image_alt_fa" text;--> statement-breakpoint
ALTER TABLE "shop_about" ADD COLUMN "hero_image_alt_en" text;--> statement-breakpoint
ALTER TABLE "shop_about" ADD CONSTRAINT "shop_about_hero_image_media_object_id_media_objects_id_fk" FOREIGN KEY ("hero_image_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_about" ADD CONSTRAINT "shop_about_hero_requires_alt" CHECK ("shop_about"."hero_image_media_object_id" IS NULL OR (btrim(coalesce("shop_about"."hero_image_alt_fa", '')) <> '' AND btrim(coalesce("shop_about"."hero_image_alt_en", '')) <> ''));