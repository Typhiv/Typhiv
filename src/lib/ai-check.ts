// Trial compilation of the changes suggested by the AI, BEFORE accepting them: Typhiv applies them in memory
// (never in the files), compiles the whole project and looks whether NEW errors appear. The whole project,
// because a change may refer to a table (@tab:…), an image or an imported file that does not exist.
import type { CompileOutput, CompileRequest, Diag } from "../api";
import { applyEdit, type AiEdit, type EditState } from "./ai-edits";

/**
 * Result for a change: null = the trial compiles; text = the first new error; false = impossible to
 * check (an error was already there and still is, or nothing uses this file).
 */
export type EditCheck = string | null | false;

const keyOf = (d: Diag, main: string) => `${d.file ?? main}\u0000${d.message}`;
const errors = (o: CompileOutput) => o.diagnostics.filter((d) => d.severity === "error");

/** Errors of `trial` absent from `base` (line numbers move with the change: we compare file + message). */
export function newErrors(base: CompileOutput, trial: CompileOutput, main: string): Diag[] {
  const known = new Set(errors(base).map((d) => keyOf(d, main)));
  return errors(trial).filter((d) => !known.has(keyOf(d, main)));
}

export const describe = (d: Diag, main: string) => `${d.file ?? main}:${d.line} : ${d.message}`;

/** What a trial gives: new errors, is the result PROVEN, and the earlier errors, still there. */
export interface Verdict { errors: Diag[]; sure: boolean; old: Diag[] }

/** Normal errors when a chapter is compiled on its own: its references target other files of the document. */
const ALONE_OK = /does not exist in the document|does not contain a bibliography|cannot reference/;

/**
 * Trial of a set of changed files. Compiling the main document is not enough in two cases: the changed file is not
 * used there (Typst does not even read it), or the document already had an error (Typst stops before). The file is
 * then also compiled on its own. `sure` demands a proof for EACH changed file: read by a compilation without error
 * (a .bib or .csv that nothing reads was thus not checked). Common case (the document compiles and reads all the changed files): ONE compilation.
 */
export function makeTrial(x: { root: string; main: string; unsaved: Record<string, string>; compile: (req: CompileRequest) => Promise<CompileOutput> }): (changed: Record<string, string>) => Promise<Verdict> {
  const run = (main: string, changed: Record<string, string>) => x.compile({ root: x.root, main, overlay: { ...x.unsaved, ...changed } });
  const before = new Map<string, Promise<CompileOutput>>();
  const base = (main: string) => { if (!before.has(main)) before.set(main, run(main, {})); return before.get(main)!; };
  return async (changed) => {
    const trial = await run(x.main, changed);
    const old = errors(trial);
    const bad = old.length ? newErrors(await base(x.main), trial, x.main) : [];
    if (bad.length) return { errors: bad, sure: false, old: [] };
    const proved = new Set<string>(old.length ? [] : [x.main, ...(trial.files ?? [])]);
    const kept = [...old];
    for (const f of Object.keys(changed).filter((f) => f !== x.main && /\.typ$/i.test(f))) {
      if (proved.has(f)) continue; // already compiled with the document
      const alone = await run(f, changed);
      const left = errors(alone).filter((d) => !ALONE_OK.test(d.message));
      const fresh = left.length ? newErrors(await base(f), alone, f).filter((d) => left.includes(d)) : [];
      if (fresh.length) return { errors: fresh, sure: false, old };
      if (left.length) kept.push(...left);
      else for (const g of [f, ...(alone.files ?? [])]) proved.add(g);
    }
    return { errors: [], sure: Object.keys(changed).every((f) => proved.has(f)), old: kept };
  };
}

export interface TrialInput {
  root: string;
  main: string;
  /** Unsaved texts (they count, as for the preview). */
  unsaved: Record<string, string>;
  edits: AiEdit[];
  states: EditState[];
  /** Current text of a project file (null: it does not exist yet). */
  read: (file: string) => Promise<string | null>;
  compile: (req: CompileRequest) => Promise<CompileOutput>;
}

/** Compilations at most to find the faulty changes of an answer (very long and very faulty). */
const MAX_TRIALS = 60;

/**
 * Tries the changes still "to be decided". Returns, for each, null (it compiles) or the new error;
 * undefined for those already decided or that do not apply (passage not found: already reported otherwise).
 * A single compilation if all goes well. Otherwise, the list is cut in two, again and again, down to the faulty
 * changes (a single one out of 30: about ten compilations): the others compile TOGETHER and are kept.
 */
