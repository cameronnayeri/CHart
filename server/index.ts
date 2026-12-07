// Runs the file server on its own, without Vite. `npm run dev` already includes it,
// so this is for scripts and batch builds.
//   PROJECT_DIR=projects/my-font PORT=5174 npm run server

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createApi, initialProject } from './api.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
// Every font is a folder in projects/. The app opens PROJECT_DIR if it is set, else the
// folder opened last, else projects/untitled.
const projectsRoot = resolve(repoRoot, 'projects');
const projectDir = initialProject(projectsRoot, process.env.PROJECT_DIR && resolve(repoRoot, process.env.PROJECT_DIR));
const port = Number(process.env.PORT ?? 5174);

const api = createApi({ projectDir, projectsRoot, repoRoot });
createServer((req, res) => void api(req, res)).listen(port, '127.0.0.1', () => {
  console.log(`File server on http://127.0.0.1:${port}, project folder ${projectDir}`);
});
