-- Outlook calendar tables. Renumbered from 0119 to sit after the upstream v1.0.0
-- block, and made re-runnable: this instance already has these objects, so the
-- guards below make the re-application a no-op here and a correct first run on a
-- fresh install. No data is touched either way.

CREATE TABLE IF NOT EXISTS "outlook_event_link" (
	"id" serial PRIMARY KEY NOT NULL,
	"issue_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"event_id" text NOT NULL,
	"etag" text,
	"issue_updated_at" timestamp with time zone,
	"last_outbound_at" timestamp with time zone,
	"last_inbound_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_outlook_account" (
	"user_id" text PRIMARY KEY NOT NULL,
	"email" text,
	"display_name" text,
	"microsoft_user_id" text,
	"ciphertext" text,
	"iv" text,
	"auth_tag" text,
	"state" text,
	"state_expires_at" timestamp with time zone,
	"delta_link" text,
	"delta_window_start" timestamp with time zone,
	"status" text DEFAULT 'ok' NOT NULL,
	"last_error" text,
	"last_synced_at" timestamp with time zone,
	"connected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outlook_event_link_issue_id_issue_id_fk') THEN
    ALTER TABLE "outlook_event_link" ADD CONSTRAINT "outlook_event_link_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outlook_event_link_user_id_user_outlook_account_user_id_fk') THEN
    ALTER TABLE "outlook_event_link" ADD CONSTRAINT "outlook_event_link_user_id_user_outlook_account_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_outlook_account"("user_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_outlook_account_user_id_user_id_fk') THEN
    ALTER TABLE "user_outlook_account" ADD CONSTRAINT "user_outlook_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "outlook_event_link_issue_user_unique" ON "outlook_event_link" USING btree ("issue_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "outlook_event_link_user_event_unique" ON "outlook_event_link" USING btree ("user_id","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_outlook_account_state_unique" ON "user_outlook_account" USING btree ("state") WHERE "user_outlook_account"."state" IS NOT NULL;