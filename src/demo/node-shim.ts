/**
 * Stand-in for node:crypto and node:util in the browser demo. server/auth.ts imports them for password
 * hashing and session tokens, which the demo never uses: its own login lives in src/demo/server.ts.
 */
const unavailable = (name: string) => () => {
  throw new Error(`${name} is not available in the browser demo`);
};
export const createHash = unavailable('createHash');
export const randomBytes = unavailable('randomBytes');
export const scrypt = unavailable('scrypt');
export const timingSafeEqual = unavailable('timingSafeEqual');
export const promisify = (fn: unknown) => fn;
