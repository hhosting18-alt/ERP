-- Leave balance (Zescorp, leave-balance.patch).
--
-- Everyone earns LEAVE_DAYS_PER_MONTH (default 2) paid leave days each month,
-- counted from the month their account was created. Unused days carry over from
-- month to month inside the calendar year and lapse on 1 January: the days earned
-- in 2026 can only be taken in 2026. Unpaid leave does not use the balance.
-- The balance is computed from leave_request, so only corrections are stored:
-- an owner, HR or the admin can add (or take away) days for a person and a year.
--
-- Re-runnable, like 0129-0139: every statement is guarded.

CREATE TABLE IF NOT EXISTS "leave_balance_adjustment" (
	"user_id" text NOT NULL,
	"year" integer NOT NULL,
	"days" integer DEFAULT 0 NOT NULL,
	"note" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_balance_adjustment_user_id_year_pk" PRIMARY KEY("user_id","year")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_balance_adjustment_user_id_user_id_fk') THEN
    ALTER TABLE "leave_balance_adjustment" ADD CONSTRAINT "leave_balance_adjustment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_balance_adjustment_updated_by_user_id_fk') THEN
    ALTER TABLE "leave_balance_adjustment" ADD CONSTRAINT "leave_balance_adjustment_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
