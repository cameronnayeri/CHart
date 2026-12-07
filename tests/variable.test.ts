// Phase 9: the variable font. Done when: "A Light to Bold variable font exports and
// interpolates without kinks."
//
// The designspace and its three UFOs validate; fontTools' interpolation check finds no
// problem (incompatible contours, wrong starting points, kinks); fontmake compiles a
// variable TTF with a weight axis from Light to Bold; the font at each master's place is
// that master, and between them each glyph's advance is between theirs; kerning works at
// any weight; OTS accepts it. The app's build route is checked at the end.

import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildModel } from '../src/core/assemble.ts';
import { kernKey, storeKern } from '../src/core/kerning.ts';
import { masterProject } from '../src/core/masters.ts';
import { presetProject } from '../src/core/presets.ts';
import { type Project, storeFontInfo } from '../src/core/project.ts';
import { masterSources, writeDesignspace } from '../src/core/variable.ts';
import { findFontmake, buildVariableWithFontmake } from '../server/fontmake.ts';
import { repoRoot, venvPython } from './helpers.ts';

const outDir = join(repoRoot, 'build/test/variable');

function project(): Project {
  let p = storeFontInfo(presetProject('grotesque'), 'family', 'Var Test');
  const m = buildModel(p);
  p = storeKern(p, kernKey(m, 'A', 'V', 'group'), -60);
  p = storeKern(p, kernKey(m, 'T', 'o', 'group'), -50);
  return p;
}

