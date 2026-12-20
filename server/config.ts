import { passwordProblem } from './auth.ts';

/**
 * TRUST_PROXY is the number of reverse proxies in front of the app (for example 1 behind one load
 * balancer). Unset or 0 trusts none, so a client cannot forge its IP with X-Forwarded-For. This is a
 * fact about the deployment, so it is never guessed from NODE_ENV.
 */
export function parseTrustProxy(value: string | undefined): number | false {
  if (value === undefined || value.trim() === '') return false;
  if (!/^\d+$/.test(value.trim())) throw new Error('TRUST_PROXY must be a whole number of proxy hops');
  const hops = Number(value);
  return hops > 0 ? hops : false;
}

export interface StartupConfig {
  production: boolean;
  url?: string;
  /** PGlite folder; undefined with no url means an in-memory database. */
  dataDir?: string;
  seed: 'never' | 'if-empty' | 'always';
  demoPassword?: string;
  /** Shows the "test data only" banner. */
  demoMode: boolean;
  /** Shows the public demo logins on the login page (local development only). */
  showDemoLogins: boolean;
  secureCookies: boolean;
}

/**
 * Reads how the server should start. DEMO_RESET=true runs a hosted demo in memory: fictional data is
 * created at every start and is gone after a restart, and it can never touch a real database.
 */
export function startupConfig(env: NodeJS.ProcessEnv): StartupConfig {
  const production = env.NODE_ENV === 'production';
  const url = env.DATABASE_URL || undefined;
  if (env.DEMO_RESET === 'true') {
    if (url) throw new Error('DEMO_RESET kan ikke bruges sammen med DATABASE_URL: demoen må aldrig røre en rigtig database.');
    const password = env.DEMO_PASSWORD ?? '';
    if (passwordProblem(password)) throw new Error('DEMO_RESET kræver en DEMO_PASSWORD på mindst 10 tegn med bogstaver og tal.');
    return { production, url: undefined, dataDir: undefined, seed: 'always', demoPassword: password, demoMode: true, showDemoLogins: false, secureCookies: production };
  }
  if (production && !url) throw new Error('DATABASE_URL skal være sat i produktion (eller DEMO_RESET=true til en demo).');
  return {
    production,
    url,
    dataDir: url ? undefined : env.PGLITE_DIR ?? '.data/pglite',
    seed: production ? 'never' : 'if-empty',
    demoMode: env.DEMO_MODE === 'true' || !production,
    showDemoLogins: !production,
    secureCookies: production,
  };
}
