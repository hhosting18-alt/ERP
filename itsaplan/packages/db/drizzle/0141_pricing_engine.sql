-- Pricing engine (Zescorp, pricing-engine.patch).
--
-- 1. pricing_engine_setup: one studio setup per team (team, salaries, rate card,
--    terms), shared by everyone with access to the team's Pricing engine.
-- 2. pricing_engine_quote: one quote per Project card, or one draft per person and
--    team until the draft is turned into a project.
-- 3. The new permission pricing_engine.read ("Pricing engine" in the role editor) is
--    given to every team's HR role that does not carry the key yet. Owners and the
--    admin need no permission; other members get it only when an owner ticks it on
--    their role.
--
-- Re-runnable, like 0129-0140: every statement is guarded.

CREATE TABLE IF NOT EXISTS "pricing_engine_setup" (
	"team_id" integer PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "pricing_engine_quote" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"issue_id" integer,
	"draft_user_id" text,
	"data" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pricing_engine_quote_issue_id_unique" UNIQUE("issue_id"),
	CONSTRAINT "pricing_engine_quote_owner_check" CHECK (("issue_id" IS NULL) <> ("draft_user_id" IS NULL))
);--> statement-breakpoint

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_setup_team_id_team_id_fk') THEN
    ALTER TABLE "pricing_engine_setup" ADD CONSTRAINT "pricing_engine_setup_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_setup_updated_by_user_id_fk') THEN
    ALTER TABLE "pricing_engine_setup" ADD CONSTRAINT "pricing_engine_setup_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_quote_team_id_team_id_fk') THEN
    ALTER TABLE "pricing_engine_quote" ADD CONSTRAINT "pricing_engine_quote_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_quote_issue_id_issue_id_fk') THEN
    ALTER TABLE "pricing_engine_quote" ADD CONSTRAINT "pricing_engine_quote_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_quote_draft_user_id_user_id_fk') THEN
    ALTER TABLE "pricing_engine_quote" ADD CONSTRAINT "pricing_engine_quote_draft_user_id_user_id_fk" FOREIGN KEY ("draft_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pricing_engine_quote_updated_by_user_id_fk') THEN
    ALTER TABLE "pricing_engine_quote" ADD CONSTRAINT "pricing_engine_quote_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "pricing_engine_quote_draft_uq" ON "pricing_engine_quote" USING btree ("team_id","draft_user_id") WHERE "pricing_engine_quote"."draft_user_id" IS NOT NULL;--> statement-breakpoint

UPDATE "team_role"
SET "permissions" = "permissions" || jsonb_build_object(
  'pricing_engine', '{"create":false,"edit":false,"read":true,"delete":false}'::jsonb
)
WHERE lower("name") = 'hr' AND NOT ("permissions" ? 'pricing_engine');
