// What the letter editor works out from a letter (phase 10): what is under the pointer
// (a node, a handle, an edge, a whole part), what a marquee holds, how a movement on the
// page becomes hand edits, and how the two handles of a smooth node stay in line.
//
// Everything here is plain geometry on the model, with no interface code, so the browser
// tests check gestures and these functions are checked on their own.

import { type Pt, cubicAt, flatten, pt, winding } from './geometry.ts';
import type { Letter, PartInstance } from './assemble.ts';
import type { PNode } from './parts/index.ts';
import type { NodeDelta, NodeTarget, PartMove, Project, ShapeEdit } from './project.ts';

/** Whether a drag reaches every letter that uses the part, or this letter only. */
export type EditScope = 'letter' | 'part';

/** A node (`at`) or one of its handles. */
export interface Target {
  part: PartInstance;
  node: PNode;
  which: 'at' | 'in' | 'out';
}

/** An edge of a part's outline: the stretch between two neighbouring nodes. */
export interface EdgeHit {
  part: PartInstance;
  a: PNode;
  b: PNode;
}

export const targetName = (t: { node: PNode; which: 'at' | 'in' | 'out' }) => (t.which === 'at' ? t.node.name : `${t.node.name}.${t.which}`);

/** How a selected node is named: its part instance and its own name. */
export const nodeId = (partKey: string, node: string) => `${partKey}|${node}`;
export const splitNodeId = (id: string): { key: string; node: string } => {
  const i = id.indexOf('|');
  return { key: id.slice(0, i), node: id.slice(i + 1) };
};

const nodesOf = (part: PartInstance): PNode[] => part.shape.edges.flatMap((e) => e.nodes);

export const findNode = (part: PartInstance, name: string): PNode | undefined => nodesOf(part).find((n) => n.name === name);

/** Whether a node or handle of a part can be dragged. */
export const isEditable = (t: Target) => t.part.editable.includes(targetName(t));

/**
 * The pairs of nodes an outline runs between, as contoursOf draws them: around each
 * closed edge, or through every node of a part with open edges, then back to the first.
 */
export function outlinePairs(part: PartInstance): [PNode, PNode][] {
  const out: [PNode, PNode][] = [];
  const ring = (nodes: PNode[]) => {
    for (let i = 0; i < nodes.length; i++) out.push([nodes[i], nodes[(i + 1) % nodes.length]]);
  };
  if (part.shape.edges.every((e) => e.closed)) for (const e of part.shape.edges) ring(e.nodes);
  else ring(part.shape.edges.flatMap((e) => e.nodes));
  return out;
}

/** Points along the stretch from one node to the next. */
export function edgePoints(a: PNode, b: PNode, steps = 16): Pt[] {
  if (!a.out && !b.in) return [a.at, b.at];
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) out.push(cubicAt(a.at, a.out ?? a.at, b.in ?? b.at, b.at, i / steps));
  return out;
}

function distToPolyline(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i], b = poly[i + 1];
    const vx = b.x - a.x, vy = b.y - a.y;
    const len = vx * vx + vy * vy;
    const t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t)));
  }
  return best;
}

export interface HitOptions {
  /** Reach in font units (a few pixels at the editor's scale). */
  reach: number;
  /** Parts that take no part: locked or hidden layers. */
  skip?: (part: PartInstance) => boolean;
  /** Whether handles can be hit (not in the white or filled views). */
  handles?: boolean;
}

/** The node or handle nearest a point, within reach. A node wins over a handle at the same distance. */
export function nodeAt(letter: Letter, f: Pt, o: HitOptions): Target | null {
  let best: Target | null = null, bestD = o.reach;
  for (const part of letter.parts) {
    if (o.skip?.(part)) continue;
    for (const node of nodesOf(part)) {
      if (node.hidden) continue;
      for (const which of ['at', 'in', 'out'] as const) {
        if (which !== 'at' && o.handles === false) continue;
        const p = which === 'at' ? node.at : node[which];
        if (!p) continue;
        // Half a pixel's worth in favour of the node, as the editor has had it since phase 4.
        const d = Math.hypot(p.x - f.x, p.y - f.y) - (which === 'at' ? o.reach / 12 : 0);
        if (d < bestD) {
          bestD = d;
          best = { part, node, which };
        }
      }
    }
  }
  return best;
}

