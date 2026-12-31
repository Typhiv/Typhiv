// Spelling: starts the checks, personal dictionary, files left out, corrections.
import { api, errMsg } from "./api";
import { t } from "./i18n";
import { saveSettingsPatch } from "./actions";
import { findFaults, followFaults, langAt, normalizeLang, warmSpeller, type Fault, type SpellLang } from "./lib/spell";
import { useStore, toast } from "./store";
import { isReadOnly } from "./lib/readonly";
import { isSpellOff, renameInSpellOff, spellOffList, toggleSpellOff, type SpellOff } from "./lib/spell-scope";

const DICT_FILE = ".typhive-dictionary.json";

const prefs = () => useStore.getState().settings.prefs;

export const spellEnabled = () => prefs()["spellEnabled"] !== false;
/** Automatic correction: only if spelling itself is enabled. */
export const spellAutocorrect = () => spellEnabled() && prefs()["spellAutocorrect"] === true;

/** Spelling and grammar turned off for this file (or one of its folders) of this project? */
export const spellOffFor = (root: string, path: string) => isSpellOff(spellOffList(prefs(), root), path);

async function saveSpellOff(root: string, list: string[]) {
  const all: SpellOff = { ...((prefs()["spellOff"] as SpellOff | undefined) ?? {}) };
  if (list.length) all[root] = list; else delete all[root];
  await saveSettingsPatch({ prefs: { ...prefs(), spellOff: all } });
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}

/** Turns off or on the checking of a file (`dir = false`) or a whole folder (`dir = true`). */
export async function setSpellOff(root: string, path: string, dir: boolean) {
  const key = dir ? path.replace(/\/+$/, "") + "/" : path;
  const next = toggleSpellOff(spellOffList(prefs(), root), path, dir);
  await saveSpellOff(root, next);
  const off = next.includes(key);
  toast("success", off
    ? (dir ? `Orthographe désactivée pour le dossier « ${path} »` : `Orthographe désactivée pour « ${path} »`)
    : (dir ? `Orthographe réactivée pour le dossier « ${path} »` : `Orthographe réactivée pour « ${path} »`));
}

/** After a renaming or a move, the setting follows the file or folder. */
export async function followSpellOffRename(root: string, from: string, to: string) {
  const list = spellOffList(prefs(), root);
  const next = renameInSpellOff(list, from, to);
  if (next.join("\n") !== list.join("\n")) await saveSpellOff(root, next);
}

/** Language of the text when nothing is given by `#set text(lang: …)`: setting, otherwise the application's language. */
export function spellDefaultLang(): SpellLang | null {
  const p = prefs()["spellLang"];
  if (typeof p === "string" && p !== "auto") return normalizeLang(p);
  return normalizeLang(typeof prefs()["uiLang"] === "string" ? (prefs()["uiLang"] as string) : "fr");
}

const norm = (w: string) => w.replace(/[’‘]/g, "'").toLowerCase();

export function appWords(lang: string): string[] {
  const all = prefs()["customWords"] as Record<string, string[]> | undefined;
  return all?.[lang] ?? [];
}

export function projectWordsOf(root: string, lang: string): string[] {
  return useStore.getState().projectWords[root]?.[lang] ?? [];
}

/** Is the word accepted by the personal dictionary (application or project)? */
export function isKnown(root: string, lang: SpellLang, word: string): boolean {
  const w = norm(word);
  return appWords(lang).some((x) => norm(x) === w) || projectWordsOf(root, lang).some((x) => norm(x) === w);
}

