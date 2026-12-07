# It's a Plan — v0.17.0 → v1.0.0 Upgrade Runbook

Windows Server, `C:\itsaplan`, production at `https://erp.zescorp.com`.

Run these in order. **Do not skip step 1.** Steps 1–3 are reversible at any point;
step 8 is the first one that changes production.

Commands are PowerShell. `docker compose` (v2 syntax) throughout.

---

## 1. Back up the database — do this first

Nothing else runs until this is done and verified. The automatic backup that
v1.0.0 added will **not** fire on this upgrade (see step 5 for why), so this dump
is your only way back.

```powershell
cd C:\itsaplan
$stamp = Get-Date -Format "yyyy-MM-dd-HHmm"
New-Item -ItemType Directory -Force -Path C:\itsaplan-backups | Out-Null

# Full dump, custom format (compressed, restores selectively)
docker compose exec -T postgres pg_dump -U itsaplan -d itsaplan -Fc `
  > C:\itsaplan-backups\itsaplan-$stamp.dump

# Plain SQL as well — slower to restore but readable if anything needs inspecting
docker compose exec -T postgres pg_dump -U itsaplan -d itsaplan `
  > C:\itsaplan-backups\itsaplan-$stamp.sql
```

Check the files are a sensible size (not zero, not a few bytes):

```powershell
Get-ChildItem C:\itsaplan-backups\itsaplan-$stamp.*
```

### 1b. Verify the backup by restoring it

**An untested dump is not a backup.** Restore into a scratch database on the same
server. This does not touch production.

```powershell
docker compose exec -T postgres createdb -U itsaplan restore_test
Get-Content C:\itsaplan-backups\itsaplan-$stamp.dump -Raw -Encoding Byte | `
  docker compose exec -T postgres pg_restore -U itsaplan -d restore_test

# Row counts should match production
docker compose exec -T postgres psql -U itsaplan -d restore_test -c `
  "select 'projects', count(*) from project union all select 'issues', count(*) from issue union all select 'users', count(*) from ""user"" union all select 'roles', count(*) from project_role;"
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select 'projects', count(*) from project union all select 'issues', count(*) from issue union all select 'users', count(*) from ""user"" union all select 'roles', count(*) from project_role;"
```

If the two match, drop the scratch database and continue. If they do not, **stop** —
fix the backup before going any further.

```powershell
docker compose exec -T postgres dropdb -U itsaplan restore_test
```

### 1c. Tag the running images so rollback is a restart, not a rebuild

```powershell
docker tag itsaplan-api:latest    itsaplan-api:v0.17.0-known-good
docker tag itsaplan-web:latest    itsaplan-web:v0.17.0-known-good
docker tag itsaplan-worker:latest itsaplan-worker:v0.17.0-known-good
docker tag itsaplan-bot:latest    itsaplan-bot:v0.17.0-known-good
docker images | Select-String "known-good"
```

### 1d. Keep the current config and source

```powershell
Copy-Item C:\itsaplan\docker-compose.yml C:\itsaplan-backups\docker-compose.yml.v017
Copy-Item C:\itsaplan\.env               C:\itsaplan-backups\.env.v017
Copy-Item C:\itsaplan\web.config         C:\itsaplan-backups\web.config.v017
Compress-Archive -Path C:\itsaplan -DestinationPath C:\itsaplan-backups\source-v017-$stamp.zip -Force
```

---

## 2. Record the current state, for comparison afterwards

Save this output. Step 9 checks against it.

```powershell
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select p.id, p.key, p.name, count(distinct r.id) as roles from project p left join project_role r on r.project_id = p.id group by p.id, p.key, p.name order by p.id;"

docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select project_id, count(*) from ai_agent group by project_id order by project_id;"

docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select project_id, count(*) from integration_credential group by project_id order by project_id;"

docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select count(*) as outlook_accounts from user_outlook_account;"
```

---

## 3. Confirm the migration state the rewrite in step 5 depends on

```powershell
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 4;"
```

The top two rows should carry `created_at` values of **1789470000000** and
**1788857167068** — your two Outlook migrations. If they differ, stop and send me
the output; the numbers in step 5 assume these.

