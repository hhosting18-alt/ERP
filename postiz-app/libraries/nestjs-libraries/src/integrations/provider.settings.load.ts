// Zescorp (provider-setup): imported first in apps/backend and apps/orchestrator
// main.ts, so stored network keys are in process.env before any provider module
// is loaded (Telegram creates its bot from TELEGRAM_TOKEN at load time).
import { loadProviderSettings } from '@gitroom/nestjs-libraries/integrations/provider.settings';

loadProviderSettings(true);