/** Project dictionary as it is on disk; `null` if absent or unreadable. */
async function readProjectWords(root: string): Promise<Record<string, string[]> | null> {
  try {
    const parsed = JSON.parse(await api.readText(root, DICT_FILE)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    // File shared through Git, sometimes edited by hand: only lists of words are kept.
    const words: Record<string, string[]> = {};
    for (const [lang, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(list)) words[lang] = list.filter((w): w is string => typeof w === "string");
    }
    return words;
  } catch { return null; /* no project dictionary yet */ }
}

export async function loadProjectWords(root: string) {
  const words = (await readProjectWords(root)) ?? {};
  useStore.setState((s) => ({ projectWords: { ...s.projectWords, [root]: words }, spellRev: s.spellRev + 1 }));
}

/**
 * Changes the project dictionary starting from the file on disk (a colleague may have added words, received
 * through Git): only the word added or removed changes, the others stay.
 */
async function updateProjectWords(root: string, lang: string, change: (list: string[]) => string[]) {
  const all = { ...((await readProjectWords(root)) ?? useStore.getState().projectWords[root] ?? {}) };
  all[lang] = change(all[lang] ?? []);
  useStore.setState((s) => ({ projectWords: { ...s.projectWords, [root]: all } }));
  try {
    await api.writeText(root, DICT_FILE, JSON.stringify(all, null, 2) + "\n");
  } catch (e) {
    toast("error", `${t("Le dictionnaire du projet n'a pas pu être enregistré")} : ${errMsg(e)}`);
  }
}

export async function addWord(root: string, lang: SpellLang, word: string, where: "app" | "project") {
  const w = word.replace(/[’‘]/g, "'");
  if (where === "app") {
    const all = { ...((prefs()["customWords"] as Record<string, string[]> | undefined) ?? {}) };
    all[lang] = [...new Set([...(all[lang] ?? []), w])].sort((a, b) => a.localeCompare(b));
    await saveSettingsPatch({ prefs: { ...prefs(), customWords: all } });
  } else {
    await updateProjectWords(root, lang, (list) => [...new Set([...list, w])].sort((a, b) => a.localeCompare(b)));
  }
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}

export async function removeWord(root: string | null, lang: string, word: string, where: "app" | "project") {
  if (where === "app") {
    const all = { ...((prefs()["customWords"] as Record<string, string[]> | undefined) ?? {}) };
    all[lang] = (all[lang] ?? []).filter((x) => x !== word);
    await saveSettingsPatch({ prefs: { ...prefs(), customWords: all } });
  } else if (root) {
    await updateProjectWords(root, lang, (list) => list.filter((x) => x !== word));
  }
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}

/** Checks a .typ file and remembers the result (used by the editor, the status bar and the panel). */
export async function checkSpelling(root: string, path: string, text: string): Promise<Fault[]> {
  const key = root + "\0" + path;
  if (!spellEnabled() || isReadOnly(root) || !/\.typ$/i.test(path) || spellOffFor(root, path)) {
    if (useStore.getState().faults[key]?.length) useStore.setState((s) => ({ faults: { ...s.faults, [key]: [] } }));
    return [];
  }
  try {
    const zones = await api.spellZones(text);
    const faults = await findFaults(text, zones, spellDefaultLang(), (lang, w) => isKnown(root, lang, w));
    // Grammar remarks come later (online): in the meantime, the previous ones follow the text.
    const base = grammarBase.get(key);
    const grammar = base && followFaults(base.found, base.text, text).filter((g) => !faults.some((f) => f.from < g.to && f.to > g.from));
    useStore.setState((s) => ({ faults: { ...s.faults, [key]: faults }, ...(grammar ? { grammarFaults: { ...s.grammarFaults, [key]: grammar } } : {}) }));
    return faults;
  } catch {
    return [];
  }
}

/** Loads the dictionary of the default language in advance (French takes a few seconds the first time). */
export function warmSpelling() {
  const l = spellDefaultLang();
  if (l && spellEnabled()) void warmSpeller(l);
}

// ───────────── grammar (online, LanguageTool) ─────────────

/** Grammar: also turned off when spelling is disabled. */
export const grammarEnabled = () => spellEnabled() && prefs()["grammarOn"] === true;
const grammarUrl = () => (typeof prefs()["grammarUrl"] === "string" && (prefs()["grammarUrl"] as string).trim() ? (prefs()["grammarUrl"] as string).trim() : null);
const ignoredRules = () => (prefs()["grammarIgnored"] as string[] | undefined) ?? [];
const LT_LANG: Record<string, string> = { fr: "fr", en: "en-US", de: "de-DE" };
const lastChecked = new Map<string, string>();
/** Last remarks received, with the exact text where they were found. */
const grammarBase = new Map<string, { text: string; found: Fault[] }>();
let notifiedFail = 0;

export async function ignoreGrammarRule(rule: string) {
  await saveSettingsPatch({ prefs: { ...prefs(), grammarIgnored: [...new Set([...ignoredRules(), rule])] } });
  lastChecked.clear();
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}

/** Splits a masked text into blocks of at most `max` characters, at line ends. */
export function chunkLines(text: string, max: number): { offset: number; text: string }[] {
  const out: { offset: number; text: string }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + max);
    if (end < text.length) { const nl = text.lastIndexOf("\n", end); if (nl > start) end = nl + 1; }
    out.push({ offset: start, text: text.slice(start, end) });
    start = end;
  }
  return out;
}

