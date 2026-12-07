-- Simple Dashboard scope (Zescorp, simple-dashboard-scope.patch).
--
-- The Simple Dashboard now opens on the team that owns the project it is shown in.
-- The instance admin (god), HR and team owners can switch it to every team; this
-- remembers that choice per person and project. The HR role itself is a value of
-- the existing user.role text column ('god' | 'hr' | 'user'), which has no CHECK
-- constraint, so it needs no schema change.
--
-- Re-runnable, like 0129-0136: every statement is guarded.

ALTER TABLE "user_dashboard_preference" ADD COLUMN IF NOT EXISTS "simple_dashboard_scope" text DEFAULT 'team' NOT NULL;--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_dashboard_preference_simple_dashboard_scope_check') THEN
    ALTER TABLE "user_dashboard_preference" ADD CONSTRAINT "user_dashboard_preference_simple_dashboard_scope_check"
      CHECK ("simple_dashboard_scope" IN ('team', 'all'));
  END IF;
END $$;
