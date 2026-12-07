-- Pitch (Zescorp): a workflow state type that comes before Backlog and To-Do, for
-- work that is proposed but not yet accepted. Every project gets one "Pitch"
-- column as its first column; new projects get it from DEFAULT_COLUMNS and the
-- template definitions.
--
-- Re-runnable, like 0129-0135: the constraint is dropped and re-added, and the
-- column is only added to projects that have no pitch column yet.

ALTER TABLE "project_column" DROP CONSTRAINT IF EXISTS "project_column_state_type_check";--> statement-breakpoint
ALTER TABLE "project_column" ADD CONSTRAINT "project_column_state_type_check"
  CHECK ("state_type" IN ('pitch', 'backlog', 'unstarted', 'started', 'completed', 'canceled'));--> statement-breakpoint

-- Make room at position 0. (project_id, position) is unique and checked per row, so
-- the shift goes through a range no column uses, the same way column reordering does.
UPDATE "project_column" SET "position" = "position" + 1000001
WHERE "project_id" IN (
  SELECT "p"."id" FROM "project" "p"
  WHERE NOT EXISTS (
    SELECT 1 FROM "project_column" "c" WHERE "c"."project_id" = "p"."id" AND "c"."state_type" = 'pitch'
  )
);--> statement-breakpoint

UPDATE "project_column" SET "position" = "position" - 1000000
WHERE "position" > 1000000;--> statement-breakpoint

INSERT INTO "project_column" ("project_id", "name", "state_type", "color", "position")
SELECT "p"."id", 'Pitch', 'pitch', '#a855f7', 0 FROM "project" "p"
WHERE NOT EXISTS (
  SELECT 1 FROM "project_column" "c" WHERE "c"."project_id" = "p"."id" AND "c"."state_type" = 'pitch'
);
