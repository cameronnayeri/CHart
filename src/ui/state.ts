// What the interface shows. The project is the only thing that is saved.

import type { Model } from '../core/assemble.ts';
import type { Project } from '../core/project.ts';

export interface View {
  /** W: counters and side spaces filled, letters empty. */
  white: boolean;
  /** Space: filled letters, no nodes. */
  filled: boolean;
  /** G: metric lines and guides. */
  guides: boolean;
  /** R: the rhythm strip under the word strip. */
  rhythm: boolean;
  /** O: related letters stacked on the selected one in the editor. */
  overlay: boolean;
  /** M: the selected letter flipped left to right, to expose asymmetry. */
  mirror: boolean;
}

export interface State {
  project: Project;
  /** Folder name of the open project (phase 6). */
  projectName: string;
  /** Typed into the panel's filter: rows whose name or id contains it. Empty shows the usual set. */
  filter: string;
  model: Model;
  /** Letter in the editor. */
  selected: string;
  view: View;
  /** Parameter panel shows every parameter, not only the default set. */
  showAll: boolean;
  /** Text in the word strip. */
  text: string;
  /** What a typed value changes: the shared value, or the selected letter's own. */
  scope: 'all' | 'letter';
  /** Letters whose shape or spacing the last edit changed. */
  affected: Set<string>;
}

export const DEFAULT_TEXT = 'nnoonon';

/** Where the cursor is over a side space in the word strip, shared by the strip and the rhythm strip. */
export interface SideHover {
  index: number;
  side: 'left' | 'right';
}
