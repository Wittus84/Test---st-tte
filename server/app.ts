import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Db } from './db.ts';
import { loadSession, requireCsrfHeader, requireUser } from './auth.ts';
import { HttpError } from './http.ts';
import { authRoutes } from './routes/auth.ts';
import { residentRoutes } from './routes/residents.ts';
import { planRoutes } from './routes/plans.ts';
import { medicationRoutes } from './routes/medication.ts';
import { dashboardRoutes } from './routes/dashboard.ts';

export interface AppOptions {
  secureCookies: boolean;
  /** Folder with the built front-end (vite build). Served when present. */
  staticDir?: string;
  /** Number of trusted reverse proxies; false trusts none. */
  trustProxy?: number | false;
  demoMode?: boolean;
  /** Show the public demo logins on the login page. Only for local development. */
  showDemoLogins?: boolean;
}

export function createApp(db: Db, opts: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (opts.trustProxy) app.set('trust proxy', opts.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: opts.secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: opts.secureCookies,
    referrerPolicy: { policy: 'no-referrer' },
  }));

  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(cookieParser());
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(requireCsrfHeader);
  api.use(loadSession(db));
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/config', (_req, res) => res.json({ demoMode: !!opts.demoMode, showDemoLogins: !!opts.showDemoLogins }));
  api.use(authRoutes(db, { secureCookies: opts.secureCookies }));
  // Everything below needs a signed-in staff member.
  api.use(requireUser);
  api.use(residentRoutes(db));
  api.use(planRoutes(db));
  api.use(medicationRoutes(db));
  api.use(dashboardRoutes(db));
  api.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  app.use('/api', api);

  if (opts.staticDir && existsSync(opts.staticDir)) {
    const dir = path.resolve(opts.staticDir);
    app.use(express.static(dir, { index: false, maxAge: '1h' }));
    app.get(/.*/, (_req, res) => res.sendFile(path.join(dir, 'index.html')));
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, details: err.details });
    if ((err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
    const code = (err as { code?: string }).code;
    if (code === '23503') return res.status(400).json({ error: 'invalid_reference' });
    if (code === '23514' || code === '22P02' || code === '22007' || code === '22008') return res.status(400).json({ error: 'invalid_input' });
    console.error(err);
    res.status(500).json({ error: 'server_error' });
  });

  return app;
}
