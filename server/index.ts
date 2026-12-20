import { openDb } from './db.ts';
import { createApp } from './app.ts';
import { seedDemo } from './seed.ts';
import { parseTrustProxy, startupConfig, type StartupConfig } from './config.ts';

const port = Number(process.env.PORT ?? 3001);

let config: StartupConfig;
try {
  config = startupConfig(process.env);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const db = await openDb({ url: config.url, dataDir: config.dataDir });

// Local development starts with fictional test data; a reset demo gets fresh data at every start.
if (config.seed !== 'never') {
  await seedDemo(db, { onlyIfEmpty: config.seed === 'if-empty', password: config.demoPassword, log: true });
}

const app = createApp(db, {
  secureCookies: config.secureCookies,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  staticDir: process.env.STATIC_DIR ?? 'dist/client',
  demoMode: config.demoMode,
  showDemoLogins: config.showDemoLogins,
});

const where = config.url ? 'PostgreSQL' : config.dataDir ? 'indbygget PGlite' : 'database i hukommelsen (nulstilles ved genstart)';
const server = app.listen(port, () => {
  console.log(`StøtteSpor API kører på http://localhost:${port} (${where})`);
});

const shutdown = () => server.close(() => db.close().then(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
