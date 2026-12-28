CREATE TABLE "change_counters" (
	"owner_id" text PRIMARY KEY NOT NULL,
	"last" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"owner_id" text NOT NULL,
	"id" uuid NOT NULL,
	"name" text,
	"timing" jsonb,
	"words" text,
	"version" bigint NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone,
	"deleted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "entries_owner_id_id_pk" PRIMARY KEY("owner_id","id"),
	CONSTRAINT "entries_owner_version_unique" UNIQUE("owner_id","version"),
	CONSTRAINT "entries_deleted_is_empty" CHECK (case when "entries"."deleted"
        then "entries"."name" is null and "entries"."timing" is null and "entries"."words" is null and "entries"."created_at" is null
        else "entries"."name" is not null and "entries"."timing" is not null and "entries"."created_at" is not null end)
);
--> statement-breakpoint
ALTER TABLE "change_counters" ADD CONSTRAINT "change_counters_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;