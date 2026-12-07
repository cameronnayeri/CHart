// The part library. One generator per part, each a pure function from resolved
// values to edges with a fixed list of named nodes.

import type { PartType } from '../schema.ts';
import type { PartShape } from './types.ts';
import { stem, STEM_NODES, type StemInput } from './stem.ts';
import { arch, ARCH_NODES, type ArchInput } from './arch.ts';
import { round, ROUND_NODES, type RoundInput } from './round.ts';
import { crossbar, CROSSBAR_NODES, type CrossbarInput } from './crossbar.ts';
import { bowl, BOWL_NODES, type BowlInput } from './bowl.ts';
import { diagonal, DIAGONAL_NODES, type DiagonalInput } from './diagonal.ts';
import { dot, DOT_NODES, type DotInput } from './dot.ts';
import { spine, SPINE_NODES, type SpineInput } from './spine.ts';
import { hook, type HookInput } from './hook.ts';
import { roundC, roundE, archR, cutC, cutE, cutR, cutRoundAt, eCutSide, ROUND_C_NODES, ROUND_E_NODES, ARCH_R_NODES, type RoundCInput, type RoundEInput, type ArchRInput } from './clip.ts';

export * from './types.ts';
export { bowl, diagonal, dot, spine, hook, BOWL_NODES, DIAGONAL_NODES, DOT_NODES, SPINE_NODES };
export type { BowlInput, DiagonalInput, DotInput, SpineInput, HookInput };
export { stem, arch, round, crossbar, roundC, roundE, archR, cutC, cutE, cutR, cutRoundAt, eCutSide, STEM_NODES, ARCH_NODES, ROUND_NODES, CROSSBAR_NODES };
export type { StemInput, ArchInput, RoundInput, CrossbarInput, RoundCInput, RoundEInput, ArchRInput };

export interface PartInputs {
  stem: StemInput;
  arch: ArchInput;
  round: RoundInput;
  crossbar: CrossbarInput;
  bowl: BowlInput;
  hook: HookInput;
  diagonal: DiagonalInput;
  spine: SpineInput;
  dot: DotInput;
}

export const GENERATORS: { [K in PartType]: (input: PartInputs[K]) => PartShape } = {
  stem, arch, round, crossbar, bowl, diagonal, spine, dot, hook,
};

/** Node names of each part type, in the order every instance has them. */
export const NODE_NAMES: Record<PartType, readonly string[]> = {
  stem: STEM_NODES, arch: ARCH_NODES, round: ROUND_NODES, crossbar: CROSSBAR_NODES, bowl: BOWL_NODES,
  hook: ARCH_NODES, diagonal: DIAGONAL_NODES, spine: SPINE_NODES, dot: DOT_NODES,
};

/** Node names of a clipped part, by variant. A hook has the r's list: it ends in a cut terminal too. */
export const VARIANT_NODES: Record<'c' | 'e' | 'r', readonly string[]> = { c: ROUND_C_NODES, e: ROUND_E_NODES, r: ARCH_R_NODES };

/** The fixed node list a shape has to have: its part's, or its variant's when it was clipped. */
export const nodeNames = (s: PartShape): readonly string[] => (s.variant ? VARIANT_NODES[s.variant] : s.type === 'hook' ? ARCH_R_NODES : NODE_NAMES[s.type]);

/** Which letter each part is designed on, and which letters will inherit it (PLAN.md, "Parts"). */
export const PART_INFO: Record<PartType, { designedOn: string; inheritedBy: string }> = {
  stem: { designedOn: 'n', inheritedBy: 'every letter with a straight' },
  arch: { designedOn: 'n', inheritedBy: 'h m r u' },
  round: { designedOn: 'o', inheritedBy: 'c e' },
  crossbar: { designedOn: 'e', inheritedBy: 'f t z' },
  bowl: { designedOn: 'b', inheritedBy: 'd p q a g' },
  hook: { designedOn: 'j', inheritedBy: 'f t a g, tailed l' },
  diagonal: { designedOn: 'v', inheritedBy: 'w x y z k' },
  spine: { designedOn: 's', inheritedBy: 'no other letter' },
  dot: { designedOn: 'i', inheritedBy: 'j' },
};
