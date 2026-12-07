-- Per-person feature switches (Zescorp, admin-access.patch).
--
-- user_feature_grant: one row per person and feature, set by the instance admin in
-- god mode (Users, then a person, then Features). The first feature is
-- pricing_studio: the Pricing engine's Studio setup tab and its save.
--
-- Re-runnable, like 0129-0141: every statement is guarded.

CREATE TABLE IF NOT EXISTS "user_feature_grant" (
	"user_id" text NOT NULL,
	"feature" text NOT NULL,
	"granted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_feature_grant_pk" PRIMARY KEY("user_id","feature")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_feature_grant_user_id_user_id_fk') THEN
    ALTER TABLE "user_feature_grant" ADD CONSTRAINT "user_feature_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_feature_grant_granted_by_user_id_fk') THEN
    ALTER TABLE "user_feature_grant" ADD CONSTRAINT "user_feature_grant_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