---

## 4. Put the merged source in place

Unpack `itsaplan-v1.0.0-merged.zip` to a new directory — **not** over `C:\itsaplan`
yet.

```powershell
Expand-Archive -Path itsaplan-v1.0.0-merged.zip -DestinationPath C:\itsaplan-v1 -Force
Copy-Item C:\itsaplan\.env C:\itsaplan-v1\.env
```

### Add the new variables the v1.0.0 stack needs

Edit `C:\itsaplan-v1\.env` and confirm these are present. `WORKER_INTERNAL_TOKEN`
and `APP_ENCRYPTION_KEY` must keep **exactly** the values they already have —
changing the encryption key makes stored credentials undecryptable.

```
# already present — do not change the values
WORKER_INTERNAL_TOKEN=<same as now>
APP_ENCRYPTION_KEY=<same as now>

# new in v1.0.0, safe defaults
SSRF_ALLOWED_HOSTS=
BACKUP_RETENTION_DAYS=30
SKIP_PRE_MIGRATION_BACKUP=
OUTLOOK_SYNC_EVERY_TICKS=30
```

While you are in the file, save it as **UTF-8 without BOM with LF line endings** —
the current one has mixed CRLF/LF, which works today but is fragile.

---

## 5. Rewrite the two migration timestamps

This is the step that makes the upgrade work at all.

Drizzle decides what to run by comparing each migration's timestamp against the
highest one already recorded. Your Outlook migrations are stamped later than every
v1.0.0 migration, so left alone the runner would skip all nine of them, skip its own
backup, and report success — leaving the API running against a schema with no Teams
tables.

The merged source renumbers your Outlook migrations to the end of the sequence. This
moves their recorded timestamps down into the gap just after `0118`, so the upstream
block registers as pending and runs in the right order.

```powershell
cd C:\itsaplan
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "update drizzle.__drizzle_migrations set created_at = 1788542845904 where created_at = 1788857167068;"
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "update drizzle.__drizzle_migrations set created_at = 1788542845905 where created_at = 1789470000000;"
```

Confirm the new maximum is `1788542845905`:

```powershell
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select max(created_at) from drizzle.__drizzle_migrations;"
```

Thirteen migrations will now run: the snapshot, the nine upstream ones, your two
Outlook ones (re-runnable, and a no-op here), and the team split.

---

## 6. Build the new images

Build before stopping anything — a failed build then costs no downtime.

```powershell
cd C:\itsaplan-v1
docker compose build
```

If the build fails, production is still up and untouched. Send me the error.

---

## 7. Stop the stack

```powershell
cd C:\itsaplan
docker compose stop
```

`stop`, not `down`. Never `down -v` — that would delete the volumes.

---

## 8. Start v1.0.0 — migrations run automatically

```powershell
cd C:\itsaplan-v1
docker compose up -d postgres
Start-Sleep -Seconds 10
docker compose up -d api
docker compose logs -f api
```

Watch for, in order:

```
⏳ Backing up the database before 13 migration(s)...
✅ Backup written to /backups/...
⏳ Running migrations...
NOTICE:  split_business_teams: N project(s) moved to a team of their own; M team(s) total
✅ Migrations applied
```

If you see `✅ Migrations applied` **without** the backup line and without a
migration count, the timestamp rewrite in step 5 did not take. Stop and go to
rollback.

Then bring up the rest:

```powershell
docker compose up -d
docker compose ps
```

---

## 9. Verify

```powershell
# One team per project, each with its own default role
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select t.id as team, t.name as team_name, p.key, p.name, (select count(*) from team_role r where r.team_id = t.id) as roles from team t left join project p on p.team_id = t.id order by t.id;"

# Agents and credentials landed on the right teams
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select team_id, count(*) from ai_agent group by team_id order by team_id;"
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select team_id, count(*) from integration_credential group by team_id order by team_id;"

# Nothing lost
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select 'projects', count(*) from project union all select 'issues', count(*) from issue union all select 'users', count(*) from ""user"" union all select 'outlook', count(*) from user_outlook_account;"
```

Compare against step 2. Project, issue and user counts must match exactly. Each
project should now have its own team, and the agent and credential counts per team
should mirror the per-project counts from before.

