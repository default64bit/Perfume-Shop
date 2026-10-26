CREATE TYPE "public"."media_purpose" AS ENUM('brand', 'scent-note', 'product');--> statement-breakpoint
ALTER TABLE "media_objects" ADD COLUMN "purpose" "media_purpose";--> statement-breakpoint
ALTER TABLE "media_objects" ADD COLUMN "uploaded_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "media_objects" ADD CONSTRAINT "media_objects_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_objects_uploader_idx" ON "media_objects" USING btree ("uploaded_by_user_id","created_at");