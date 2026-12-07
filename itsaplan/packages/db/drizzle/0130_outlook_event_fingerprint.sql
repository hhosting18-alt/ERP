-- Renumbered from 0120; made re-runnable for the same reason as 0129.

ALTER TABLE "outlook_event_link" ADD COLUMN IF NOT EXISTS "fingerprint" text;
