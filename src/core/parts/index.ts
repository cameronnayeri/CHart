// The part library. One generator per part, each a pure function from resolved
// values to edges with a fixed list of named nodes.

import type { PartType } from '../schema.ts';
import type { PartShape } from './types.ts';
import { stem, STEM_NODES, type StemInput } from './stem.ts';
import { arch, ARCH_NODES, type ArchInput } from './arch.ts';
import { round, ROUND_NODES, type RoundInput } from './round.ts';
import { crossbar, CROSSBAR_NODES, type CrossbarInput } from './crossbar.ts';
import { roundC, roundE, archR, cutC, cutE, cutR, ROUND_C_NODES, ROUND_E_NODES, ARCH_R_NODES, type RoundCInput, type RoundEInput, type ArchRInput } from './clip.ts';

export * from './types.ts';
export { stem, arch, round, crossbar, roundC, roundE, archR, cutC, cutE, cutR, STEM_NODES, ARCH_NODES, ROUND_NODES, CROSSBAR_NODES };
export type { StemInput, ArchInput, RoundInput, CrossbarInput, RoundCInput, RoundEInput, ArchRInput };

export interface PartInputs {
  stem: StemInput;
  arch: ArchInput;
  round: RoundInput;
  crossbar: CrossbarInput;
}

export const GENERATORS: { [K in PartType]: (input: PartInputs[K]) => PartShape } = { stem, arch, round, crossbar };

/** Node names of each part type, in the order every instance has them. */
export const NODE_NAMES: Record<PartType, readonly string[]> = { stem: STEM_NODES, arch: ARCH_NODES, round: ROUND_NODES, crossbar: CROSSBAR_NODES };

/** Node names of a clipped part, by variant. */
export const VARIANT_NODES: Record<'c' | 'e' | 'r', readonly string[]> = { c: ROUND_C_NODES, e: ROUND_E_NODES, r: ARCH_R_NODES };

/** The fixed node list a shape has to have: its part's, or its variant's when it was clipped. */
export const nodeNames = (s: PartShape): readonly string[] => (s.variant ? VARIANT_NODES[s.variant] : NODE_NAMES[s.type]);

/** Which letter each part is designed on, and which letters will inherit it (PLAN.md, "Parts"). */
export const PART_INFO: Record<PartType, { designedOn: string; inheritedBy: string }> = {
  stem: { designedOn: 'n', inheritedBy: 'every letter with a straight' },
  arch: { designedOn: 'n', inheritedBy: 'h m r u' },
  round: { designedOn: 'o', inheritedBy: 'c e' },
  crossbar: { designedOn: 'e', inheritedBy: 'f t' },
};