export async function trialChecks(x: TrialInput): Promise<(EditCheck | undefined)[]> {
  const out: (EditCheck | undefined)[] = x.edits.map(() => undefined);
  const texts = new Map<string, string | null>();
  const get = async (f: string) => {
    if (!texts.has(f)) texts.set(f, f in x.unsaved ? x.unsaved[f]! : await x.read(f).catch(() => null));
    return texts.get(f)!;
  };
  // Applies a list of changes in memory; returns the changed files (or null if one of them does not apply).
  const applyAll = async (ids: number[]) => {
    const changed: Record<string, string> = {};
    for (const i of ids) {
      const e = x.edits[i]!;
      const cur = e.file in changed ? changed[e.file]! : await get(e.file);
      const r = applyEdit(cur, e);
      if (!r.ok) return null;
      changed[e.file] = r.text;
    }
    return changed;
  };
  const todo: number[] = [];
  for (const [i, e] of x.edits.entries()) {
    if ((x.states[i] ?? "todo") !== "todo" || !/\.(typ|bib|ya?ml|csv|json|toml|txt)$/i.test(e.file)) continue;
    if (await applyAll([i])) todo.push(i);
  }
  if (!todo.length) return out;
  const trial = makeTrial(x);
  const result = (v: Verdict): EditCheck => (v.errors.length ? describe(v.errors[0]!, x.main) : v.sure ? null : false);
  let good: number[] = [];
  let proof: Verdict | null = null; // last successful trial: that of all the changes in `good`
  let left = MAX_TRIALS;
  /** Tries `ids` with those already kept; null: they do not all apply together. */
  const attempt = async (ids: number[]): Promise<Verdict | null> => {
    const all = [...good, ...ids].sort((a, b) => a - b);
    const changed = await applyAll(all);
    if (!changed) return null;
    left--;
    const v = await trial(changed);
    if (!v.errors.length) { good = all; proof = v; }
    return v;
  };
  /** Number of changes kept when this one failed: tried again if there have been others since. */
  const failedAt = new Map<number, number>();
  const search = async (ids: number[]): Promise<void> => {
    const v = await attempt(ids);
    if (v && !v.errors.length) return;
    if (ids.length === 1 || left <= 0) {
      for (const i of ids) {
        // Incompatible with another one (same passage): what it gives on its own.
        out[i] = result(v ?? await trial((await applyAll([i]))!));
        if (typeof out[i] === "string") failedAt.set(i, good.length);
      }
      return;
    }
    const half = ids.length >> 1;
    await search(ids.slice(0, half));
    await search(ids.slice(half));
  };
  await search(todo);
  // A change may refer to what ANOTHER one, kept after it, adds (a table and its reference).
  for (let again = true; again;) {
    again = false;
    for (const [i, n] of [...failedAt]) {
      if (n === good.length || left <= 0) continue;
      const v = await attempt([i]);
      if (v && !v.errors.length) { failedAt.delete(i); again = true; } else failedAt.set(i, good.length);
    }
  }
  if (proof) for (const i of good) out[i] = result(proof);
  return out;
}

// ───────────── only showing suggestions that compile ─────────────

export interface Checked { content: string; checks?: (EditCheck | undefined)[]; dropped?: { file: string; err: string }[] }

/**
 * Has an AI answer compiled before showing it: if a change prevents the document from compiling, `redo` has it
 * redone (`tries` times at most). Those that still do not compile are removed from the answer, with their error.
 * `check`: null if there is nothing to try, or if the trial itself is impossible.
 */
export async function onlyCompiling<R extends { content: string }>(first: R, x: {
  tries: number;
  check: (r: R) => Promise<(EditCheck | undefined)[] | null>;
  /** New answer from the AI; null: it suggested nothing else, or it was stopped. */
  redo: (r: R, errors: string[]) => Promise<R | null>;
  files: (r: R) => string[];
  remove: (r: R, edits: number[]) => R;
}): Promise<R & Checked> {
  let r = first;
  let checks = await x.check(r);
  const failed = () => (checks ?? []).flatMap((c, i) => (typeof c === "string" ? [i] : []));
  for (let n = 0; n < x.tries && failed().length; n++) {
    const next = await x.redo(r, [...new Set(failed().map((i) => checks![i] as string))]).catch(() => null);
    if (!next) break;
    r = next;
    checks = await x.check(r);
  }
  const dropped: { file: string; err: string }[] = [];
  // After a removal, what is left is tried again: a change may depend on the one just removed.
  for (let bad = failed(); bad.length; bad = failed()) {
    const files = x.files(r);
    dropped.push(...bad.map((i) => ({ file: files[i]!, err: checks![i] as string })));
    r = x.remove(r, bad);
    checks = await x.check(r);
  }
  return { ...r, ...(checks ? { checks } : {}), ...(dropped.length ? { dropped } : {}) };
}