const GRAMMAR_MAX_CHUNKS = 12;
const grammarCapWarned = new Set<string>();

/** Grammar remarks: only the text passages are sent (the code is replaced with spaces, positions stay exact). */
export async function checkGrammar(root: string, path: string, text: string): Promise<Fault[]> {
  const key = root + "\0" + path;
  const set = (f: Fault[]) => { grammarBase.set(key, { text, found: f }); useStore.setState((s) => ({ grammarFaults: { ...s.grammarFaults, [key]: f } })); };
  if (!grammarEnabled() || isReadOnly(root) || !/\.typ$/i.test(path) || !useStore.getState().online || spellOffFor(root, path)) { if (useStore.getState().grammarFaults[key]?.length) set([]); return []; }
  if (lastChecked.get(key) === text) return useStore.getState().grammarFaults[key] ?? [];
  try {
    const zones = await api.spellZones(text);
    const masked = text.replace(/[^\n]/g, " ").split("");
    for (const r of zones.ranges) for (let i = r.from; i < r.to && i < text.length; i++) masked[i] = text[i]!;
    const maskedText = masked.join("");
    const lang = langAt(zones, zones.ranges[0]?.from ?? 0, spellDefaultLang());
    const lt = lang ? LT_LANG[lang] : undefined;
    if (!lt || !maskedText.trim()) { set([]); return []; }
    const spell = useStore.getState().faults[key] ?? [];
    const ignored = new Set(ignoredRules());
    const found: Fault[] = [];
    // The whole document is checked, block by block (the public service limits the rate: requests are spaced out and
    // capped).
    const chunks = chunkLines(maskedText, 15000).filter((c) => c.text.trim());
    if (chunks.length > GRAMMAR_MAX_CHUNKS && !grammarCapWarned.has(key)) {
      grammarCapWarned.add(key);
      toast("info", "Document très long : la grammaire n'est vérifiée que sur les 180 000 premiers caractères.");
    }
    let n = 0;
    for (const ch of chunks.slice(0, GRAMMAR_MAX_CHUNKS)) {
      if (n++ > 0) await new Promise((r) => setTimeout(r, 350));
      for (const m of await api.grammarCheck(ch.text, lt, grammarUrl())) {
        const from = ch.offset + m.offset, to = from + m.length;
        if (ignored.has(m.rule) || text.slice(from, to) !== maskedText.slice(from, to) || !text.slice(from, to).trim()) continue;
        if (spell.some((f) => f.from < to && f.to > from)) continue;
        found.push({ from, to, word: text.slice(from, to), lang: lang!, grammar: { message: m.message, replacements: m.replacements, rule: m.rule } });
      }
    }
    lastChecked.set(key, text);
    set(found);
    return found;
  } catch (e) {
    if (Date.now() - notifiedFail > 120_000) { notifiedFail = Date.now(); toast("info", `Correction de grammaire indisponible : ${e instanceof Error ? e.message : String(e)}`); }
    return [];
  }
}
