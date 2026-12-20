import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from './db.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const SESSION_COOKIE = 'ss_session';
const IDLE_MINUTES = 60;
const ABSOLUTE_HOURS = 12;

export type Role = 'leader' | 'staff';
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  title: string;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
    sessionId?: string;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return timingSafeEqual(expected, actual);
}

/** Minimum password policy; the UI shows the same rule. */
export function passwordProblem(password: string): string | null {
  if (password.length < 10) return 'password_too_short';
  if (!/[A-Za-zÆØÅæøå]/.test(password) || !/\d/.test(password)) return 'password_too_simple';
  return null;
}

const tokenId = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `insert into sessions(id, user_id, expires_at) values ($1, $2, now() + ($3 || ' hours')::interval)`,
    [tokenId(token), userId, String(ABSOLUTE_HOURS)],
  );
  return token;
}

export async function destroySession(db: Db, sessionId: string) {
  await db.query('delete from sessions where id = $1', [sessionId]);
}

export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: 'strict' as const, secure, path: '/', maxAge: ABSOLUTE_HOURS * 3600 * 1000 };
}

/** Reads the session cookie and attaches req.user. Expired or idle sessions are removed. */
export function loadSession(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length < 20) return next();
    const id = tokenId(token);
    const rows = await db.query<SessionUser & { idle: boolean; stale: boolean }>(
      `select u.id, u.email, u.name, u.title, u.role,
              s.last_seen_at < now() - ($2 || ' minutes')::interval as idle,
              s.last_seen_at < now() - interval '1 minute' as stale
         from sessions s join users u on u.id = s.user_id
        where s.id = $1 and s.expires_at > now() and u.active`,
      [id, String(IDLE_MINUTES)],
    );
    const row = rows[0];
    if (!row) return next();
    if (row.idle) {
      await destroySession(db, id);
      return next();
    }
    if (row.stale) await db.query('update sessions set last_seen_at = now() where id = $1', [id]);
    req.user = { id: row.id, email: row.email, name: row.name, title: row.title, role: row.role };
    req.sessionId = id;
    next();
  };
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthenticated' });
  next();
}

export function requireLeader(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthenticated' });
  if (req.user.role !== 'leader') return res.status(403).json({ error: 'forbidden' });
  next();
}

/**
 * CSRF guard: every state-changing request must carry a custom header. Browsers cannot add it
 * cross-site without a CORS preflight, which this server never allows. The session cookie is
 * also SameSite=Strict.
 */
export function requireCsrfHeader(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-stoettespor') !== '1') return res.status(403).json({ error: 'csrf' });
  next();
}

/**
 * Simple in-memory limit on failed logins. Keys carry their own limit: an email locks after a few
 * failures, while an IP (an office behind one address) gets a much higher limit.
 */
export class LoginLimiter {
  private fails = new Map<string, number[]>();
  private lastPrune = Date.now();
  constructor(private limits: Record<string, number> = { e: 5, ip: 30 }, private windowMs = 15 * 60 * 1000) {}
  private max(key: string) {
    return this.limits[key.split(':')[0]] ?? 5;
  }
  private recent(key: string) {
    const now = Date.now();
    const list = (this.fails.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }
  /** Drops keys whose failures have all expired, so unique emails cannot grow the map forever. */
  private prune() {
    const now = Date.now();
    this.lastPrune = now;
    for (const [key, list] of this.fails) {
      if (list.every((t) => now - t >= this.windowMs)) this.fails.delete(key);
    }
  }
  get size() {
    return this.fails.size;
  }
  blocked(...keys: string[]) {
    return keys.some((k) => this.recent(k).length >= this.max(k));
  }
  fail(...keys: string[]) {
    if (this.fails.size > 1000 || Date.now() - this.lastPrune > this.windowMs) this.prune();
    for (const k of keys) this.fails.set(k, [...this.recent(k), Date.now()]);
  }
  reset(...keys: string[]) {
    for (const k of keys) this.fails.delete(k);
  }
}
