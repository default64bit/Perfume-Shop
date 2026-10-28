CREATE TYPE "public"."promotion_target_kind" AS ENUM('all', 'perfume', 'brand', 'note', 'occasion', 'gender', 'temperature');--> statement-breakpoint
ALTER TYPE "public"."media_purpose" ADD VALUE 'promotion';--> statement-breakpoint
CREATE TABLE "promotion_targets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"promotion_id" uuid NOT NULL,
	"target_kind" "promotion_target_kind" NOT NULL,
	"perfume_id" uuid,
	"brand_id" uuid,
	"scent_note_id" uuid,
	"occasion_id" uuid,
	"gender" "perfume_gender",
	"temperature" "perfume_temperature",
	CONSTRAINT "promotion_targets_one_column" CHECK ((
        ("promotion_targets"."target_kind" = 'perfume' AND "promotion_targets"."perfume_id" IS NOT NULL AND "promotion_targets"."brand_id" IS NULL AND "promotion_targets"."scent_note_id" IS NULL AND "promotion_targets"."occasion_id" IS NULL AND "promotion_targets"."gender" IS NULL AND "promotion_targets"."temperature" IS NULL)
        OR ("promotion_targets"."target_kind" = 'brand' AND "promotion_targets"."brand_id" IS NOT NULL AND "promotion_targets"."perfume_id" IS NULL AND "promotion_targets"."scent_note_id" IS NULL AND "promotion_targets"."occasion_id" IS NULL AND "promotion_targets"."gender" IS NULL AND "promotion_targets"."temperature" IS NULL)
        OR ("promotion_targets"."target_kind" = 'note' AND "promotion_targets"."scent_note_id" IS NOT NULL AND "promotion_targets"."perfume_id" IS NULL AND "promotion_targets"."brand_id" IS NULL AND "promotion_targets"."occasion_id" IS NULL AND "promotion_targets"."gender" IS NULL AND "promotion_targets"."temperature" IS NULL)
        OR ("promotion_targets"."target_kind" = 'occasion' AND "promotion_targets"."occasion_id" IS NOT NULL AND "promotion_targets"."perfume_id" IS NULL AND "promotion_targets"."brand_id" IS NULL AND "promotion_targets"."scent_note_id" IS NULL AND "promotion_targets"."gender" IS NULL AND "promotion_targets"."temperature" IS NULL)
        OR ("promotion_targets"."target_kind" = 'gender' AND "promotion_targets"."gender" IS NOT NULL AND "promotion_targets"."perfume_id" IS NULL AND "promotion_targets"."brand_id" IS NULL AND "promotion_targets"."scent_note_id" IS NULL AND "promotion_targets"."occasion_id" IS NULL AND "promotion_targets"."temperature" IS NULL)
        OR ("promotion_targets"."target_kind" = 'temperature' AND "promotion_targets"."temperature" IS NOT NULL AND "promotion_targets"."perfume_id" IS NULL AND "promotion_targets"."brand_id" IS NULL AND "promotion_targets"."scent_note_id" IS NULL AND "promotion_targets"."occasion_id" IS NULL AND "promotion_targets"."gender" IS NULL)
      ))
);
--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "subtitle_fa" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "subtitle_en" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "show_in_marquee" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "show_as_banner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_media_object_id" uuid;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_alt_fa" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "image_alt_en" text;--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "target_kind" "promotion_target_kind" DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_id_target_kind_uq" UNIQUE("id","target_kind");--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_scent_note_id_scent_notes_id_fk" FOREIGN KEY ("scent_note_id") REFERENCES "public"."scent_notes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_occasion_id_occasions_id_fk" FOREIGN KEY ("occasion_id") REFERENCES "public"."occasions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_targets" ADD CONSTRAINT "promotion_targets_promotion_kind_fk" FOREIGN KEY ("promotion_id","target_kind") REFERENCES "public"."promotions"("id","target_kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "promotion_targets_perfume_idx" ON "promotion_targets" USING btree ("perfume_id") WHERE "promotion_targets"."perfume_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "promotion_targets_brand_idx" ON "promotion_targets" USING btree ("brand_id") WHERE "promotion_targets"."brand_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "promotion_targets_note_idx" ON "promotion_targets" USING btree ("scent_note_id") WHERE "promotion_targets"."scent_note_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "promotion_targets_occasion_idx" ON "promotion_targets" USING btree ("occasion_id") WHERE "promotion_targets"."occasion_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_perfume_uq" ON "promotion_targets" USING btree ("promotion_id","perfume_id") WHERE "promotion_targets"."perfume_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_brand_uq" ON "promotion_targets" USING btree ("promotion_id","brand_id") WHERE "promotion_targets"."brand_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_note_uq" ON "promotion_targets" USING btree ("promotion_id","scent_note_id") WHERE "promotion_targets"."scent_note_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_occasion_uq" ON "promotion_targets" USING btree ("promotion_id","occasion_id") WHERE "promotion_targets"."occasion_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_gender_uq" ON "promotion_targets" USING btree ("promotion_id") WHERE "promotion_targets"."target_kind" = 'gender';--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_targets_temperature_uq" ON "promotion_targets" USING btree ("promotion_id") WHERE "promotion_targets"."target_kind" = 'temperature';--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_image_media_object_id_media_objects_id_fk" FOREIGN KEY ("image_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_subtitles" CHECK (("promotions"."subtitle_fa" IS NULL AND "promotions"."subtitle_en" IS NULL) OR (btrim("promotions"."subtitle_fa") = "promotions"."subtitle_fa" AND btrim("promotions"."subtitle_en") = "promotions"."subtitle_en" AND char_length("promotions"."subtitle_fa") BETWEEN 1 AND 120 AND char_length("promotions"."subtitle_en") BETWEEN 1 AND 120));--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_image" CHECK (("promotions"."image_media_object_id" IS NULL AND "promotions"."image_alt_fa" IS NULL AND "promotions"."image_alt_en" IS NULL) OR ("promotions"."image_media_object_id" IS NOT NULL AND btrim(coalesce("promotions"."image_alt_fa", '')) <> '' AND btrim(coalesce("promotions"."image_alt_en", '')) <> ''));