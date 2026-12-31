// Citation style, and lists of acronyms, abbreviations and terms: what their windows do.
import { api, errMsg, type BibSource, type GlossList, type GlossWord, type TextEdit } from "../api";
import { currentLang, t } from "../i18n";
import { NEW_BIB } from "../lib/bib-files";
import { editors } from "../lib/bridge";
import { citation } from "../lib/sources";
import { askFile, getProject, toast, useStore } from "../store";
import { beforeText, textEnd } from "../lib/insert-place";
import { compileTarget, overlayOf, requestCompile } from "./compile";
import { requestOf } from "./data";
import { loadRefs } from "./editing";
import { openFile, setMainFile, writeRange } from "./files";
import { refreshTree } from "./projects";

const typed = (root: string) => { const p = getProject(root); return p ? overlayOf(p) : {}; };
export const readGlossary = (root: string) => api.glossaryRead(root, typed(root));
export const readCiteState = (root: string) => api.citeState(root, typed(root));

const textOf = async (root: string, file: string) => getProject(root)?.buffers[file] ?? (await api.readText(root, file));

/** Texts of the files once the passages are replaced; several passages of one file are given in order. */
export async function withEdits(root: string, edits: TextEdit[]): Promise<Record<string, { before: string; after: string }>> {
  const out: Record<string, { before: string; after: string }> = {};
  for (const file of new Set(edits.map((e) => e.file))) {
    const before = await textOf(root, file);
    let after = before;
    // From the end; at the same place (empty file), the first of the list stays first.
    for (const e of edits.filter((x) => x.file === file).reverse().sort((a, b) => b.from - a.from)) after = after.slice(0, e.from) + e.insert + after.slice(e.to);
    // The file keeps its line endings.
    out[file] = { before, after: before.includes("\r\n") ? after.replace(/\r?\n/g, "\r\n") : after };
  }
  return out;
}