Then in the browser at `https://erp.zescorp.com`:

- Log in — confirms the auth cookie and `/api/auth` path still work through IIS
- Both projects load, with their work items, dashboards and docs
- The template sidebar renders in the project installed from a template
- Settings → the team shows its own roles, agents and credentials
- Account → Outlook still shows the connection as linked
- Wait a minute, then `docker compose logs worker | Select-String outlook`

---

## 10. Make it permanent

Only once step 9 is fully clean:

```powershell
Rename-Item C:\itsaplan C:\itsaplan-v017-old
Rename-Item C:\itsaplan-v1 C:\itsaplan
```

IIS needs no change: ports stay 3001 (web) and 14000 (API).

Leave `C:\itsaplan-v017-old`, the tagged images and the backups in place for a
couple of weeks.

Once you are confident, the snapshot tables can go:

```sql
DROP TABLE presplit_project, presplit_project_role, presplit_project_member,
           presplit_ai_agent, presplit_agent_skill, presplit_agent_tool,
           presplit_integration_credential;
```

---

## Rollback

### Build failed (step 6)
Nothing to undo. Production never stopped.

### Containers will not start, migrations have not run (step 8, before the migration log)
```powershell
cd C:\itsaplan-v1
docker compose down
cd C:\itsaplan
docker compose up -d
```
The database is untouched. Undo step 5 if you want the old timestamps back:
```sql
update drizzle.__drizzle_migrations set created_at = 1788857167068 where created_at = 1788542845904;
update drizzle.__drizzle_migrations set created_at = 1789470000000 where created_at = 1788542845905;
```

### Migrations ran — anything at all went wrong afterwards
The schema has moved and there is no down-migration. Restore the dump.

```powershell
cd C:\itsaplan-v1
docker compose down
cd C:\itsaplan
docker compose up -d postgres
Start-Sleep -Seconds 10

docker compose exec -T postgres dropdb -U itsaplan itsaplan
docker compose exec -T postgres createdb -U itsaplan itsaplan
Get-Content C:\itsaplan-backups\itsaplan-<stamp>.dump -Raw -Encoding Byte | `
  docker compose exec -T postgres pg_restore -U itsaplan -d itsaplan

docker compose up -d
```

Do not try to hand-repair a partly-applied `0119_teams`. It drops tables and deletes
rows across ten tables in one chain; restoring is faster and correct.

### Authentication broken after upgrade
Check `WEB_API_URL` in `.env` and that the web service resolves `API_URL` through
it. Those two carry the `/api` path that IIS routes on. If they are right and login
still fails, restore as above.

---

# Work allocation (migration 0132) — deployment note

Adds "Assigned by" and "Working members" to projects, initiatives and issues.
Migration `0132_work_allocation` only adds columns and tables and backfills them; it
drops nothing. It is guarded, so re-running it changes nothing.

## 1. Back up

Same as step 1 above. Verify the dump before continuing.

## 2. Deploy the source

Copy the updated source over `C:\itsaplan` (do not touch `.env`), then:

```powershell
cd C:\itsaplan
docker compose up -d --build
```

The api container takes its own pre-migration dump into the `db-backups` volume and
applies `0132` before it listens. Ports, domain, IIS and volumes are unchanged.

## 3. Verify

```powershell
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select tag from drizzle.__drizzle_migrations order by created_at desc limit 1;"
docker compose exec -T postgres psql -U itsaplan -d itsaplan -c `
  "select (select count(*) from issue where assignee_user_id is not null) as assigned_issues, (select count(*) from issue_worker) as issue_workers;"
```

The first returns `0132_work_allocation`; the two counts of the second are equal.
Then open an issue: the Properties panel shows "Assigned by" and "Working members".

## What the backfill set

- Every issue's assignee and every initiative's owner is its first working member.
- Issues and initiatives are "assigned by" whoever created them (from the activity
  log). Older rows without a `created` entry stay unset.
- A project is "assigned by" its earliest owner; its other human members are its
  working members. Change both in Settings -> General.

## Rollback

There is no down-migration. Restore the dump as in the Rollback section above and
start the previous images.
