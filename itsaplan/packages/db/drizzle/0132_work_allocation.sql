-- Work allocation: who handed a project, initiative or issue out (assigned_by_user_id)
-- and who works on it (*_worker tables). The existing single fields stay and mirror
-- the first worker: issue.assignee_user_id and initiative.owner_user_id, so filters,
-- board groupings, column auto-assignment, templates, agents and webhooks keep
-- reading them unchanged.
--
-- Re-runnable, like 0129: every statement is guarded and the backfills only insert
-- rows that are missing.

ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "assigned_by_user_id" text;--> statement-breakpoint
ALTER TABLE "initiative" ADD COLUMN IF NOT EXISTS "assigned_by_user_id" text;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN IF NOT EXISTS "assigned_by_user_id" text;--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_assigned_by_user_id_user_id_fk') THEN
    ALTER TABLE "project" ADD CONSTRAINT "project_assigned_by_user_id_user_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'initiative_assigned_by_user_id_user_id_fk') THEN
    ALTER TABLE "initiative" ADD CONSTRAINT "initiative_assigned_by_user_id_user_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_assigned_by_user_id_user_id_fk') THEN
    ALTER TABLE "issue" ADD CONSTRAINT "issue_assigned_by_user_id_user_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "project_worker" (
	"project_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_worker_project_id_user_id_pk" PRIMARY KEY("project_id","user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "initiative_worker" (
	"initiative_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "initiative_worker_initiative_id_user_id_pk" PRIMARY KEY("initiative_id","user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "issue_worker" (
	"issue_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_worker_issue_id_user_id_pk" PRIMARY KEY("issue_id","user_id")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_worker_project_id_project_id_fk') THEN
    ALTER TABLE "project_worker" ADD CONSTRAINT "project_worker_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_worker_user_id_user_id_fk') THEN
    ALTER TABLE "project_worker" ADD CONSTRAINT "project_worker_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'initiative_worker_initiative_id_initiative_id_fk') THEN
    ALTER TABLE "initiative_worker" ADD CONSTRAINT "initiative_worker_initiative_id_initiative_id_fk" FOREIGN KEY ("initiative_id") REFERENCES "public"."initiative"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'initiative_worker_user_id_user_id_fk') THEN
    ALTER TABLE "initiative_worker" ADD CONSTRAINT "initiative_worker_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_worker_issue_id_issue_id_fk') THEN
    ALTER TABLE "issue_worker" ADD CONSTRAINT "issue_worker_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_worker_user_id_user_id_fk') THEN
    ALTER TABLE "issue_worker" ADD CONSTRAINT "issue_worker_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "project_worker_user_idx" ON "project_worker" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "initiative_worker_user_idx" ON "initiative_worker" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "issue_worker_user_idx" ON "issue_worker" USING btree ("user_id");--> statement-breakpoint

-- Backfill: the current assignee / owner becomes the first worker.
INSERT INTO "issue_worker" ("issue_id", "user_id", "position")
SELECT "id", "assignee_user_id", 0 FROM "issue" WHERE "assignee_user_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "initiative_worker" ("initiative_id", "user_id", "position")
SELECT "id", "owner_user_id", 0 FROM "initiative" WHERE "owner_user_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- Backfill: whoever created an issue or initiative handed it out. Read from the
-- 'created' activity entry; rows without one stay unset.
UPDATE "issue" i SET "assigned_by_user_id" = a."actor_user_id"
  FROM "issue_activity" a
 WHERE a."issue_id" = i."id" AND a."action" = 'created' AND a."actor_user_id" IS NOT NULL
   AND i."assigned_by_user_id" IS NULL
   AND EXISTS (SELECT 1 FROM "project_member" m WHERE m."project_id" = i."project_id" AND m."user_id" = a."actor_user_id");--> statement-breakpoint
UPDATE "initiative" n SET "assigned_by_user_id" = a."actor_user_id"
  FROM "issue_activity" a
 WHERE a."initiative_id" = n."id" AND a."action" = 'created' AND a."actor_user_id" IS NOT NULL
   AND n."assigned_by_user_id" IS NULL
   AND EXISTS (SELECT 1 FROM "project_member" m WHERE m."project_id" = n."project_id" AND m."user_id" = a."actor_user_id");--> statement-breakpoint

-- Backfill: a project's earliest owner handed it out; every other human member works
-- on it. Both are editable in Settings -> General afterwards.
UPDATE "project" p SET "assigned_by_user_id" = (
  SELECT m."user_id" FROM "project_member" m
   WHERE m."project_id" = p."id" AND m."role" = 'owner'
   ORDER BY m."created_at", m."user_id" LIMIT 1)
 WHERE p."assigned_by_user_id" IS NULL
   AND NOT EXISTS (SELECT 1 FROM "project_worker" w WHERE w."project_id" = p."id");--> statement-breakpoint
INSERT INTO "project_worker" ("project_id", "user_id", "position")
SELECT m."project_id", m."user_id",
       ROW_NUMBER() OVER (PARTITION BY m."project_id" ORDER BY m."created_at", m."user_id") - 1
  FROM "project_member" m
  JOIN "user" u ON u."id" = m."user_id"
  JOIN "project" p ON p."id" = m."project_id"
 WHERE u."email" NOT LIKE '%@agents.local'
   AND m."user_id" IS DISTINCT FROM p."assigned_by_user_id"
   AND NOT EXISTS (SELECT 1 FROM "project_worker" w WHERE w."project_id" = m."project_id")
ON CONFLICT DO NOTHING;
