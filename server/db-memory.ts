import { DataType, newDb } from 'pg-mem';
import type { Db } from './db.ts';
import { migrate } from './migrate.ts';
import { migrations } from './migrations.ts';

/**
 * pg-mem returns a DATE column as a JS Date, where PostgreSQL gives 'YYYY-MM-DD'. Its results carry no
 * column types, so the date columns are read from the migrations, under their own name and as the
 * camelCase alias the queries give them.
 */
const DATE_COLUMNS = new Set(
  [...migrations.map((m) => m.sql).join('\n').matchAll(/(\w+)\s+date\b/gi)]
    .map((m) => m[1])
    .flatMap((name) => [name, name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())]),
);

function fixDates<T extends Record<string, unknown>>(row: T): T {
  for (const key of Object.keys(row)) {
    const v = row[key];
    if (v instanceof Date && DATE_COLUMNS.has(key)) (row as Record<string, unknown>)[key] = v.toISOString().slice(0, 10);
  }
  return row;
}

/**
 * A database that lives only in memory, built on pg-mem (a PostgreSQL emulator in plain JavaScript).
 * Used by the browser demo, where real PostgreSQL or PGlite would be too heavy.
 */
export async function openMemoryDb(): Promise<Db> {
  const mem = newDb();
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: DataType.uuid,
    implementation: () => crypto.randomUUID(),
    impure: true,
  });
  // Functions the schema uses that pg-mem lacks.
  mem.public.registerFunction({
    name: 'trim',
    args: [DataType.text],
    returns: DataType.text,
    implementation: (v: string | null) => (v == null ? v : v.trim()),
  });
  mem.public.registerFunction({
    name: 'length',
    args: [DataType.text],
    returns: DataType.integer,
    implementation: (v: string | null) => (v == null ? v : [...v].length),
  });
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = chain.then(job, job);
    chain = next.catch(() => undefined);
    return next;
  };
  const raw = async (sql: string, params: unknown[] = []) =>
    ((await pool.query(sql, params)).rows as Record<string, unknown>[]).map(fixDates) as never[];
  const db: Db = {
    query: (sql, params) => run(() => raw(sql, params)),
    tx: (fn) =>
      run(async () => {
        const scoped: Db = { query: raw, tx: (inner) => inner(scoped), close: async () => {} };
        const backup = mem.backup();
        try {
          return await fn(scoped);
        } catch (err) {
          backup.restore();
          throw err;
        }
      }),
    close: async () => {},
  };
  await migrate(db);
  return db;
}
