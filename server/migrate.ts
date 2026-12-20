import type { Db } from './db.ts';
import { migrations } from './migrations.ts';

export async function migrate(db: Db) {
  await db.query(`create table if not exists schema_migrations (
    id text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query<{ id: string }>('select id from schema_migrations')).map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.tx(async (t) => {
      for (const stmt of splitSql(m.sql)) await t.query(stmt);
      await t.query('insert into schema_migrations(id) values($1)', [m.id]);
    });
  }
}

/** Splits a migration on semicolons at line ends; migrations avoid function bodies with inner semicolons. */
function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}
