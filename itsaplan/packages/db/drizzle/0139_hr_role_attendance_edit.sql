-- HR role and attendance editing (Zescorp, hr-role-attendance.patch).
--
-- 1. Every team gets a role named "HR": read and edit on every resource that has
--    them, including the new attendance resource (read sees the attendance of the
--    team's people, edit corrects any of their days and manages holidays). Create
--    and delete are left off; tick them in the role editor if wanted. A team that
--    already has a role called HR keeps it untouched. New teams get the role from
--    the API (insertOwnedTeam, template install, sign-up).
-- 2. The 2026 company holidays (Bengaluru list) are added. A day that is already a
--    holiday keeps the name it has. Sundays in the list stay Sundays.
--
-- No column changes. Re-runnable: every statement is guarded.

INSERT INTO "team_role" ("team_id", "name", "is_default", "permissions")
SELECT t."id", 'HR', false, jsonb_build_object(
  'work_items',      '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'initiatives',     '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'cycles',          '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'dashboards',      '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'documents',       '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'views',           '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'members_invite',  '{"create":false,"edit":false,"read":true,"delete":false}'::jsonb,
  'members_manage',  '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'states',          '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'issue_types',     '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'labels',          '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'ai_agents',       '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'integrations',    '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'agent_skills',    '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'agent_tools',     '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'custom_fields',   '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'issue_templates', '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'workflow_config', '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'actions',         '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'webhooks',        '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'note_boards',     '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'social_media',    '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'attendance',      '{"create":false,"edit":true,"read":true,"delete":false}'::jsonb,
  'danger_zone',     '{"create":false,"edit":false,"read":true,"delete":false}'::jsonb
)
FROM "team" t
WHERE NOT EXISTS (
  SELECT 1 FROM "team_role" r WHERE r."team_id" = t."id" AND lower(r."name") = 'hr'
);--> statement-breakpoint

INSERT INTO "company_holiday" ("day", "name") VALUES
  ('2026-01-15', 'Makara Sankranti'),
  ('2026-01-26', 'Republic Day'),
  ('2026-03-19', 'Chandramana Ugadi'),
  ('2026-04-03', 'Good Friday'),
  ('2026-05-01', 'May Day'),
  ('2026-08-15', 'Independence Day'),
  ('2026-09-14', 'Ganesh Chaturthi'),
  ('2026-10-02', 'Gandhi-Shastri Jayanthi'),
  ('2026-10-20', 'Ayudha Puja / Maha Navami'),
  ('2026-11-01', 'Kannada Rajyothsava'),
  ('2026-11-10', 'Balipadyami / Deepavali'),
  ('2026-12-25', 'Christmas')
ON CONFLICT ("day") DO NOTHING;
