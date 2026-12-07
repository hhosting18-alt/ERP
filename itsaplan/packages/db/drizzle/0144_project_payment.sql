-- Project payments and timesheet viewers (Zescorp, payments-timesheet-viewers.patch).
--
-- issue.paid_at / issue.paid_by_user_id: set by the Paid button on a "Project" card.
-- A card that is not paid counts as overdue once its due date has passed, otherwise
-- as pending (the virtual "payment" filter field and display property).
--
-- timesheet_view_grant: extra timesheet readers, set by the instance admin in god
-- mode (Users, then a person, then Timesheet viewing).
--
-- The data part points the Clients / Pending / Overdue / Paid counters and the
-- Finance Tracker view that came from the One-Man Agency template at the workspace's
-- "Project" cards. It only touches widgets and views still filtering on the "Client"
-- type, so a second run, or one the user has re-pointed by hand, changes nothing.
--
-- Re-runnable, like 0129-0143: every statement is guarded.

ALTER TABLE "issue" ADD COLUMN IF NOT EXISTS "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN IF NOT EXISTS "paid_by_user_id" text;--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'issue_paid_by_user_id_user_id_fk') THEN
    ALTER TABLE "issue" ADD CONSTRAINT "issue_paid_by_user_id_user_id_fk" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "timesheet_view_grant" (
	"viewer_user_id" text NOT NULL,
	"subject_user_id" text NOT NULL,
	"granted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timesheet_view_grant_pk" PRIMARY KEY("viewer_user_id","subject_user_id")
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timesheet_view_grant_viewer_user_id_user_id_fk') THEN
    ALTER TABLE "timesheet_view_grant" ADD CONSTRAINT "timesheet_view_grant_viewer_user_id_user_id_fk" FOREIGN KEY ("viewer_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timesheet_view_grant_subject_user_id_user_id_fk') THEN
    ALTER TABLE "timesheet_view_grant" ADD CONSTRAINT "timesheet_view_grant_subject_user_id_user_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'timesheet_view_grant_granted_by_user_id_fk') THEN
    ALTER TABLE "timesheet_view_grant" ADD CONSTRAINT "timesheet_view_grant_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "timesheet_view_grant_subject_idx" ON "timesheet_view_grant" USING btree ("subject_user_id");--> statement-breakpoint

WITH types AS (
  SELECT d.id AS dashboard_id,
    (SELECT it.id FROM "issue_type" it WHERE it.project_id = d.project_id AND lower(btrim(it.name)) = 'project' ORDER BY it.id LIMIT 1) AS project_type,
    (SELECT it.id FROM "issue_type" it WHERE it.project_id = d.project_id AND lower(btrim(it.name)) = 'client' ORDER BY it.id LIMIT 1) AS client_type
  FROM "project_dashboard" d
  WHERE jsonb_typeof(d.layout) = 'array' AND jsonb_array_length(d.layout) > 0
)
UPDATE "project_dashboard" d SET layout = (
  SELECT jsonb_agg(
    CASE
      WHEN x.w->>'type' = 'stat'
        AND lower(btrim(x.w->>'title')) IN ('clients', 'pending', 'overdue', 'paid')
        AND coalesce(x.w->'config'->'filters'->'conditions', '[]'::jsonb)
          @> jsonb_build_array(jsonb_build_object('field', 'type', 'values', jsonb_build_array(types.client_type)))
      THEN jsonb_set(
        x.w,
        '{config,filters}',
        jsonb_build_object(
          'conditions',
          jsonb_build_array(jsonb_build_object('id', 'pay-1', 'field', 'type', 'op', 'is', 'values', jsonb_build_array(types.project_type)))
          || CASE lower(btrim(x.w->>'title'))
               WHEN 'clients' THEN '[]'::jsonb
               ELSE jsonb_build_array(jsonb_build_object('id', 'pay-2', 'field', 'payment', 'op', 'is', 'values', jsonb_build_array(lower(btrim(x.w->>'title')))))
             END
        ),
        true
      )
      ELSE x.w
    END
    ORDER BY x.ord
  )
  FROM jsonb_array_elements(d.layout) WITH ORDINALITY AS x(w, ord)
)
FROM types
WHERE types.dashboard_id = d.id AND types.project_type IS NOT NULL AND types.client_type IS NOT NULL;--> statement-breakpoint

WITH types AS (
  SELECT v.id AS view_id,
    (SELECT it.id FROM "issue_type" it WHERE it.project_id = v.project_id AND lower(btrim(it.name)) = 'project' ORDER BY it.id LIMIT 1) AS project_type,
    (SELECT it.id FROM "issue_type" it WHERE it.project_id = v.project_id AND lower(btrim(it.name)) = 'client' ORDER BY it.id LIMIT 1) AS client_type
  FROM "project_view" v
  WHERE lower(btrim(v.name)) = 'finance tracker'
)
UPDATE "project_view" v SET
  filters = jsonb_build_object('conditions', jsonb_build_array(jsonb_build_object('id', 'pay-1', 'field', 'type', 'op', 'is', 'values', jsonb_build_array(types.project_type)))),
  display = coalesce(v.display, '{}'::jsonb) || jsonb_build_object('properties', '["status","startDate","dueDate","payment"]'::jsonb)
FROM types
WHERE types.view_id = v.id
  AND types.project_type IS NOT NULL
  AND types.client_type IS NOT NULL
  AND coalesce(v.filters->'conditions', '[]'::jsonb)
    @> jsonb_build_array(jsonb_build_object('field', 'type', 'values', jsonb_build_array(types.client_type)));
