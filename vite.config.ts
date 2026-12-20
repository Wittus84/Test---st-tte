import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// `--mode demo` builds the browser-only demo: the real server routes run in the page on pg-mem, with
// small stand-ins for express and node:crypto (see src/demo/).
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: [react()],
    resolve: {
      alias: demo
        ? [
            { find: /^express$/, replacement: here('./src/demo/express-shim.ts') },
            { find: /^node:(crypto|util)$/, replacement: here('./src/demo/node-shim.ts') },
          ]
        : [],
    },
    build: { outDir: demo ? 'dist/demo' : 'dist/client', emptyOutDir: true },
    server: {
      port: 5173,
      proxy: demo ? undefined : { '/api': 'http://localhost:3001' },
    },
    test: { include: demo ? ['tests/demo/**/*.test.ts'] : ['tests/*.test.ts'] },
  };
}) as never;
