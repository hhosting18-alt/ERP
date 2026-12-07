// Installs a project template from inside the api container, without HTTP.
//
//   bun run apps/api/scripts/install-template.ts <templateId> <ownerEmail> <key> <name>
//
// Resolves the owner by email, then runs the same installTemplate the
// POST /templates/:id/install route runs. Exits 1 with the reason on failure.
import { db, user } from '@repo/db';
import { eq } from 'drizzle-orm';
import { getTemplateDefinition } from '#modules/templates/registry';
import { installTemplate } from '#modules/templates/install';

const [templateId, ownerEmail, key, name, teamIdArg] = process.argv.slice(2);
if (!templateId || !ownerEmail || !key || !name) {
  console.error('usage: install-template.ts <templateId> <ownerEmail> <key> <name>');
  process.exit(1);
}

const definition = getTemplateDefinition(templateId);
if (!definition) {
  console.error(`Template not found: ${templateId}`);
  process.exit(1);
}

const owner = await db.query.user.findFirst({ where: eq(user.email, ownerEmail) });
if (!owner) {
  console.error(`No user with email ${ownerEmail}`);
  process.exit(1);
}

try {
  const teamId = teamIdArg ? Number(teamIdArg) : undefined;
  if (teamIdArg && Number.isNaN(teamId)) {
    console.error(`teamId must be a number, got ${teamIdArg}`);
    process.exit(1);
  }
  const project = await installTemplate(definition, { key, name, teamId }, owner.id);
  console.log(
    `Installed "${definition.name}" v${definition.version} as project ${project.key} (${project.name}), owner ${ownerEmail}.`,
  );
  process.exit(0);
} catch (err) {
  console.error('Install failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
