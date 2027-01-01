ALTER TABLE "photos" ADD COLUMN "full_kept" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "library_id" text;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_gone_has_no_link" CHECK ("photos"."library_id" is null or "photos"."stage" in ('uploading', 'kept'));