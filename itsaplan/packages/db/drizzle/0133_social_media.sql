-- Postiz integration: project -> Postiz organization mapping, ERP user -> Postiz user
-- mapping, and the OAuth grants Postiz signs in with. The triggers mark a project for
-- re-sync whenever something that decides its Postiz member list changes, from any
-- process: project membership, a team role's matrix, a user's name/email/active flag,
-- or the project name. Re-runnable: every statement is guarded.

CREATE TABLE IF NOT EXISTS "project_social_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer,
	"postiz_organization_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"sync_requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"synced_at" timestamp with time zone,
	"synced_member_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_social_media_project_id_unique" UNIQUE("project_id"),
	CONSTRAINT "project_social_media_postiz_organization_id_unique" UNIQUE("postiz_organization_id"),
	CONSTRAINT "project_social_media_status_check" CHECK ("status" IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED', 'DISABLED', 'ARCHIVED'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_media_user" (
	"erp_user_id" text PRIMARY KEY NOT NULL,
	"postiz_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_media_user_postiz_user_id_unique" UNIQUE("postiz_user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_media_oauth_grant" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"user_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_media_oauth_grant_kind_check" CHECK ("kind" IN ('code', 'access'))
);--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_social_media_project_id_project_id_fk') THEN
    ALTER TABLE "project_social_media" ADD CONSTRAINT "project_social_media_project_id_project_id_fk"
      FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'social_media_user_erp_user_id_user_id_fk') THEN
    ALTER TABLE "social_media_user" ADD CONSTRAINT "social_media_user_erp_user_id_user_id_fk"
      FOREIGN KEY ("erp_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'social_media_oauth_grant_user_id_user_id_fk') THEN
    ALTER TABLE "social_media_oauth_grant" ADD CONSTRAINT "social_media_oauth_grant_user_id_user_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_social_media_due_idx" ON "project_social_media" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_media_oauth_grant_expires_idx" ON "social_media_oauth_grant" USING btree ("expires_at");--> statement-breakpoint

CREATE OR REPLACE FUNCTION social_media_member_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE project_social_media SET sync_requested_at = now(), next_attempt_at = LEAST(next_attempt_at, now())
   WHERE project_id IN (OLD.project_id, NEW.project_id);
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS project_member_social_media ON project_member;--> statement-breakpoint
CREATE TRIGGER project_member_social_media AFTER INSERT OR UPDATE OR DELETE ON project_member
  FOR EACH ROW EXECUTE FUNCTION social_media_member_changed();--> statement-breakpoint

CREATE OR REPLACE FUNCTION social_media_role_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE project_social_media psm SET sync_requested_at = now(), next_attempt_at = LEAST(psm.next_attempt_at, now())
    FROM project p
   WHERE p.id = psm.project_id AND p.team_id IN (OLD.team_id, NEW.team_id);
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS team_role_social_media ON team_role;--> statement-breakpoint
CREATE TRIGGER team_role_social_media AFTER UPDATE OF permissions, is_default OR DELETE ON team_role
  FOR EACH ROW EXECUTE FUNCTION social_media_role_changed();--> statement-breakpoint

CREATE OR REPLACE FUNCTION social_media_user_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE project_social_media SET sync_requested_at = now(), next_attempt_at = LEAST(next_attempt_at, now())
   WHERE project_id IN (SELECT project_id FROM project_member WHERE user_id = NEW.id);
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS user_social_media ON "user";--> statement-breakpoint
CREATE TRIGGER user_social_media AFTER UPDATE OF email, name, active ON "user"
  FOR EACH ROW EXECUTE FUNCTION social_media_user_changed();--> statement-breakpoint

CREATE OR REPLACE FUNCTION social_media_project_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE project_social_media SET sync_requested_at = now(), next_attempt_at = LEAST(next_attempt_at, now())
   WHERE project_id = NEW.id;
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS project_social_media_name ON project;--> statement-breakpoint
CREATE TRIGGER project_social_media_name AFTER UPDATE OF name ON project
  FOR EACH ROW EXECUTE FUNCTION social_media_project_changed();
