// Zescorp (provider-setup): social-network app keys entered in Postiz itself.
//
// Upstream reads every network's developer-app keys from process.env, so they
// can only be set in docker-compose. The setup page (provider.setup.controller)
// stores them in a JSON file on the postiz-config volume instead, and every
// Postiz process (backend and orchestrator) copies that file into process.env:
// once at start-up (provider.settings.load, the first import of each main.ts)
// and again whenever the file changes. Providers keep reading process.env as
// before, so no provider code changes.
//
// A value set in docker-compose / .env always wins: it is "server-managed" and
// the setup page shows it as set but will not change it. The file only fills
// variables the environment left empty. Secrets are never logged or shown.
import * as fs from 'fs';
import * as path from 'path';
import { PROVIDER_CREDENTIALS } from '@gitroom/nestjs-libraries/integrations/provider.credentials';

// Variables a provider reads besides its required keys; also settable here.
export const PROVIDER_OPTIONAL_SETTINGS: Record<string, string[]> = {
  mastodon: ['MASTODON_URL'],
  mewe: ['MEWE_HOST'],
  wrapcast: ['NEYNAR_APP_FID', 'NEYNAR_APP_MNEMONIC'],
};

export const MANAGED_VARIABLES: string[] = Array.from(
  new Set([
    ...Object.values(PROVIDER_CREDENTIALS).flat(2),
    ...Object.values(PROVIDER_OPTIONAL_SETTINGS).flat(),
  ])
);

export const providerSettingsFile = () =>
  process.env.PROVIDER_SETTINGS_FILE || '/config/provider-credentials.json';

const VALUE_RE = /^[\x20-\x7E]{1,4096}$/;

// Values the environment had before the file was applied (compose / .env).
let baseline: Record<string, string> | undefined;
let watching = false;

const snapshotBaseline = () => {
  if (!baseline) {
    baseline = {};
    for (const name of MANAGED_VARIABLES) {
      const v = process.env[name];
      if (typeof v === 'string' && v.trim() !== '') baseline[name] = v;
    }
  }
  return baseline;
};

export function isServerManaged(name: string): boolean {
  return !!snapshotBaseline()[name];
}

export function readProviderSettingsFile(): Record<string, string> {
  try {
    const parsed = JSON.parse(fs.readFileSync(providerSettingsFile(), 'utf8'));
    const out: Record<string, string> = {};
    if (parsed && typeof parsed.values === 'object') {
      for (const [k, v] of Object.entries(parsed.values)) {
        if (MANAGED_VARIABLES.includes(k) && typeof v === 'string' && VALUE_RE.test(v)) {
          out[k] = v;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

// Copies the file into process.env; server-managed variables are left alone.
export function applyProviderSettings(): string[] {
  const base = snapshotBaseline();
  const stored = readProviderSettingsFile();
  const applied: string[] = [];
  for (const name of MANAGED_VARIABLES) {
    if (base[name]) continue;
    if (stored[name] !== undefined) {
      process.env[name] = stored[name];
      applied.push(name);
    } else if (process.env[name] !== undefined) {
      process.env[name] = '';
    }
  }
  return applied;
}

export function loadProviderSettings(watch = true) {
  const applied = applyProviderSettings();
  if (applied.length) {
    console.log(`[provider-setup] loaded ${applied.length} setting(s) from ${providerSettingsFile()}`);
  }
  if (watch && !watching) {
    watching = true;
    // Polling works on every Docker volume; the other Postiz process picks up
    // a save within a few seconds.
    fs.watchFile(providerSettingsFile(), { interval: 3000, persistent: false }, () => {
      const n = applyProviderSettings().length;
      console.log(`[provider-setup] settings file changed, ${n} setting(s) applied`);
    });
  }
}

// Validates and stores values, then applies them to this process at once.
// Only names in `allowed` are accepted; server-managed ones are refused.
export function saveProviderSettings(
  values: Record<string, string>,
  allowed: string[]
): { saved: string[]; errors: string[] } {
  const errors: string[] = [];
  const saved: string[] = [];
  const current = readProviderSettingsFile();
  for (const [name, raw] of Object.entries(values)) {
    if (!allowed.includes(name)) {
      errors.push(`${name}: not a setting of this network`);
      continue;
    }
    if (isServerManaged(name)) {
      errors.push(`${name}: set on the server, change it in docker-compose / .env`);
      continue;
    }
    const value = (raw ?? '').trim();
    if (value === '') continue; // blank = keep what is stored
    if (!VALUE_RE.test(value)) {
      errors.push(`${name}: must be one line of printable characters (max 4096)`);
      continue;
    }
    current[name] = value;
    saved.push(name);
  }
  if (errors.length) return { saved: [], errors };
  if (saved.length) {
    const file = providerSettingsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), values: current }, null, 2),
      { mode: 0o600 }
    );
    fs.renameSync(tmp, file);
    applyProviderSettings();
  }
  return { saved, errors };
}

// Test hook: forget the baseline so a test can start from a fresh environment.
export function resetProviderSettingsForTests() {
  baseline = undefined;
}
