import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createApi } from './server/api.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const projectDir = resolve(repoRoot, process.env.PROJECT_DIR ?? 'projects/untitled');

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [
    {
      // The file server runs inside the dev server, so `npm run dev` is the only command needed.
      name: 'local-file-server',
      configureServer(server) {
        server.middlewares.use(createApi({ projectDir, repoRoot }));
      },
    },
  ],
  test: {
    include: ['tests/**/*.test.ts', 'spikes/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