function writeFiles(dir: string, files: Record<string, string>) {
  rmSync(dir, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
}

const py = (script: string, ...args: string[]) => JSON.parse(execFileSync(venvPython!, ['-c', script, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

describe('the designspace', () => {
  const p = project();
  const { files, designspace, base } = writeDesignspace(p);
  const dir = join(outDir, 'ds');
  beforeAll(() => writeFiles(dir, files));

  it('holds three UFOs, Light, Regular and Bold, on a weight axis from 300 to 700 with the Regular as default', () => {
    expect(base).toBe('VarTest');
    expect(Object.keys(files).filter((f) => f.endsWith('/fontinfo.plist')).sort()).toEqual(['VarTest-Bold.ufo/fontinfo.plist', 'VarTest-Light.ufo/fontinfo.plist', 'VarTest-Regular.ufo/fontinfo.plist']);
    expect(files[designspace]).toContain('<axis tag="wght" name="Weight" minimum="300" maximum="700" default="400"/>');
  });

  it.skipIf(!venvPython)('reads with fontTools, and its masters pass the interpolation check', () => {
    const r = py(`
import sys, json
from fontTools.designspaceLib import DesignSpaceDocument
from fontTools.varLib import interpolatable
doc = DesignSpaceDocument.fromfile(sys.argv[1])
problems = []
import io, contextlib
out = io.StringIO()
with contextlib.redirect_stdout(out):
    code = interpolatable.main([sys.argv[1], "--json"])
print(json.dumps({"axes": [[a.tag, a.minimum, a.default, a.maximum] for a in doc.axes],
  "sources": [[s.styleName, s.location["Weight"]] for s in doc.sources],
  "instances": [i.styleName for i in doc.instances], "report": out.getvalue(), "code": code or 0}))`, join(dir, designspace));
    expect(r.axes).toEqual([['wght', 300, 400, 700]]);
    expect(r.sources).toEqual([['Light', 300], ['Regular', 400], ['Bold', 700]]);
    expect(r.instances).toEqual(['Light', 'Regular', 'Medium', 'SemiBold', 'Bold']);
    // Kinks, wrong starting points, contour order and compatibility, with fontTools' defaults.
    const report = r.report.trim() ? JSON.parse(r.report) : {};
    expect(report).toEqual({});
    expect(r.code).toBe(0);
  });
});

describe('the variable font from fontmake', async () => {
  const fm = await findFontmake(repoRoot);
  const p = project();

  it.skipIf(!fm.available)('compiles Light to Bold, and is each master at its place and between them in between', async () => {
    const { files, designspace } = writeDesignspace(p);
    const dir = join(outDir, 'vf');
    writeFiles(dir, files);
    const result = await buildVariableWithFontmake(fm.path!, join(dir, designspace), join(dir, 'out'));
    expect(result.ok, result.log).toBe(true);
    expect(result.outputs.map((o) => o.split(/[\\/]/).pop())).toEqual(['VarTest-VF.ttf']);
    const vf = result.outputs[0];
    const r = py(`
import sys, json
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.boundsPen import BoundsPen
import ots, uharfbuzz as hb
f = TTFont(sys.argv[1])
out = {"axes": [[a.axisTag, a.minValue, a.defaultValue, a.maxValue] for a in f["fvar"].axes],
       "named": [f["name"].getDebugName(i.subfamilyNameID) for i in f["fvar"].instances],
       "ots": ots.sanitize(sys.argv[1], capture_output=True).returncode, "at": {}}
for w in [300, 400, 550, 700]:
    inst = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {"wght": w})
    gs = inst.getGlyphSet()
    g = {}
    for name in inst.getGlyphOrder():
        bp = BoundsPen(gs); gs[name].draw(bp)
        g[name] = [inst["hmtx"][name][0], list(bp.bounds) if bp.bounds else None]
    out["at"][str(w)] = g
blob = hb.Blob.from_file_path(sys.argv[1])
font = hb.Font(hb.Face(blob))
out["shaped"] = {}
for w in [300, 550, 700]:
    font.set_variations({"wght": w})
    for t in ["AV", "To", "no"]:
        buf = hb.Buffer(); buf.add_str(t); buf.guess_segment_properties()
        hb.shape(font, buf, {"kern": True})
        out["shaped"][f"{w} {t}"] = sum(q.x_advance for q in buf.glyph_positions)
print(json.dumps(out))`, vf);
    expect(r.axes).toEqual([['wght', 300, 400, 700]]);
    expect(r.named).toEqual(['Light', 'Regular', 'Medium', 'SemiBold', 'Bold']);
    expect(r.ots).toBe(0);
    // At each master's place: that master's advances, and its bounds within a unit (the
    // TTF's curves are quadratic, fitted to the cubic ones within a unit).
    const sources = masterSources(p);
    for (const s of sources) {
      const at = r.at[String(s.location)];
      const m = buildModel(masterProject(p, s.id));
      for (const g of s.src.glyphs) {
        expect(at[g.name][0], `${s.id} ${g.name}`).toBe(g.advance);
      }
      for (const l of m.letters) {
        const b = at[l.name][1];
        const xMin = Math.min(...l.contours.flatMap((c) => [c.start.x, ...c.segs.map((x) => x.to.x)]));
        expect(Math.abs(b[0] - xMin), `${s.id} ${l.name}`).toBeLessThanOrEqual(1.5);
      }
    }
    // Between the Regular and the Bold, every advance is between theirs.
    for (const [name, [adv]] of Object.entries(r.at['550'] as Record<string, [number]>)) {
      const a = r.at['400'][name][0], b = r.at['700'][name][0];
      expect(adv, name).toBeGreaterThanOrEqual(Math.min(a, b));
      expect(adv, name).toBeLessThanOrEqual(Math.max(a, b));
    }
    // Kerning at every weight, the masters' and one between: the pairs as stored, and no
    // kerning where there is no pair.
    for (const w of ['300', '550', '700']) {
      const adv = (n: string) => r.at[w][n][0] as number;
      expect(r.shaped[`${w} AV`], w).toBe(adv('A') + adv('V') - 60);
      expect(r.shaped[`${w} To`], w).toBe(adv('T') + adv('o') - 50);
      expect(r.shaped[`${w} no`], w).toBe(adv('n') + adv('o'));
    }
  });

  it.skipIf(!fm.available)('builds in the app: the designspace and UFOs go to exports/, the variable TTF to exports/release/', async () => {
    const { createApi } = await import('../server/api.ts');
    const { createServer } = await import('node:http');
    const projectDir = mkdtempSync(join(tmpdir(), 'stb-vf-'));
    const api = createApi({ projectDir, repoRoot });
    const server = createServer((req, res) => void api(req, res));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const addr = server.address();
    try {
      const { files, designspace, base } = writeDesignspace(p);
      const res = await fetch(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/build-variable`, { method: 'POST', body: JSON.stringify({ name: base, designspace, files }) });
      const body = await res.json();
      expect(body.ok, body.log).toBe(true);
      expect(existsSync(join(projectDir, 'exports', designspace))).toBe(true);
      expect(existsSync(join(projectDir, 'exports', `${base}-Bold.ufo`, 'fontinfo.plist'))).toBe(true);
      expect(body.outputs.map((o: string) => o.split(/[\\/]/).pop())).toEqual([`${base}-VF.ttf`]);
      expect(existsSync(join(projectDir, 'exports', 'release', `${base}-VF.ttf`))).toBe(true);
      expect(body.checks.map((c: { problems: string[] }) => c.problems)).toEqual([[]]);
    } finally {
      server.close();
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
