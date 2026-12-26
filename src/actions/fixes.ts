// Fixes for a compilation error: in one click (offline, src/lib/quick-fix.ts) or by the AI assistant.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, type Diag } from "../api";
import { t } from "../i18n";
import { editors, refsCache } from "../lib/bridge";
import { changeBlocks } from "../lib/ai-edits";
import { applyEdits, offsetAt, quickFixes, type FixContext, type QuickFix } from "../lib/quick-fix";
import { isReadOnly } from "../lib/readonly";
import { pathFrom } from "../lib/relpath";
import { askFile, getProject, toast } from "../store";
import { compileTarget } from "./compile";
import { importWithDialog, openFile, setBuffer } from "./files";

/** Beyond this, the computation at each keystroke would be felt. */
const MAX_TEXT = 400_000;

/** `closed`: texts of the closed files, if they were read (otherwise only open files count). */
function contextOf(root: string, path: string, closed: Record<string, string> = {}): FixContext {
  const p = getProject(root);
  const texts = Object.entries({ ...closed, ...p?.buffers }).filter(([f]) => f.endsWith(".typ")).map(([, s]) => s);
  const found = (re: RegExp) => [...new Set(texts.flatMap((s) => [...s.matchAll(re)].map((m) => m[1]!)))];
  return {
    path,
    files: (p?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path),
    cited: found(/@([\p{L}\p{N}_:-]+)/gu),
    names: found(/#let\s+([\p{L}_][\p{L}\p{N}_-]*)/gu),
    labels: [...new Set([...(refsCache[root]?.labels ?? []).map((l) => l[0]), ...(refsCache[root]?.entries ?? []).map((e) => e.key), ...found(/<([\p{L}\p{N}_:.-]+)>/gu)])],
  };
}

/** What Typhiv can fix by itself for this error of the file `path` (nothing in a read-only project). */
export function fixesFor(root: string, path: string, text: string, list: Diag[]): QuickFix[][] {
  if (isReadOnly(root) || text.length > MAX_TEXT || !list.length || !path.endsWith(".typ")) return list.map(() => []);
  const ctx = contextOf(root, path);
  return list.map((d, i) => (i < 20 && d.severity === "error" ? quickFixes(text, d, ctx) : []));
}

export const fixLabel = (f: QuickFix) => t(f.label, f.vars);

/** Applies a fix. `text`: the text for which it was computed; if it has changed since, nothing is touched. */
export async function applyQuickFix(root: string, path: string, text: string, fix: QuickFix): Promise<boolean> {
  if (isReadOnly(root)) return false;
  let edits = fix.edits;
  if (fix.pick) {
    const choice = await askFile({ title: "Choisir un fichier du projet", files: fix.pick.files });
    if (choice === null) return false;
    if (choice === "") { await importWithDialog(root); return false; }
    edits = [{ ...fix.pick.at, insert: `"${pathFrom(path, choice)}"` }];
  }
  if (getProject(root)?.active !== path) await openFile(root, path);
  if (getProject(root)?.buffers[path] !== text) {
    toast("info", "Le texte a changé entre-temps : la correction n'a pas été appliquée. Réessayez dans un instant.");
    return false;
  }
  // This file's editor, if displayed: the fix can then be undone with Ctrl+Z.
  const ed = editors[root];
  if (ed && ed.getText() === text) ed.edit(edits);
  else setBuffer(root, path, applyEdits(text, edits));
  return true;
}

/** Typst files of the project that are not open: their labels and functions count too. */
async function closedTexts(root: string): Promise<Record<string, string>> {
  const p = getProject(root);
  const files = (p?.tree ?? []).filter((e) => !e.is_dir && e.path.endsWith(".typ") && !(e.path in p!.buffers)).slice(0, 300).map((e) => e.path);
  const got = await Promise.all(files.map(async (f) => [f, await api.readText(root, f).catch(() => null)] as const));
  return Object.fromEntries(got.filter((x): x is readonly [string, string] => x[1] !== null && x[1].length <= MAX_TEXT));
}

/** Fixes following one another, at most: beyond this, better ask the AI. */
const MAX_LOCAL = 6;

/**
 * Fixes errors without AI (at once, offline): the most likely fix of each, tried in memory.
 * Returns blocks "to accept", like the AI, only if the document compiles ENTIRELY with them; null otherwise.
 */
export async function localRepair(root: string, allowed: (f: string) => boolean = () => true): Promise<string | null> {
  const p = getProject(root), main = p ? compileTarget(p) ?? p.main : null;
  if (!p || !main || isReadOnly(root)) return null;
  const before: Record<string, string> = {}, now: Record<string, string> = {}, why: Record<string, string[]> = {};
  const unsaved = Object.fromEntries(Object.entries(p.buffers).filter(([k, v]) => p.saved[k] !== v));
  let closed: Record<string, string> | null = null;
  for (let n = 0; n <= MAX_LOCAL; n++) {
    // Always a fresh trial: the displayed errors may predate the last keystroke.
    const r = await api.checkCompile({ root, main, overlay: { ...unsaved, ...now } }).catch(() => null);
    if (!r) return null;
    const d = r.diagnostics.find((x) => x.severity === "error");
    if (!d) return Object.keys(now).length ? Object.entries(now).map(([f, text]) => changeBlocks(f, before[f]!, text, why[f]!.join(" "))).join("\n\n") : null;
    const file = d.file ?? main;
    if (n === MAX_LOCAL || !file.endsWith(".typ") || !allowed(file)) return null;
    const text = now[file] ?? p.buffers[file] ?? (await api.readText(root, file).catch(() => null));
    if (text === null || text.length > MAX_TEXT) return null;
    closed ??= await closedTexts(root);
    const fix = quickFixes(text, d, contextOf(root, file, { ...closed, [file]: text }))[0];
    if (!fix || fix.pick || !fix.edits.length) return null;
    // Unknown label: writing "\@" compiles, but removes the intended reference. Except in an e-mail address.
    if (d.message.startsWith("label ") && fix.edits[0]!.insert === "\\" && !/[\p{L}\p{N}]/u.test(text[offsetAt(text, d.line, d.column) - 1] ?? "")) return null;
    before[file] ??= text;
    (why[file] ??= []).push(t("Ligne {line} : {message} → {fix}.", { line: d.line, message: d.message, fix: fixLabel(fix) }));
    now[file] = applyEdits(text, fix.edits);
  }
  return null;
}

/** Question of the "🐞 Explain" / "✨ Fix with AI" button. */
export function explainQuestion(d: Pick<Diag, "file" | "line" | "message" | "hints">, main: string | null): string {
  const hints = d.hints.length ? ` (${d.hints.join(" ; ")})` : "";
  return t("Explique simplement cette erreur et corrige-la : {place} : {message}", { place: `${d.file ?? main ?? "?"}:${d.line}`, message: d.message + hints });
}

export async function explainError(root: string, d: Diag) {
  const { askAi } = await import("../panels/AiPanel");
  askAi(root, explainQuestion(d, getProject(root)?.main ?? null), { debug: true });
}
