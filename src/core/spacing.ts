// Sidebearings.
//
// PROVISIONAL. Phase 2 replaces this file's rule with the area engine (a port of
// HT Letterspacer tied to the n counter). Until then each side of a letter gets a
// fixed share of the n counter width, by the kind of shape on that side, so the word
// strip and exported fonts have plausible advances and they open and close with the
// counters. Nothing in a project file depends on these numbers.

export type SideKind = 'stem' | 'landing' | 'round';

/** Sidebearing as a share of the n counter width. */
export const PROVISIONAL_SIDE: Record<SideKind, number> = {
  stem: 0.25, // straight side of a stem
  landing: 0.235, // straight side under an arch, slightly tighter because the shoulder opens it
  round: 0.14, // widest point of a round
};

/** Word space as a share of the n counter width (PLAN.md, "Spacing"). */
export const PROVISIONAL_WORD_SPACE = 0.93;

export function provisionalSidebearing(kind: SideKind, counterWidth: number): number {
  return Math.max(0, counterWidth) * PROVISIONAL_SIDE[kind];
}