/** Writes them: in the editor for the open tabs (Ctrl+Z undoes it), otherwise straight into the file, without opening it. */
async function write(root: string, files: Record<string, { before: string; after: string }>) {
  for (const [file, { before, after }] of Object.entries(files)) {
    const p = getProject(root);
    if (p?.buffers[file] === undefined && p?.active !== file) { await api.writeText(root, file, after); continue; }
    if ((await textOf(root, file)) !== before) throw new Error(t("Le texte a changé entre-temps : réessayez."));
    let from = 0, end = 0;
    while (from < Math.min(before.length, after.length) && before[from] === after[from]) from++;
    while (end < Math.min(before.length, after.length) - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
    await writeRange(root, file, before, { from, to: before.length - end, insert: after.slice(from, after.length - end) });
  }
}

/**
 * Tried in memory before being written: a document that compiled must still compile. Returns Typst's message otherwise.
 */
async function refusal(root: string, files: Record<string, { before: string; after: string }>): Promise<string | null> {
  const req = requestOf(root);
  if (!req || !getProject(root)?.compile.ok) return null;
  const r = await api.checkCompile({ ...req, overlay: { ...req.overlay, ...Object.fromEntries(Object.entries(files).map(([f, x]) => [f, x.after])) } });
  // The main file has just been chosen: its own errors were not seen yet, they are not ours.
  if (!r.ok && chosen.has(root) && !(await api.checkCompile(req)).ok) return null;
  return r.ok ? null : (r.diagnostics.find((d) => d.severity === "error")?.message ?? t("Le document ne compile pas."));
}

const settled = async (root: string) => { chosen.delete(root); await refreshTree(root, true); requestCompile(root, true); void loadRefs(root, true); };

/** Prepares the `references/` folder: the engine first searches the whole project, and adds only what exists nowhere. */
export async function prepareReferences(root: string): Promise<boolean> {
  try {
    const written = await api.referencesInstall(root, currentLang());
    await settled(root);
    if (written.length) toast("success", t("Dossier « references » prêt : {files}", { files: written.map((f) => f.split("/").pop()).join(", ") }));
    else toast("info", "Tout existe déjà dans ce projet : rien n'a été ajouté.");
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** Uses this citation style everywhere; adds the bibliography at the end of the document if there is none. */
export async function setCiteStyle(root: string, style: string): Promise<boolean> {
  try {
    // Nothing found in the project: its folder is made first.
    if (!(await readCiteState(root)).sources.length) await api.referencesInstall(root, currentLang());
    const files = await withEdits(root, (await needed(root, (main) => api.citeChange(root, main, typed(root), style))).edits);
    const bad = await refusal(root, files);
    if (bad) { toast("error", t("Ce style ne convient pas à votre document, rien n'a été changé : {err}", { err: bad })); return false; }
    await write(root, files);
    await settled(root);
    toast("success", "Style des citations changé.");
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

/** The lists belong to the main file, even if the preview shows another one. */
const mainOf = (root: string) => { const p = getProject(root); return p ? (p.main ?? compileTarget(p)) : null; };

/** Main file; made if the project has no document at all, so that there is something to connect the lists and sources to. */
async function ensureMain(root: string): Promise<string> {
  const known = mainOf(root);
  if (known) return known;
  await api.writeText(root, "main.typ", `#set text(lang: "${currentLang()}")\n\n= ${t("Mon document")}\n`);
  await refreshTree(root, true);
  await openFile(root, "main.typ");
  toast("info", "Ce projet n'avait pas encore de document : « main.typ » a été créé.");
  return "main.typ";
}

/** Asks which file is the document, inside the open window if it can (what is being filled in there stays). */
export const mainAsker: { current: ((files: string[]) => Promise<string | null>) | null } = { current: null };
/** Projects whose main file has just been chosen by this question, until what was asked is written. */
const chosen = new Set<string>();

/**
 * What the document needs (`#import`, lists, bibliography). Before writing in a main file nothing designates (no `main.typ`, several
 * files), the user says which one it is, once: asked by the user, 31 Dec 2026.
 */
async function needed(root: string, needs: (main: string) => Promise<TextEdit[]>): Promise<{ main: string; edits: TextEdit[] }> {
  const main = await ensureMain(root), edits = await needs(main);
  if (!edits.some((e) => e.file === main)) return { main, edits };
  const files = await api.mainChoices(root);
  if (!files.length) return { main, edits };
  const before = useStore.getState().modal;
  const file = files.length === 1 ? files[0]! : await (mainAsker.current ?? ((list) => askFile({ title: "Quel est votre document principal ?", files: list }).finally(() => useStore.setState({ modal: before }))))(files);
  if (!file) throw new Error(t("Rien n'a été changé : Typhiv doit savoir quel fichier est votre document principal."));
  await setMainFile(root, file);
  chosen.add(root);
  return file === main ? { main, edits } : { main: file, edits: await needs(file) };
}

/** Adds, changes or deletes a word. The first one of a project also adds the `references/` folder and its two lines in the main file. */
export async function saveWord(root: string, list: Pick<GlossList, "name" | "file">, action: "add" | "change" | "delete", word: GlossWord): Promise<string | null> {
  try {
    await ensureMain(root);
    if (action === "add" && list.file.startsWith("references/")) await api.referencesInstall(root, currentLang());
    const edit = await api.glossaryEdit(root, typed(root), list.file, list.name, action, word);
    // Only our own lists need the lines in the main file: a list of the user's template is already used by its code.
    const edits = [edit, ...(action === "delete" || !list.file.startsWith("references/") ? [] : (await needed(root, (main) => api.glossaryConnect(root, main, typed(root)))).edits)];
    const files = await withEdits(root, edits);
    const bad = await refusal(root, files);
    if (bad) return t("Votre document ne compilerait plus, rien n'a été changé : {err}", { err: bad });
    await write(root, files);
    await settled(root);
    return null;
  } catch (e) { return errMsg(e); }
}

export const readSources = (root: string) => api.sourcesRead(root, typed(root));

/** Adds, changes or deletes a reference of a .bib file. Returns why it was refused; nothing is written then. */
export async function saveSource(root: string, file: string, action: "add" | "change" | "delete", { key, kind, fields }: BibSource, uses = 0): Promise<string | null> {
  if (action === "delete" && uses) return t("« @{key} » est encore cité dans le texte ({n} fois) : retirez d'abord ces citations.", { key, n: uses });
  try {
    if (action === "add" && file === NEW_BIB) await api.referencesInstall(root, currentLang());
    const edits = [await api.sourcesEdit(root, typed(root), file, action, { key, kind, fields })];
    // A new source: the document reads its file at once. If a template decides that itself, or refuses, the source is still added.
    const link = action === "add" ? await needed(root, (main) => api.sourcesConnect(root, main, typed(root), file)).then((n) => n.edits, () => []) : [];
    let files = await withEdits(root, [...edits, ...link]);
    let bad = await refusal(root, files);
    if (bad && link.length) { files = await withEdits(root, edits); bad = await refusal(root, files); }
    if (bad) return t("Votre document ne compilerait plus, rien n'a été changé : {err}", { err: bad });
    await write(root, files);
    await settled(root);
    return null;
  } catch (e) { return errMsg(e); }
}

/** Changes the word after "@" of a source everywhere (its .bib file and each citation), with its other fields if `source` is given. All or nothing. */
export async function renameSource(root: string, file: string, old: string, key: string, source?: BibSource): Promise<string | null> {
  try {
    const files = await withEdits(root, await api.sourcesRename(root, typed(root), old, key));
    if (source) {
      const texts = Object.fromEntries(Object.entries(files).map(([f, x]) => [f, x.after]));
      const e = await api.sourcesEdit(root, { ...typed(root), ...texts }, file, "change", { key, kind: source.kind, fields: source.fields });
      const now = files[file]!;
      now.after = now.after.slice(0, e.from) + (now.before.includes("\r\n") ? e.insert.replace(/\r?\n/g, "\r\n") : e.insert) + now.after.slice(e.to);
    }
    const bad = await refusal(root, files);
    if (bad) return t("Votre document ne compilerait plus, rien n'a été changé : {err}", { err: bad });
    await write(root, files);
    await settled(root);
    toast("success", t("@{old} est devenu @{key} dans {n} fichier(s).", { old, key, n: Object.keys(files).length }));
    return null;
  } catch (e) { return errMsg(e); }
}

/**
 * Puts `code` at the cursor, and what the document needs to understand it (`needs`: `#import` at the top, bibliography…), all
 * tried in memory first. In the open file, a single Ctrl+Z undoes it. Returns why it was refused.
 */
async function place(root: string, code: string, needs: (main: string, overrides: Record<string, string>) => Promise<TextEdit[]>): Promise<string | null> {
  const h = editors[root], file = getProject(root)?.active;
  try {
    if (!h || !file || !/\.typ$/i.test(file)) { const n = await needed(root, (main) => needs(main, typed(root))); return await placeAtEnd(root, n.main, code, n.edits); }
    const text = h.getText();
    // Cursor never put in the text (file just opened): the end of the text, on a line of its own.
    const lost = beforeText(text, h.offset()), at = lost ? textEnd(text).from : h.offset();
    const { edits } = await needed(root, (main) => needs(main, { ...typed(root), [file]: text }));
    const word = lost ? `\n\n${code}` : (/[\p{L}\p{N}]$/u.test(text.slice(0, at)) ? " " : "") + code + (/^[\p{L}\p{N}_]/u.test(text.slice(at)) ? " " : "");
    const here = edits.filter((e) => e.file === file).sort((a, b) => a.from - b.from);
    // What replaces the blank end of the text would swallow a cursor placed there: the word goes just before.
    const pos = here.find((e) => e.from < at && at <= e.to)?.from ?? at;
    const next = here.findIndex((e) => e.from > pos || (e.from === pos && !e.insert.startsWith("#import")));
    const all = [...here];
    all.splice(next < 0 ? here.length : next, 0, { file, from: pos, to: pos, insert: word });
    let after = "", last = 0, caret = 0;
    for (const e of all) { after += text.slice(last, e.from) + e.insert; last = e.to; if (e.insert === word && e.from === pos) caret = after.length; }
    after += text.slice(last);
    const others = await withEdits(root, edits.filter((e) => e.file !== file));
    const bad = await refusal(root, { ...others, [file]: { before: text, after } });
    if (bad) return t("Votre document ne compilerait plus, rien n'a été changé : {err}", { err: bad });
    if (h.getText() !== text || getProject(root)?.active !== file) return t("Le texte a changé entre-temps : réessayez.");
    await write(root, others);
    h.edit(all.map(({ from, to, insert }) => ({ from, to, insert })));
    setTimeout(() => h.goToOffset(caret), 0);
    if (edits.length) await settled(root);
    return null;
  } catch (e) { return errMsg(e); }
}

/** No text open, so no cursor: at the end of the document, before its lists and its bibliography. The document is then shown. */
async function placeAtEnd(root: string, main: string, code: string, needs: TextEdit[]): Promise<string | null> {
  const text = await textOf(root, main), { from } = textEnd(text);
  const word: TextEdit = { file: main, from, to: from, insert: `\n\n${code}` };
  // After the "#import" of the top, before what is added at the end.
  const files = await withEdits(root, [...needs.filter((e) => e.insert.startsWith("#import")), word, ...needs.filter((e) => !e.insert.startsWith("#import"))]);
  const bad = await refusal(root, files);
  if (bad) return t("Votre document ne compilerait plus, rien n'a été changé : {err}", { err: bad });
  await write(root, files);
  await openFile(root, main);
  await settled(root);
  return null;
}

/** "Placer" of a reference: its citation, and the bibliography if the document does not read this file yet. */
export const placeSource = (root: string, s: { key: string; file: string }) => place(root, citation(s.key), (main, o) => api.sourcesConnect(root, main, o, s.file));
/** "Placer" of a word: "@word", and the `#import` of the lists if it is missing. */
export const placeWord = (root: string, key: string) => place(root, `@${key}`, (main, o) => api.glossaryConnect(root, main, o));
