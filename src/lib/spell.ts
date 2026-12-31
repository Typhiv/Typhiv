// Spelling rules: which words are checked, languages, mistakes that follow the text.
import type { SpellZones } from "../api";
import type { SpellRequest } from "./spell.worker";

export const SPELL_LANGS = ["fr", "en", "de"] as const;
export type SpellLang = (typeof SPELL_LANGS)[number];

/** `fr-FR` → `fr`. Returns null if the language has no dictionary: nothing is then checked rather than underlining everything. */
export function normalizeLang(code: string | null | undefined): SpellLang | null {
  const c = (code ?? "").toLowerCase().split(/[-_]/)[0];
  return (SPELL_LANGS as readonly string[]).includes(c!) ? (c as SpellLang) : null;
}

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; ko: (e: Error) => void }>();

type Req = SpellRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

function call<T>(req: Req): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./spell.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.error) w.ko(new Error(e.data.error)); else w.ok(e.data.result);
    };
  }
  const id = ++seq;
  return new Promise<T>((ok, ko) => {
    waiting.set(id, { ok: ok as (v: unknown) => void, ko });
    worker!.postMessage({ ...req, id });
  });
}

export const WORD_RE = /[\p{L}][\p{L}\p{M}'’-]*[\p{L}\p{M}]|\p{L}/gu;

export interface Fault { from: number; to: number; word: string; lang: SpellLang; /** present for a grammar remark (and not a spelling mistake) */ grammar?: { message: string; replacements: string[]; rule: string } }

/**
 * Remarks found in `was`, put back in place in `now`: shifted if the text changed before them, removed if their
 * passage was edited or something was written right next to it. Without this, a correction replaced the start of the word
 * and left extra letters.
 */
export function followFaults(faults: Fault[], was: string, now: string): Fault[] {
  if (was === now || !faults.length) return faults;
  const max = Math.min(was.length, now.length);
  let a = 0;
  while (a < max && was[a] === now[a]) a++;
  let b = 0;
  while (b < max - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
  const end = was.length - b, shift = now.length - was.length;
  return faults.flatMap((f) => (f.to < a ? [f] : f.from > end ? [{ ...f, from: f.from + shift, to: f.to + shift }] : []))
    .filter((f) => now.slice(f.from, f.to) === f.word);
}

/** Words never to report: acronyms (CAPITALS), mixed capitals/lower case (variable names, brands), very short ones. */
export function skipWord(w: string): boolean {
  if (w.length < 2) return true;
  if (w === w.toUpperCase() && w.length <= 6) return true;
  if (/\p{Ll}\p{Lu}/u.test(w)) return true;
  return false;
}

/** Language in force at a position, according to the `#set text(lang: …)` met before it. */
export function langAt(z: SpellZones, pos: number, fallback: SpellLang | null): SpellLang | null {
  let cur: SpellLang | null = fallback;
  let found = false;
  for (const m of z.langs) {
    if (m.at > pos) break;
    cur = normalizeLang(m.lang);
    found = true;
  }
  return found ? cur : fallback;
}

/** Mistakes of a text: `zones` (coming from the engine) says where the real text is. `known` = personal words already accepted. */
export async function findFaults(text: string, zones: SpellZones, fallback: SpellLang | null, known: (lang: SpellLang, w: string) => boolean): Promise<Fault[]> {
  const cand: Fault[] = [];
  for (const r of zones.ranges) {
    const chunk = text.slice(r.from, r.to);
    const lang = langAt(zones, r.from, fallback);
    if (!lang) continue;
    for (const m of chunk.matchAll(WORD_RE)) {
      const word = m[0];
      if (skipWord(word) || known(lang, word)) continue;
      const from = r.from + m.index!;
      cand.push({ from, to: from + word.length, word, lang });
    }
  }
  const byLang = new Map<SpellLang, Set<string>>();
  for (const c of cand) (byLang.get(c.lang) ?? byLang.set(c.lang, new Set()).get(c.lang)!).add(c.word);
  const bad = new Map<SpellLang, Set<string>>();
  await Promise.all([...byLang].map(async ([lang, set]) => bad.set(lang, new Set(await call<string[]>({ op: "check", lang, words: [...set] })))));
  return cand.filter((c) => bad.get(c.lang)?.has(c.word));
}

export const suggest = (lang: SpellLang, word: string) => call<string[]>({ op: "suggest", lang, word });
export const addToSpeller = (lang: SpellLang, word: string) => call<boolean>({ op: "add", lang, word });
/** Loads a dictionary in advance (at launch), so that the first check is fast. */
export const warmSpeller = (lang: SpellLang) => call<boolean>({ op: "ready", lang }).catch(() => false);
