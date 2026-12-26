// Small bridges between components: the editor and the preview register here so that the panels
// (snippets, search, outline…) can drive them without going through React state.

/**
 * Text that just arrived from a colleague, by file ("folder\0file"). The editor displays it without putting it into
 * "undo": Ctrl+Z must only undo one's own typing, never the work received.
 */
export const received = new Map<string, string>();

export interface EditorHandle {
  insert(text: string): void;
  /** Inserts a snippet in VS Code format; Tab moves from one field to the next. */
  insertSnippet(body: string): void;
  goTo(line: number, column: number): void;
  goToOffset(pos: number): void;
  /** Position of the cursor in the text. */
  offset(): number;
  focus(): void;
  /** Is the cursor inside a $…$ formula? */
  inMath(): boolean;
  /** Selected passage (null: nothing selected). */
  selection(): { text: string; line1: number; line2: number } | null;
  /** Passage to correct: the selection, otherwise the cursor's paragraph (null: nothing written there). */
  passage(): import("./suggestions").Passage | null;
  cursor(): { line: number; column: number };
  /** Highlights all the occurrences of a text (`null` to clear). */
  highlight(query: string | null, caseSensitive?: boolean): void;
  /** Underlines the spelling and grammar mistakes found. */
  setFaults(faults: import("./spell").Fault[]): void;
  /** Replaces the text between two positions (used by spelling correction). */
  replaceRange(from: number, to: number, text: string, expected?: string): void;
  /** Several replacements at once (a single Ctrl+Z undoes them all). */
  edit(edits: { from: number; to: number; insert: string }[]): void;
  /** If the word right before the cursor is a snippet's prefix (`lookup` gives its text), replaces it. */
  expandPrefix(lookup: (word: string) => string | null): boolean;
  /** Selection, and what is written before and after it on its lines. */
  around(): { before: string; selected: string; after: string };
  /** Inserts a template of the "/" menu, with its fields to fill in. */
  insertTemplate(tpl: string): void;
  /** Surrounds the selection (or a sample text, which stays selected): `*bold*`, `#underline[…]`… */
  wrap(before: string, after: string, placeholder: string): void;
  /** Ctrl+B, Ctrl+I: makes bold or italic, or removes it. No effect if the cursor is not in the editor. */
  mark(mark: import("./marks").Mark): void;
  /** F12: opens the place where what is under the cursor is written. */
  definition(): void;
  /** Alt+F12: shows that code under the line, without leaving the place. */
  peek(): void;
  /** F2: rename everywhere what is under the cursor. */
  rename(): void;
  /** Puts a prefix at the start of the selected lines (`= `, `- `…); a second click removes it. */
  linePrefix(prefix: string): void;
  /** Whole text and full replacement (code formatting) keeping the cursor position. */
  getText(): string;
  replaceAll(text: string): void;
  /** AI change displayed in this file: accept or reject it (false if it is not there). */
  aiDecide(key: string, accepted: boolean): boolean;
  /** Suggested changes displayed in this file, at their current place. */
  proposals(): import("./ai-review").Placed[];
  /** Scrolls to a displayed AI change (false if it is not there). */
  aiReveal(key: string): boolean;
}
export interface PreviewHandle {
  /** Number (starting from 1) of the displayed page. */
  page(): number;
  scrollTo(page: number, x: number, y: number): void;
  flash(page: number, x: number, y: number): void;
  /** Scrolls to this point only if it is not already visible (the preview follows the cursor). */
  reveal(page: number, x: number, y: number): void;
}

export const editors: Record<string, EditorHandle | undefined> = {};
export const previews: Record<string, PreviewHandle | undefined> = {};

import type { RefReport } from "../api";
/** Last analysis of references by project (feeds completion after `@`). */
export const refsCache: Record<string, RefReport | undefined> = {};
