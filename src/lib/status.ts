// Label of a project (to write, draft, to review, finished): names and colours. No side effects.
import type { ProjectState } from "../api";

export const STATE_NAMES: Record<ProjectState, string> = { todo: "À écrire", draft: "Brouillon", review: "À relire", done: "Fini" };
export const STATES = Object.keys(STATE_NAMES) as ProjectState[];
export const STATE_COLORS: Record<ProjectState, string> = { todo: "var(--dim)", draft: "var(--acc)", review: "var(--warn)", done: "var(--ok)" };
