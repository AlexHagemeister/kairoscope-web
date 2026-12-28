CREATE TABLE "photos" (
	"owner_id" text NOT NULL,
	"id" uuid NOT NULL,
	"stage" text NOT NULL,
	"entry_id" uuid,
	"place" double precision,
	"taken" jsonb,
	"type" text,
	"bytes" integer,
	"width" integer,
	"height" integer,
	"version" bigint,
	"changed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone,
	"links_until" timestamp with time zone,
	"files_to_erase" boolean DEFAULT false NOT NULL,
	CONSTRAINT "photos_owner_id_id_pk" PRIMARY KEY("owner_id","id"),
	CONSTRAINT "photos_owner_version_unique" UNIQUE("owner_id","version"),
	CONSTRAINT "photos_stage_fits" CHECK (case
        when "photos"."stage" in ('uploading', 'kept') then
          "photos"."entry_id" is not null and "photos"."place" is not null and "photos"."type" is not null and "photos"."bytes" is not null
          and "photos"."width" is not null and "photos"."height" is not null and "photos"."created_at" is not null
          and "photos"."links_until" is not null and not "photos"."files_to_erase" and ("photos"."version" is not null) = ("photos"."stage" = 'kept')
        when "photos"."stage" in ('deleted', 'abandoned') then
          "photos"."entry_id" is null and "photos"."place" is null and "photos"."taken" is null and "photos"."type" is null and "photos"."bytes" is null
          and "photos"."width" is null and "photos"."height" is null and "photos"."created_at" is null
          and ("photos"."version" is not null) = ("photos"."stage" = 'deleted')
        else false end)
);
--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_owner_id_entry_id_entries_owner_id_id_fk" FOREIGN KEY ("owner_id","entry_id") REFERENCES "public"."entries"("owner_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photos_entry_idx" ON "photos" USING btree ("owner_id","entry_id");