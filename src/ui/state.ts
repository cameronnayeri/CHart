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
}

export interface State {
  project: Project;
  model: Model;
  /** Letter in the editor. */
  selected: string;
  view: View;
  /** Parameter panel shows every parameter, not only the default set. */
  showAll: boolean;
  /** Text in the word strip. */
  text: string;
}

export const DEFAULT_TEXT = 'nnoonon';
