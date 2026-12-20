import { z } from 'zod';
import type { Request } from 'express';
import type { Db } from './db.ts';

export class HttpError extends Error {
  constructor(public status: number, public code: string, public details?: unknown) {
    super(code);
  }
}

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const res = schema.safeParse(data);
  if (!res.success) {
    throw new HttpError(400, 'invalid_input', res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return res.data;
}

export const id = z.uuid();
export const date = z.iso.date();
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
export const text = (max: number) => z.string().trim().max(max);
export const required = (max: number) => z.string().trim().min(1).max(max);

/** Parses a UUID route parameter. */
export function param(req: Request, name: string): string {
  return parse(id, req.params[name]);
}

export async function audit(
  db: Db,
  req: Request,
  action: 'view' | 'create' | 'update' | 'delete' | 'login' | 'logout' | 'login_failed',
  entity: string,
  entityId: string | null,
  residentId: string | null,
  details: Record<string, unknown> = {},
) {
  await db.query(
    `insert into audit_log(user_id, action, entity, entity_id, resident_id, details) values ($1,$2,$3,$4,$5,$6)`,
    [req.user?.id ?? null, action, entity, entityId, residentId, JSON.stringify(details)],
  );
}

/** Throws 404 unless the row exists; returns it. */
export async function one<T>(db: Db, sql: string, params: unknown[], what = 'not_found'): Promise<T> {
  const rows = await db.query<T>(sql, params);
  if (!rows[0]) throw new HttpError(404, what);
  return rows[0];
}

export async function residentExists(db: Db, residentId: string) {
  await one(db, 'select id from residents where id = $1', [residentId], 'resident_not_found');
}
