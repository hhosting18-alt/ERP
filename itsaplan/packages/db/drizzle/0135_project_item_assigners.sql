-- Simple Dashboard, second version (Zescorp). The cards are work items of the
-- "Project" type (Assist Tech, Paakashaala, ...), not ERP projects, and several
-- people can have handed one out. issue.assigned_by_user_id stays and mirrors the
-- first of them, so activity, filters, agents and webhooks keep reading it.
--
-- The ERP-project columns and project_assigner from 0134 stay; nothing reads the
-- stage/priority/dates on the Simple Dashboard any more.
--
-- Re-runnable: every statement is guarded and the backfill only inserts missing rows.

CREATE TABLE IF NOT EXISTS "issue_assigner" (
	"issue_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_assigner_issue_id_user_id_pk" PRIMARY KEY("issue_id","user_id")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_assigner_issue_id_issue_id_fk') THEN
    ALTER TABLE "issue_assigner" ADD CONSTRAINT "issue_assigner_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_assigner_user_id_user_id_fk') THEN
    ALTER TABLE "issue_assigner" ADD CONSTRAINT "issue_assigner_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "issue_assigner_user_idx" ON "issue_assigner" USING btree ("user_id");--> statement-breakpoint

INSERT INTO "issue_assigner" ("issue_id", "user_id", "position")
SELECT "id", "assigned_by_user_id", 0 FROM "issue" WHERE "assigned_by_user_id" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Progress typed in by hand on the Simple Dashboard, 0-100, for a workspace whose
-- "Project" type has no "Progress" field of its own. Where that field exists (the
-- Agency template), the dashboard reads and writes the field instead.
ALTER TABLE "issue" ADD COLUMN IF NOT EXISTS "progress" integer;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_progress_check') THEN
    ALTER TABLE "issue" ADD CONSTRAINT "issue_progress_check"
      CHECK ("progress" IS NULL OR ("progress" >= 0 AND "progress" <= 100));
  END IF;
END $$;
