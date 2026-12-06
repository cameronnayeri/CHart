// The part library. One generator per part, each a pure function from resolved
// values to edges with a fixed list of named nodes.

import type { PartType } from '../schema.ts';
import type { PartShape } from './types.ts';
import { stem, STEM_NODES, type StemInput } from './stem.ts';
import { arch, ARCH_NODES, type ArchInput } from './arch.ts';
import { round, ROUND_NODES, type RoundInput } from './round.ts';

export * from './types.ts';
export { stem, arch, round, STEM_NODES, ARCH_NODES, ROUND_NODES };
export type { StemInput, ArchInput, RoundInput };

export interface PartInputs {
  stem: StemInput;
  arch: ArchInput;
  round: RoundInput;
}

export const GENERATORS: { [K in PartType]: (input: PartInputs[K]) => PartShape } = { stem, arch, round };

/** Node names of each part type, in the order every instance has them. */
export const NODE_NAMES: Record<PartType, readonly string[]> = { stem: STEM_NODES, arch: ARCH_NODES, round: ROUND_NODES };

/** Which letter each part is designed on, and which letters will inherit it (PLAN.md, "Parts"). */
export const PART_INFO: Record<PartType, { designedOn: string; inheritedBy: string }> = {
  stem: { designedOn: 'n', inheritedBy: 'every letter with a straight' },
  arch: { designedOn: 'n', inheritedBy: 'h m r u' },
  round: { designedOn: 'o', inheritedBy: 'c e' },
};
