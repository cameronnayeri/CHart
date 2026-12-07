// A project as one file (the web version, after phase 10). A project is a folder:
// project.json, its history, the drawing aids, snapshots, a reference font. To move one
// between the app on a computer and the app in a browser it travels as a zip of that
// folder, which is also what Finder's Compress makes of a folder in projects/.
//
// Exports are left out both ways: they are made from the project and are not part of it.

const decoder = new TextDecoder();

/** A project's files as they go into a zip: inside a folder of the project's name. */
export function projectToFiles(name: string, files: Record<string, Uint8Array | string>): Record<string, Uint8Array | string> {
  const out: Record<string, Uint8Array | string> = {};
  for (const [path, body] of Object.entries(files)) if (keep(path)) out[`${name}/${path}`] = body;
  return out;
}

const keep = (path: string) =>
  !path.startsWith('exports/') && !path.split('/').some((s) => s === '' || s === '..' || s === '.DS_Store' || s === '__MACOSX' || s.startsWith('._') || s.includes('.tmp-'));

/**
 * The project in a zip's files, whatever folder it was zipped inside, without what a
 * Mac adds (.DS_Store, __MACOSX). A single JSON file is taken as the project.json.
 * Throws when there is no project, more than one, or one that cannot be read.
 */
export function projectFromFiles(files: Record<string, Uint8Array>, single?: string): Record<string, Uint8Array> {
  if (single !== undefined) {
    check(files[single]);
    return { 'project.json': files[single] };
  }
  const found = Object.keys(files).filter((p) => !p.startsWith('__MACOSX/') && (p === 'project.json' || p.endsWith('/project.json')));
  if (!found.length) throw new Error('No project.json in this file: it is not a CHart project');
  if (found.length > 1) throw new Error('There is more than one project in this file. Zip one project folder at a time');
  const root = found[0].slice(0, -'project.json'.length);
  check(files[found[0]]);
  const out: Record<string, Uint8Array> = {};
  for (const [path, body] of Object.entries(files)) {
    if (!path.startsWith(root)) continue;
    const rel = path.slice(root.length);
    if (keep(rel)) out[rel] = body;
  }
  return out;
}

/** A project.json this app can open, or an error that says why not. */
function check(body: Uint8Array | undefined): void {
  if (!body) throw new Error('No project.json in this file');
  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(body));
  } catch {
    throw new Error('The project.json in this file cannot be read');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('The project.json in this file is not a project');
}
