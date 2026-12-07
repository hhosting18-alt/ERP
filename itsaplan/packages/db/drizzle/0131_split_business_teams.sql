-- Gives every project its own team, restoring the separation this instance had
-- before v1.0.0.
--
-- Upstream's teams migration puts every project of one account into a single team,
-- because upstream assumes one team per account. Here the projects are separate
-- sides of the business and each carries its own roles, agents, skills, tools and
-- credentials. This migration reads 0118a_presplit_snapshot, which was taken before
-- the merge, and rebuilds that separation on top of the finished v1.0.0 schema.
--
-- The first project of each owner keeps the team upstream created, so a single
-- project instance is left exactly as upstream would leave it. Every further project
-- gets a team of its own, named after the project.
--
-- Idempotent: it only acts on projects that still share a team with an earlier one,
-- so running it twice changes nothing the second time.

-- Projects that need a team of their own: everything except the earliest project in
-- each team. Ordered by id so the choice is stable across runs.
CREATE TEMP TABLE "needs_team" AS
SELECT p."id" AS "project_id",
       p."team_id" AS "old_team_id",
       COALESCE(sp."name", p."name") AS "project_name",
       sp."owner_id"
  FROM "project" p
  LEFT JOIN "presplit_project" sp ON sp."id" = p."id"
 WHERE p."id" <> (SELECT MIN(q."id") FROM "project" q WHERE q."team_id" = p."team_id");
--> statement-breakpoint

-- One new team per such project.
CREATE TEMP TABLE "new_team" ("project_id" integer PRIMARY KEY, "team_id" integer NOT NULL);
--> statement-breakpoint

DO $$
DECLARE
  r record;
  created_team_id integer;
BEGIN
  FOR r IN SELECT * FROM "needs_team" ORDER BY "project_id" LOOP
    INSERT INTO "team" ("name") VALUES (r."project_name") RETURNING "id" INTO created_team_id;
    INSERT INTO "new_team" ("project_id", "team_id") VALUES (r."project_id", created_team_id);

    -- Everyone who worked on the project becomes a member of its team. The project
    -- owner owns the team; everyone else joins as a member. Agent bot users are
    -- skipped: they never sign in and hold no team membership upstream either.
    INSERT INTO "team_member" ("team_id", "user_id", "role")
    SELECT created_team_id, m."user_id",
           CASE WHEN m."user_id" = r."owner_id" THEN 'owner' ELSE 'member' END
      FROM "project_member" m
      JOIN "user" u ON u."id" = m."user_id"
     WHERE m."project_id" = r."project_id"
       AND u."email" NOT LIKE '%@agents.local'
    ON CONFLICT ("team_id", "user_id") DO NOTHING;

    -- The team needs its own default role before the project can point at one.
    INSERT INTO "team_role" ("team_id", "name", "is_default", "permissions")
    SELECT created_team_id, 'Member', true, tr."permissions"
      FROM "team_role" tr
     WHERE tr."team_id" = r."old_team_id" AND tr."is_default"
     LIMIT 1;

    -- The project moves to its team.
    UPDATE "project" SET "team_id" = created_team_id WHERE "id" = r."project_id";
  END LOOP;
END $$;
--> statement-breakpoint

-- Upstream names the team it creates after the account's username. A team that now
-- holds exactly one project is better named after that project, which is how this
-- instance thinks about them. Teams holding several projects, and teams already
-- named after their project, are left alone.
UPDATE "team" t
   SET "name" = p."name"
  FROM "project" p
 WHERE p."team_id" = t."id"
   AND (SELECT count(*) FROM "project" q WHERE q."team_id" = t."id") = 1
   AND t."name" <> p."name";
--> statement-breakpoint

-- Non-default roles follow the project they were created in, as long as they
-- survived upstream's merge and no role of that name already sits on the new team.
UPDATE "team_role" tr
   SET "team_id" = nt."team_id"
  FROM "presplit_project_role" spr
  JOIN "new_team" nt ON nt."project_id" = spr."project_id"
 WHERE tr."id" = spr."id"
   AND NOT tr."is_default"
   AND NOT EXISTS (
     SELECT 1 FROM "team_role" other
      WHERE other."team_id" = nt."team_id" AND other."name" = tr."name" AND other."id" <> tr."id"
   );
--> statement-breakpoint

