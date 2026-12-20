// `npm run seed` — fills an empty database with fictional data. Kept apart from seed.ts so the
// server bundle never contains (and never runs) this command.
import { openDb } from './db.ts';
import { seedDemo } from './seed.ts';

const production = process.env.NODE_ENV === 'production';
const password = process.env.DEMO_PASSWORD;
if (production && !password) {
  console.error('Sæt DEMO_PASSWORD for at oprette testbrugere i produktion.');
  process.exit(1);
}
const db = await openDb({ url: process.env.DATABASE_URL, dataDir: process.env.PGLITE_DIR ?? '.data/pglite' });
await seedDemo(db, { onlyIfEmpty: true, password, log: true });
await db.close();
