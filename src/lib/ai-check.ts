// Compilation d'essai des modifications proposées par l'IA, AVANT de les accepter : Typhive les applique en mémoire
// (jamais dans les fichiers), compile tout le projet et regarde si de NOUVELLES erreurs apparaissent. Tout le projet,
// parce qu'une modification peut citer un tableau (@tab:…), une image ou un fichier importé qui n'existe pas.
import type { CompileOutput, CompileRequest, Diag } from "../api";
import { applyEdit, type AiEdit, type EditState } from "./ai-edits";

/**
 * Résultat pour une modification : null = l'essai compile ; texte = la première nouvelle erreur ; false = impossible à
 * vérifier (le document avait déjà une erreur, qui est toujours là).
 */
export type EditCheck = string | null | false;

const keyOf = (d: Diag, main: string) => `${d.file ?? main}\u0000${d.message}`;
const errors = (o: CompileOutput) => o.diagnostics.filter((d) => d.severity === "error");

/** Erreurs de `trial` absentes de `base` (les numéros de ligne bougent avec la modification : on compare fichier + message). */
export function newErrors(base: CompileOutput, trial: CompileOutput, main: string): Diag[] {
  const known = new Set(errors(base).map((d) => keyOf(d, main)));
  return errors(trial).filter((d) => !known.has(keyOf(d, main)));
}

export const describe = (d: Diag, main: string) => `${d.file ?? main}:${d.line} : ${d.message}`;

/** Ce que donne un essai : nouvelles erreurs, et le document compile-t-il VRAIMENT (sinon : erreurs d'avant, toujours là) ? */
export interface Verdict { errors: Diag[]; sure: boolean; old: Diag[] }

/** Erreurs normales quand un chapitre est compilé tout seul : ses renvois visent d'autres fichiers du document. */
const ALONE_OK = /does not exist in the document|does not contain a bibliography|cannot reference/;

/**
 * Essai d'un ensemble de fichiers changés. Compiler le document principal ne suffit pas dans deux cas : le fichier changé n'y
 * est pas utilisé (Typst ne le lit même pas), ou le document avait déjà une erreur (Typst s'arrête avant). Le fichier est
 * alors compilé aussi tout seul. Cas courant (le document compile et lit tous les fichiers changés) : UNE seule compilation.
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
    const others = Object.keys(changed).filter((f) => f !== x.main && /\.typ$/i.test(f));
    let checked = others.length > 0 && Object.keys(changed).every((f) => others.includes(f));
    for (const f of others) {
      if (!old.length && trial.files?.includes(f)) continue; // déjà compilé avec le document
      const alone = await run(f, changed);
      const left = errors(alone).filter((d) => !ALONE_OK.test(d.message));
      const fresh = left.length ? newErrors(await base(f), alone, f).filter((d) => left.includes(d)) : [];
      if (fresh.length) return { errors: fresh, sure: false, old };
      if (left.length) checked = false;
    }
    return { errors: [], sure: !old.length || checked, old };
  };
}

export interface TrialInput {
  root: string;
  main: string;
  /** Textes non enregistrés (ils comptent, comme pour l'aperçu). */
  unsaved: Record<string, string>;
  edits: AiEdit[];
  states: EditState[];
  /** Texte actuel d'un fichier du projet (null : il n'existe pas encore). */
  read: (file: string) => Promise<string | null>;
  compile: (req: CompileRequest) => Promise<CompileOutput>;
}

/** Plus de modifications que cela dans une réponse : on n'essaie que l'ensemble (sans chercher laquelle casse). */
const ONE_BY_ONE = 8;

/**
 * Essaie les modifications encore « à décider ». Renvoie, pour chacune, null (ça compile) ou la nouvelle erreur ;
 * undefined pour celles déjà décidées ou qui ne s'appliquent pas (passage introuvable : déjà signalé autrement).
 * Une seule compilation si tout va bien ; sinon une par modification, pour savoir laquelle casse le document.
 */
export async function trialChecks(x: TrialInput): Promise<(EditCheck | undefined)[]> {
  const out: (EditCheck | undefined)[] = x.edits.map(() => undefined);
  const texts = new Map<string, string | null>();
  const get = async (f: string) => {
    if (!texts.has(f)) texts.set(f, f in x.unsaved ? x.unsaved[f]! : await x.read(f).catch(() => null));
    return texts.get(f)!;
  };
  // Applique une liste de modifications en mémoire ; renvoie les fichiers changés (ou null si l'une ne s'applique pas).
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
  const together = await applyAll(todo);
  const all = together ? await trial(together) : null;
  if (all && (!all.errors.length || todo.length > ONE_BY_ONE)) {
    for (const i of todo) out[i] = result(all);
    return out;
  }
  let someAlone = false;
  for (const i of todo) {
    out[i] = result(await trial((await applyAll([i]))!));
    if (typeof out[i] === "string") someAlone = true;
  }
  // Chacune passe seule mais pas ensemble (deux modifications incompatibles) : on le dit pour toutes.
  if (!someAlone && all) for (const i of todo) out[i] = result(all);
  return out;
}

// ───────────── ne montrer que des propositions qui compilent ─────────────

export interface Checked { content: string; checks?: (EditCheck | undefined)[]; dropped?: { file: string; err: string }[] }

/**
 * Fait compiler une réponse de l'IA avant de la montrer : si une modification empêche le document de compiler, `redo` la
 * fait refaire (`tries` fois au plus). Celles qui ne compilent toujours pas sont retirées de la réponse, avec leur erreur.
 * `check` : null s'il n'y a rien à essayer, ou si l'essai lui-même est impossible.
 */
export async function onlyCompiling<R extends { content: string }>(first: R, x: {
  tries: number;
  check: (r: R) => Promise<(EditCheck | undefined)[] | null>;
  /** Nouvelle réponse de l'IA ; null : elle n'a rien proposé d'autre, ou elle a été arrêtée. */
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
  // Après un retrait, ce qui reste est essayé de nouveau : une modification peut dépendre de celle qu'on vient de retirer.
  for (let bad = failed(); bad.length; bad = failed()) {
    const files = x.files(r);
    dropped.push(...bad.map((i) => ({ file: files[i]!, err: checks![i] as string })));
    r = x.remove(r, bad);
    checks = await x.check(r);
  }
  return { ...r, ...(checks ? { checks } : {}), ...(dropped.length ? { dropped } : {}) };
}
