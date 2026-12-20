/**
 * pg-mem checks values with Buffer.isBuffer, which browsers lack. The schema has no bytea columns, so
 * nothing in the demo is ever a Buffer: a stand-in that says so is enough. Any other Buffer use fails
 * loudly instead of silently doing the wrong thing.
 */
export function installBufferStub(): void {
  const g = globalThis as { Buffer?: unknown };
  if (g.Buffer !== undefined) return;
  const unsupported = () => {
    throw new Error('Binary data is not supported in the browser demo');
  };
  g.Buffer = { isBuffer: () => false, from: unsupported, alloc: unsupported, compare: unsupported };
}