/** The edge nearest a point, within reach. Later parts are on top, so they win a tie. */
export function edgeAt(letter: Letter, f: Pt, o: HitOptions): EdgeHit | null {
  let best: EdgeHit | null = null, bestD = o.reach;
  for (let i = letter.parts.length - 1; i >= 0; i--) {
    const part = letter.parts[i];
    if (o.skip?.(part)) continue;
    for (const [a, b] of outlinePairs(part)) {
      if (a.hidden && b.hidden) continue;
      const d = distToPolyline(f, edgePoints(a, b));
      if (d < bestD - 1e-9) {
        bestD = d;
        best = { part, a, b };
      }
    }
  }
  return best;
}

/** The part whose black holds a point: the topmost one. */
export function partAt(letter: Letter, f: Pt, skip?: (part: PartInstance) => boolean): PartInstance | null {
  for (let i = letter.parts.length - 1; i >= 0; i--) {
    const part = letter.parts[i];
    if (skip?.(part)) continue;
    if (winding(part.shape.contours.map((c) => flatten(c, 16)), f) !== 0) return part;
  }
  return null;
}

/** Nodes that can be dragged inside a rectangle, as node ids. */
export function nodesInBox(letter: Letter, a: Pt, b: Pt, skip?: (part: PartInstance) => boolean): string[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const out: string[] = [];
  for (const part of letter.parts) {
    if (skip?.(part)) continue;
    for (const n of nodesOf(part)) {
      if (n.hidden || !part.editable.includes(n.name)) continue;
      if (n.at.x >= x0 && n.at.x <= x1 && n.at.y >= y0 && n.at.y <= y1) out.push(nodeId(part.key, n.name));
    }
  }
  return out;
}

// ---------- from a movement on the page to edits ----------

/** Where a hand edit on a node of a part is stored, in a scope. */
export function nodeTargetOf(letter: string, part: PartInstance, name: string, scope: EditScope): NodeTarget {
  return scope === 'part' ? { scope: 'part', part: part.type, node: name } : { scope: 'letter', letter, key: part.key, node: name };
}

/** The hand edit a node or handle carries now, in a scope. */
export function storedDelta(project: Project, letter: string, part: PartInstance, name: string, scope: EditScope): NodeDelta {
  const d = scope === 'part' ? project.parts[part.type]?.nodes[name] : project.letters[letter]?.nodes?.[`${part.key}.${name}`];
  return d ?? { dx: 0, dy: 0 };
}

/**
 * A hand edit moved by `d` font units on the page: into the part's own frame (a part
 * turned over runs backwards), as a share of its width and height.
 */
export function movedDelta(part: PartInstance, from: NodeDelta, d: Pt): NodeDelta {
  const { w, h } = part.frame;
  return { dx: from.dx + (d.x * part.orient.x) / w, dy: from.dy + (d.y * part.orient.y) / h, w, h };
}

/** What is selected in the editor: nodes, one handle on its own, whole parts. */
export interface Selection {
  /** Node ids (nodeId). */
  nodes: Set<string>;
  /** Part keys, selected whole. */
  parts: Set<string>;
  /** One handle, dragged on its own. */
  handle: { key: string; node: string; which: 'in' | 'out' } | null;
}

export const emptySelection = (): Selection => ({ nodes: new Set(), parts: new Set(), handle: null });
export const selectionSize = (s: Selection) => s.nodes.size + s.parts.size + (s.handle ? 1 : 0);

/** What a selection carried when a movement began: the edits it moves from. */
export interface MoveStart {
  nodes: { key: string; node: string; from: NodeDelta; at: Pt }[];
  parts: { key: string; from: PartMove; points: Pt[] }[];
}

/**
 * Everything a selection moves. Nodes of a part that is selected whole are left to the
 * part's own move. Nodes that cannot be dragged, and parts `skip` leaves out, stay.
 */
export function startMove(project: Project, letter: Letter, sel: Selection, scope: EditScope, skip?: (part: PartInstance) => boolean): MoveStart {
  const out: MoveStart = { nodes: [], parts: [] };
  for (const part of letter.parts) {
    if (skip?.(part)) continue;
    if (sel.parts.has(part.key)) {
      const b = boxOf(part);
      const points = nodesOf(part).filter((n) => !n.hidden).map((n) => n.at);
      points.push(pt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2));
      out.parts.push({ key: part.key, from: project.letters[letter.name]?.moves?.[part.key] ?? { dx: 0, dy: 0 }, points });
      continue;
    }
    for (const n of nodesOf(part)) {
      if (!sel.nodes.has(nodeId(part.key, n.name)) || !part.editable.includes(n.name)) continue;
      out.nodes.push({ key: part.key, node: n.name, from: storedDelta(project, letter.name, part, n.name, scope), at: n.at });
    }
  }
  return out;
}

