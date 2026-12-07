-- Simple Dashboard (Zescorp): every project the viewer belongs to, across teams, as
-- editable cards. Adds what a card shows that a project did not have yet, allows
-- several people to have handed a project out, and keeps each person's own choices
-- about their dashboards.
--
-- Re-runnable, like 0129-0133: every statement is guarded and the backfill only
-- inserts rows that are missing.

-- 1. What a project card shows: its stage (the board column), a priority and dates.
ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "stage" text DEFAULT 'planning' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "priority" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "start_date" date;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "due_date" date;--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_stage_check') THEN
    ALTER TABLE "project" ADD CONSTRAINT "project_stage_check"
      CHECK ("stage" IN ('planning', 'active', 'review', 'done'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_priority_check') THEN
    ALTER TABLE "project" ADD CONSTRAINT "project_priority_check"
      CHECK ("priority" IN ('none', 'low', 'medium', 'high', 'urgent'));
  END IF;
END $$;--> statement-breakpoint

-- 2. Several people can have handed a project out. project.assigned_by_user_id stays
-- and mirrors the first of them, the same way issue.assignee_user_id mirrors the
-- first worker, so everything that reads it keeps working.
CREATE TABLE IF NOT EXISTS "project_assigner" (
	"project_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_assigner_project_id_user_id_pk" PRIMARY KEY("project_id","user_id")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_assigner_project_id_project_id_fk') THEN
    ALTER TABLE "project_assigner" ADD CONSTRAINT "project_assigner_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_assigner_user_id_user_id_fk') THEN
    ALTER TABLE "project_assigner" ADD CONSTRAINT "project_assigner_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "project_assigner_user_idx" ON "project_assigner" USING btree ("user_id");--> statement-breakpoint

-- Backfill: today's single assigner becomes the first of the list.
INSERT INTO "project_assigner" ("project_id", "user_id", "position")
SELECT "id", "assigned_by_user_id", 0 FROM "project" WHERE "assigned_by_user_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- 3. Each person's own dashboard choices, per project: which dashboard opens first,
-- which tabs they hid, and whether the Simple Dashboard page shows in their sidebar.
-- Nobody else's dashboards change when one person flips these.
CREATE TABLE IF NOT EXISTS "user_dashboard_preference" (
	"user_id" text NOT NULL,
	"project_id" integer NOT NULL,
	"home_dashboard_id" integer,
	"hidden_dashboard_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"simple_dashboard_in_sidebar" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_dashboard_preference_user_id_project_id_pk" PRIMARY KEY("user_id","project_id")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_dashboard_preference_user_id_user_id_fk') THEN
    ALTER TABLE "user_dashboard_preference" ADD CONSTRAINT "user_dashboard_preference_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_dashboard_preference_project_id_project_id_fk') THEN
    ALTER TABLE "user_dashboard_preference" ADD CONSTRAINT "user_dashboard_preference_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_dashboard_preference_home_dashboard_fk') THEN
    ALTER TABLE "user_dashboard_preference" ADD CONSTRAINT "user_dashboard_preference_home_dashboard_fk" FOREIGN KEY ("home_dashboard_id") REFERENCES "public"."project_dashboard"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
