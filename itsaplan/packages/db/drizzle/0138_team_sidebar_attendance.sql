-- Team sidebar choice and the attendance register (Zescorp,
-- team-sidebar-attendance.patch).
--
-- 1. team.sidebar_layout: 'agency' (the One-Man Agency navigation: Quick Action,
--    Navigation) or 'standard' (Work items, Initiatives, Cycles, Docs, Notes). A
--    team made with New team asks, defaulting to 'agency' (set by the API); the
--    personal team every account gets at sign-up keeps the column default,
--    'standard'. Existing teams keep the sidebar they show today: a team whose
--    projects have the agency navigation installed becomes 'agency'. The backfill
--    runs only when the column is first added, so a re-run never overrides a choice.
-- 2. attendance_record, leave_request, company_holiday: one register per person.
--    Days are calendar days in India time (ATTENDANCE_TIMEZONE, default
--    Asia/Kolkata). Sundays are always off. A leave needs no approval.
--
-- Re-runnable, like 0129-0137: every statement is guarded.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team' AND column_name = 'sidebar_layout'
  ) THEN
    ALTER TABLE "team" ADD COLUMN "sidebar_layout" text DEFAULT 'standard' NOT NULL;
    UPDATE "team" t SET "sidebar_layout" = 'agency'
    WHERE EXISTS (
      SELECT 1 FROM "project" p
      JOIN "project_setting" s ON s."project_id" = p."id" AND s."key" = 'template'
      WHERE p."team_id" = t."id" AND jsonb_typeof(s."value"->'navigation') = 'array'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_sidebar_layout_check') THEN
    ALTER TABLE "team" ADD CONSTRAINT "team_sidebar_layout_check"
      CHECK ("sidebar_layout" IN ('agency', 'standard'));
  END IF;
END $$;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "attendance_record" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_out_at" timestamp with time zone,
	"source" text DEFAULT 'self' NOT NULL,
	"marked_by" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_record_user_id_day_pk" PRIMARY KEY("user_id","day"),
	CONSTRAINT "attendance_record_source_check" CHECK ("source" IN ('self', 'manager'))
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "leave_request" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"leave_type" text DEFAULT 'casual' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'approved' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_request_range_check" CHECK ("end_date" >= "start_date"),
	CONSTRAINT "leave_request_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled')),
	CONSTRAINT "leave_request_type_check" CHECK ("leave_type" IN ('casual', 'sick', 'earned', 'unpaid', 'other'))
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "company_holiday" (
	"day" date PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_record_user_id_user_id_fk') THEN
    ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_record_marked_by_user_id_fk') THEN
    ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_request_user_id_user_id_fk') THEN
    ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_request_decided_by_user_id_fk') THEN
    ALTER TABLE "leave_request" ADD CONSTRAINT "leave_request_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_holiday_created_by_user_id_fk') THEN
    ALTER TABLE "company_holiday" ADD CONSTRAINT "company_holiday_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "attendance_record_day_idx" ON "attendance_record" USING btree ("day");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leave_request_user_idx" ON "leave_request" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leave_request_range_idx" ON "leave_request" USING btree ("start_date","end_date");