/** The edits that move a selection by `d` font units from where it started. */
export function moveEdits(letter: Letter, start: MoveStart, d: Pt, scope: EditScope): ShapeEdit[] {
  const edits: ShapeEdit[] = [];
  const done = new Set<string>();
  for (const n of start.nodes) {
    const part = letter.parts.find((p) => p.key === n.key);
    if (!part) continue;
    const target = nodeTargetOf(letter.name, part, n.node, scope);
    // In part scope two instances of one part (the m's arches) share a node: move it once.
    const id = JSON.stringify(target);
    if (done.has(id)) continue;
    done.add(id);
    edits.push({ kind: 'node', target, delta: movedDelta(part, n.from, d) });
  }
  // Where a part sits belongs to the letter, whatever the scope.
  for (const p of start.parts) edits.push({ kind: 'move', letter: letter.name, key: p.key, move: { dx: p.from.dx + d.x, dy: p.from.dy + d.y } });
  return edits;
}

/** The points a movement carries, where they were when it began: what snapping lines up. */
export const movingPoints = (start: MoveStart): Pt[] => [...start.nodes.map((n) => n.at), ...start.parts.flatMap((p) => p.points)];

export function boxOf(part: PartInstance): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of part.shape.contours) {
    for (const p of flatten(c, 12)) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
  }
  return { x0, x1, y0, y1 };
}

/** The box around a selection, in glyph coordinates. Null when nothing is selected. */
export function selectionBox(letter: Letter, sel: Selection): { x0: number; x1: number; y0: number; y1: number } | null {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (p: Pt) => {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  };
  for (const part of letter.parts) {
    if (sel.parts.has(part.key)) {
      const b = boxOf(part);
      add(pt(b.x0, b.y0));
      add(pt(b.x1, b.y1));
      continue;
    }
    for (const n of nodesOf(part)) {
      if (sel.nodes.has(nodeId(part.key, n.name))) add(n.at);
      if (sel.handle && sel.handle.key === part.key && sel.handle.node === n.name && n[sel.handle.which]) add(n[sel.handle.which]!);
    }
  }
  return x0 === Infinity ? null : { x0, x1, y0, y1 };
}

// ---------- handles ----------

/** Degrees two handles may be out of line and still count as a smooth node. */
export const SMOOTH_TOLERANCE = 2;

/** A node whose two handles lie on one line through it: the curve passes without a corner. */
export function isSmooth(n: PNode): boolean {
  if (!n.in || !n.out) return false;
  const ax = n.at.x - n.in.x, ay = n.at.y - n.in.y, bx = n.out.x - n.at.x, by = n.out.y - n.at.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return false;
  const cos = (ax * bx + ay * by) / (la * lb);
  return cos > Math.cos((SMOOTH_TOLERANCE * Math.PI) / 180);
}

/**
 * Where the other handle of a smooth node goes when one is moved: opposite the moved
 * one, at the length it had, so the curve still passes without a corner.
 */
export function oppositeHandle(at: Pt, moved: Pt, other: Pt): Pt {
  const len = Math.hypot(other.x - at.x, other.y - at.y);
  const vx = moved.x - at.x, vy = moved.y - at.y;
  const l = Math.hypot(vx, vy);
  if (l < 1e-6) return other;
  return pt(at.x - (vx / l) * len, at.y - (vy / l) * len);
}

/** A movement held to the axis it mostly runs along (Shift on a node or a part). */
export function constrainAxis(d: Pt): Pt {
  return Math.abs(d.x) >= Math.abs(d.y) ? pt(d.x, 0) : pt(0, d.y);
}

/** A handle held to the nearest 45 degrees from its node (Shift on a handle), at the length it has. */
export function constrainAngle(at: Pt, handle: Pt): Pt {
  const vx = handle.x - at.x, vy = handle.y - at.y;
  const len = Math.hypot(vx, vy);
  if (len < 1e-6) return handle;
  const a = Math.round(Math.atan2(vy, vx) / (Math.PI / 4)) * (Math.PI / 4);
  return pt(at.x + Math.cos(a) * len, at.y + Math.sin(a) * len);
}
