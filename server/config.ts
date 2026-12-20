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
