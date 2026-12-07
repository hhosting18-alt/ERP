-- Timesheets (Zescorp, timesheet.patch).
--
-- timesheet_entry: minutes a person spent on one of their projects (a work item of
-- the "Project" type they are a working member of) on one day. Filled in from the
-- Timesheet button on the dashboard. Re-runnable: every statement is guarded.

CREATE TABLE IF NOT EXISTS "timesheet_entry" (
	"user_id" text NOT NULL,
	"issue_id" integer NOT NULL,
	"day" date NOT NULL,
	"minutes" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timesheet_entry_pk" PRIMARY KEY("user_id","issue_id","day"),
	CONSTRAINT "timesheet_entry_minutes_check" CHECK ("minutes" > 0 AND "minutes" <= 1440)
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timesheet_entry_user_id_user_id_fk') THEN
    ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timesheet_entry_issue_id_issue_id_fk') THEN
    ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "timesheet_entry_user_day_idx" ON "timesheet_entry" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timesheet_entry_issue_idx" ON "timesheet_entry" USING btree ("issue_id");
