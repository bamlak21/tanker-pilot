import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp, logger } from './app.js';
import { createSeededState } from './seed.js';
import { LocalStore } from './store/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load monorepo root .env first, then workspace-local .env if present
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const PORT = Number(process.env.PORT ?? 4000);
const store = new LocalStore(createSeededState(2026));

const config = {
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  geminiApiKey: process.env.GEMINI_API_KEY || undefined,
  orsApiKey: process.env.OPENROUTESERVICE_API_KEY || undefined,
  resendApiKey: process.env.RESEND_API_KEY || undefined,
  telemetryApiKey: process.env.TELEMETRY_API_KEY,
  demoAuthEnabled: process.env.DEMO_AUTH_ENABLED !== 'false',
};

const app = createApp(store, config);

const server = app.listen(PORT, () => {
  logger.info(
    {
      port: PORT,
      integrations: {
        gemini: Boolean(config.geminiApiKey),
        openRouteService: Boolean(config.orsApiKey),
        resend: Boolean(config.resendApiKey),
      },
    },
    'TankerPilot API listening'
  );
});

const shutdown = () => {
  logger.info('Shutting down TankerPilot API');
  server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