-- Members of a moved project whose role now sits on another team are repointed at
-- their own team's default role.
UPDATE "project_member" m
   SET "role_id" = d."id"
  FROM "project" p
  JOIN "team_role" d ON d."team_id" = p."team_id" AND d."is_default"
 WHERE m."project_id" = p."id"
   AND m."role_id" IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM "team_role" tr
      WHERE tr."id" = m."role_id" AND tr."team_id" = p."team_id"
   );
--> statement-breakpoint

-- AI agents, the skill library, configured tools and integration credentials follow
-- the project they belonged to before the merge.
UPDATE "ai_agent" a
   SET "team_id" = nt."team_id"
  FROM "presplit_ai_agent" sa
  JOIN "new_team" nt ON nt."project_id" = sa."project_id"
 WHERE a."id" = sa."id";
--> statement-breakpoint

UPDATE "agent_skill" s
   SET "team_id" = nt."team_id"
  FROM "presplit_agent_skill" ss
  JOIN "new_team" nt ON nt."project_id" = ss."project_id"
 WHERE s."id" = ss."id";
--> statement-breakpoint

UPDATE "agent_tool" t
   SET "team_id" = nt."team_id"
  FROM "presplit_agent_tool" st
  JOIN "new_team" nt ON nt."project_id" = st."project_id"
 WHERE t."id" = st."id";
--> statement-breakpoint

UPDATE "integration_credential" c
   SET "team_id" = nt."team_id"
  FROM "presplit_integration_credential" sc
  JOIN "new_team" nt ON nt."project_id" = sc."project_id"
 WHERE c."id" = sc."id";
--> statement-breakpoint

-- An agent whose model credential ended up on a different team than the agent would
-- fail at run time, so the credential follows the agent.
UPDATE "integration_credential" c
   SET "team_id" = a."team_id"
  FROM "ai_agent" a
 WHERE a."model_credential_id" = c."id"
   AND c."team_id" <> a."team_id";
--> statement-breakpoint

-- Every team ends with exactly one default role. A team that somehow has none (an
-- old team whose default followed a project away) gets one back.
INSERT INTO "team_role" ("team_id", "name", "is_default", "permissions")
SELECT t."id", 'Member', true,
       '{"work_items":{"create":true,"edit":true,"read":true,"delete":true},"initiatives":{"create":true,"edit":true,"read":true,"delete":true},"cycles":{"create":true,"edit":true,"read":true,"delete":true},"dashboards":{"create":false,"edit":false,"read":true,"delete":false},"documents":{"create":true,"edit":true,"read":true,"delete":true},"views":{"create":false,"edit":false,"read":true,"delete":false},"members_invite":{"create":false,"edit":false,"read":true,"delete":false},"members_manage":{"create":false,"edit":false,"read":true,"delete":false},"states":{"create":false,"edit":false,"read":true,"delete":false},"issue_types":{"create":false,"edit":false,"read":true,"delete":false},"labels":{"create":false,"edit":false,"read":true,"delete":false},"ai_agents":{"create":false,"edit":false,"read":true,"delete":false},"integrations":{"create":false,"edit":false,"read":false,"delete":false},"agent_skills":{"create":false,"edit":false,"read":false,"delete":false},"agent_tools":{"create":false,"edit":false,"read":false,"delete":false},"custom_fields":{"create":false,"edit":false,"read":true,"delete":false},"issue_templates":{"create":false,"edit":false,"read":true,"delete":false},"workflow_config":{"create":false,"edit":false,"read":false,"delete":false},"actions":{"create":false,"edit":false,"read":false,"delete":false},"webhooks":{"create":false,"edit":false,"read":false,"delete":false},"note_boards":{"create":true,"edit":true,"read":true,"delete":true},"danger_zone":{"create":false,"edit":false,"read":false,"delete":false}}'::jsonb
  FROM "team" t
 WHERE NOT EXISTS (
   SELECT 1 FROM "team_role" tr WHERE tr."team_id" = t."id" AND tr."is_default"
 );
--> statement-breakpoint

-- A report of what this migration did, in the migration output.
DO $$
DECLARE
  moved integer;
  teams integer;
BEGIN
  SELECT count(*) INTO moved FROM "new_team";
  SELECT count(*) INTO teams FROM "team";
  RAISE NOTICE 'split_business_teams: % project(s) moved to a team of their own; % team(s) total', moved, teams;
END $$;
