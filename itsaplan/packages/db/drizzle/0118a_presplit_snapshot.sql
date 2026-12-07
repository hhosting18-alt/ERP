-- Snapshot of the project-scoped configuration, taken immediately BEFORE upstream's
-- teams migration (0120 here, 0119 upstream) merges it onto teams.
--
-- Upstream puts every project of one owner into a single team and merges their
-- roles, deleting the duplicates. This instance keeps each project's configuration
-- separate, so 0131_split_business_teams gives every project its own team afterwards
-- and restores what belonged to it. That restore reads these tables.
--
-- Kept, not dropped: this is the only record of the pre-teams shape and it costs a
-- few kilobytes. Drop it by hand once the upgrade is verified.

CREATE TABLE IF NOT EXISTS "presplit_project" AS
SELECT p."id", p."key", p."name",
       (SELECT m."user_id"
          FROM "project_member" m
         WHERE m."project_id" = p."id" AND m."role" = 'owner'
         ORDER BY m."created_at", m."user_id"
         LIMIT 1) AS "owner_id"
  FROM "project" p;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_project_role" AS
SELECT "id", "project_id", "name", "is_default", "permissions", "created_at"
  FROM "project_role";
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_project_member" AS
SELECT "project_id", "user_id", "role", "role_id"
  FROM "project_member";
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_ai_agent" AS
SELECT "id", "project_id", "username", "user_id"
  FROM "ai_agent";
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_agent_skill" AS
SELECT "id", "project_id", "name"
  FROM "agent_skill";
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_agent_tool" AS
SELECT "id", "project_id", "tool_key"
  FROM "agent_tool";
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "presplit_integration_credential" AS
SELECT "id", "project_id", "integration_key", "label"
  FROM "integration_credential";
