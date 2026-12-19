CREATE TYPE "public"."blog_locale_status" AS ENUM('draft', 'published');--> statement-breakpoint
ALTER TYPE "public"."media_purpose" ADD VALUE 'blog';--> statement-breakpoint
CREATE TABLE "article_slugs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"article_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "article_slugs_article_slug_unique" UNIQUE("article_id","slug"),
	CONSTRAINT "article_slugs_url_safe" CHECK ("article_slugs"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("article_slugs"."slug") <= 120)
);
--> statement-breakpoint
CREATE TABLE "blog_article_media" (
	"article_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"media_object_id" uuid NOT NULL,
	CONSTRAINT "blog_article_media_article_id_locale_media_object_id_pk" PRIMARY KEY("article_id","locale","media_object_id"),
	CONSTRAINT "blog_article_media_locale_valid" CHECK ("blog_article_media"."locale" IN ('fa', 'en'))
);
--> statement-breakpoint
CREATE TABLE "blog_article_perfumes" (
	"article_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"perfume_id" uuid NOT NULL,
	CONSTRAINT "blog_article_perfumes_article_id_locale_perfume_id_pk" PRIMARY KEY("article_id","locale","perfume_id"),
	CONSTRAINT "blog_article_perfumes_locale_valid" CHECK ("blog_article_perfumes"."locale" IN ('fa', 'en'))
);
--> statement-breakpoint
CREATE TABLE "blog_articles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text,
	"category_id" uuid,
	"cover_media_object_id" uuid,
	"ever_published" boolean DEFAULT false NOT NULL,
	"status_fa" "blog_locale_status" DEFAULT 'draft' NOT NULL,
	"title_fa" text,
	"short_description_fa" text,
	"seo_title_fa" text,
	"meta_description_fa" text,
	"cover_alt_fa" text,
	"body_fa" jsonb,
	"published_at_fa" timestamp with time zone,
	"content_updated_at_fa" timestamp with time zone,
	"status_en" "blog_locale_status" DEFAULT 'draft' NOT NULL,
	"title_en" text,
	"short_description_en" text,
	"seo_title_en" text,
	"meta_description_en" text,
	"cover_alt_en" text,
	"body_en" jsonb,
	"published_at_en" timestamp with time zone,
	"content_updated_at_en" timestamp with time zone,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_articles_slug_valid" CHECK ("blog_articles"."slug" IS NULL OR ("blog_articles"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("blog_articles"."slug") <= 120)),
	CONSTRAINT "blog_articles_at_least_one_title" CHECK (btrim(coalesce("blog_articles"."title_fa", '')) <> '' OR btrim(coalesce("blog_articles"."title_en", '')) <> ''),
	CONSTRAINT "blog_articles_fa_published_complete" CHECK ("blog_articles"."status_fa" <> 'published' OR (
        "blog_articles"."slug" IS NOT NULL
        AND "blog_articles"."category_id" IS NOT NULL
        AND "blog_articles"."cover_media_object_id" IS NOT NULL
        AND btrim(coalesce("blog_articles"."title_fa", '')) <> ''
        AND btrim(coalesce("blog_articles"."short_description_fa", '')) <> ''
        AND btrim(coalesce("blog_articles"."cover_alt_fa", '')) <> ''
        AND "blog_articles"."body_fa" IS NOT NULL
        AND "blog_articles"."published_at_fa" IS NOT NULL
        AND "blog_articles"."content_updated_at_fa" IS NOT NULL
        AND "blog_articles"."ever_published"
      )),
	CONSTRAINT "blog_articles_en_published_complete" CHECK ("blog_articles"."status_en" <> 'published' OR (
        "blog_articles"."slug" IS NOT NULL
        AND "blog_articles"."category_id" IS NOT NULL
        AND "blog_articles"."cover_media_object_id" IS NOT NULL
        AND btrim(coalesce("blog_articles"."title_en", '')) <> ''
        AND btrim(coalesce("blog_articles"."short_description_en", '')) <> ''
        AND btrim(coalesce("blog_articles"."cover_alt_en", '')) <> ''
        AND "blog_articles"."body_en" IS NOT NULL
        AND "blog_articles"."published_at_en" IS NOT NULL
        AND "blog_articles"."content_updated_at_en" IS NOT NULL
        AND "blog_articles"."ever_published"
      ))
);
--> statement-breakpoint
CREATE TABLE "blog_categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name_fa" text NOT NULL,
	"name_en" text NOT NULL,
	"slug" text NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_categories_name_fa_valid" CHECK (btrim("blog_categories"."name_fa") <> '' AND char_length("blog_categories"."name_fa") <= 80),
	CONSTRAINT "blog_categories_name_en_valid" CHECK (btrim("blog_categories"."name_en") <> '' AND char_length("blog_categories"."name_en") <= 80),
	CONSTRAINT "blog_categories_slug_valid" CHECK ("blog_categories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("blog_categories"."slug") <= 80)
);
--> statement-breakpoint
CREATE TABLE "blog_category_slugs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"category_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_category_slugs_category_slug_unique" UNIQUE("category_id","slug"),
	CONSTRAINT "blog_category_slugs_url_safe" CHECK ("blog_category_slugs"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("blog_category_slugs"."slug") <= 80)
);
--> statement-breakpoint
ALTER TABLE "article_slugs" ADD CONSTRAINT "article_slugs_article_id_blog_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."blog_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_article_media" ADD CONSTRAINT "blog_article_media_article_id_blog_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."blog_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_article_media" ADD CONSTRAINT "blog_article_media_media_object_id_media_objects_id_fk" FOREIGN KEY ("media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_article_perfumes" ADD CONSTRAINT "blog_article_perfumes_article_id_blog_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."blog_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_article_perfumes" ADD CONSTRAINT "blog_article_perfumes_perfume_id_perfumes_id_fk" FOREIGN KEY ("perfume_id") REFERENCES "public"."perfumes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_articles" ADD CONSTRAINT "blog_articles_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_articles" ADD CONSTRAINT "blog_articles_cover_media_object_id_media_objects_id_fk" FOREIGN KEY ("cover_media_object_id") REFERENCES "public"."media_objects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_articles" ADD CONSTRAINT "blog_articles_slug_owned_fk" FOREIGN KEY ("id","slug") REFERENCES "public"."article_slugs"("article_id","slug") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_categories" ADD CONSTRAINT "blog_categories_slug_owned_fk" FOREIGN KEY ("id","slug") REFERENCES "public"."blog_category_slugs"("category_id","slug") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_category_slugs" ADD CONSTRAINT "blog_category_slugs_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "article_slugs_slug_unique" ON "article_slugs" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "article_slugs_one_current_unique" ON "article_slugs" USING btree ("article_id") WHERE "article_slugs"."is_current";--> statement-breakpoint
CREATE INDEX "blog_article_media_media_idx" ON "blog_article_media" USING btree ("media_object_id");--> statement-breakpoint
CREATE INDEX "blog_article_perfumes_perfume_idx" ON "blog_article_perfumes" USING btree ("perfume_id");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_articles_slug_unique" ON "blog_articles" USING btree ("slug") WHERE "blog_articles"."slug" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "blog_articles_search_trgm_idx" ON "blog_articles" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "blog_articles_category_idx" ON "blog_articles" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "blog_articles_cover_media_idx" ON "blog_articles" USING btree ("cover_media_object_id") WHERE "blog_articles"."cover_media_object_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "blog_articles_fa_listing_idx" ON "blog_articles" USING btree ("published_at_fa" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "blog_articles"."status_fa" = 'published';--> statement-breakpoint
CREATE INDEX "blog_articles_en_listing_idx" ON "blog_articles" USING btree ("published_at_en" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "blog_articles"."status_en" = 'published';--> statement-breakpoint
CREATE INDEX "blog_articles_fa_category_listing_idx" ON "blog_articles" USING btree ("category_id","published_at_fa" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "blog_articles"."status_fa" = 'published';--> statement-breakpoint
CREATE INDEX "blog_articles_en_category_listing_idx" ON "blog_articles" USING btree ("category_id","published_at_en" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "blog_articles"."status_en" = 'published';--> statement-breakpoint
CREATE INDEX "blog_articles_updated_idx" ON "blog_articles" USING btree ("updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "blog_categories_search_trgm_idx" ON "blog_categories" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "blog_categories_name_en_unique" ON "blog_categories" USING btree (lower(btrim("name_en")));--> statement-breakpoint
CREATE UNIQUE INDEX "blog_categories_slug_unique" ON "blog_categories" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_category_slugs_slug_unique" ON "blog_category_slugs" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_category_slugs_one_current_unique" ON "blog_category_slugs" USING btree ("category_id") WHERE "blog_category_slugs"."is_current";--> statement-breakpoint
-- Defer the composite slug-ownership check on `blog_categories` until commit so creating a category
-- (whose `slug` is NOT NULL) and its initial `blog_category_slugs` row can happen as two statements
-- inside one transaction, while still rejecting any unowned slug at commit and keeping ON DELETE
-- RESTRICT on direct deletion of the current slug row.
ALTER TABLE "blog_categories" ALTER CONSTRAINT "blog_categories_slug_owned_fk" DEFERRABLE INITIALLY DEFERRED;
