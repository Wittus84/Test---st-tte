import { openDb } from './db.ts';
import { createApp } from './app.ts';
import { seedDemo } from './seed.ts';
import { parseTrustProxy } from './config.ts';

const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3001);
const databaseUrl = process.env.DATABASE_URL;
const demoMode = process.env.DEMO_MODE === 'true' || !production;

if (production && !databaseUrl) {
  console.error('DATABASE_URL skal være sat i produktion.');
  process.exit(1);
}

const db = await openDb({ url: databaseUrl, dataDir: databaseUrl ? undefined : process.env.PGLITE_DIR ?? '.data/pglite' });

// Local development starts with fictional test data so there is something to click on.
if (!production) await seedDemo(db, { onlyIfEmpty: true, log: true });

const app = createApp(db, {
  secureCookies: production,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  staticDir: process.env.STATIC_DIR ?? 'dist/client',
  demoMode,
});

const server = app.listen(port, () => {
  console.log(`StøtteSpor API kører på http://localhost:${port} (${databaseUrl ? 'PostgreSQL' : 'indbygget PGlite'})`);
});

const shutdown = () => server.close(() => db.close().then(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
