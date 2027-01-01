ALTER TABLE "photos" ADD COLUMN "full_kept" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "library_id" text;