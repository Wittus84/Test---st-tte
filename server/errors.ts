import { HttpError } from './http.ts';

/** Turns any error from a route into the status and body the API answers with. */
export function errorResponse(err: unknown): { status: number; body: { error: string; details?: unknown } } {
  if (err instanceof HttpError) return { status: err.status, body: { error: err.code, details: err.details } };
  if ((err as { type?: string }).type === 'entity.parse.failed') return { status: 400, body: { error: 'invalid_json' } };
  const code = (err as { code?: string }).code;
  if (code === '23503') return { status: 400, body: { error: 'invalid_reference' } };
  if (code === '23514' || code === '22P02' || code === '22007' || code === '22008') return { status: 400, body: { error: 'invalid_input' } };
  console.error(err);
  return { status: 500, body: { error: 'server_error' } };
}
