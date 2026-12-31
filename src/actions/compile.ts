// Compilation, preview (page memory), export, and preview ⇄ code links.
// (Part of src/actions.ts: components always import from "../actions".)
import { save as saveDialog } from "../lib/dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, errMsg, type CompileRequest, type JumpTarget } from "../api";
import { editors, previews } from "../lib/bridge";
import { compileDelay, ERROR_QUIET_MS } from "../lib/compile-delay";
import { basename, isTypst } from "../lib/tree";
import { currentLang, t } from "../i18n";
import { mergeView } from "../lib/merge-fields";
import { EXPORT_PREF, lastExport, rememberExport } from "../lib/export-memory";
import { askPlace, dirtyPaths, getProject, toast, updateProject, useStore, type CompileMode, type PageData, type Project, type View } from "../store";
import { guard, setPref } from "./base";
import { saveAll, openFile } from "./files";
import { loadRefs } from "./editing";
import { gatherSoon } from "./gather-steps";
import { refreshTree } from "./projects";

// ───────────────────────── compilation ─────────────────────────

export function compileTarget(p: Project): string | null {
  if (p.compileMode === "current") return p.active && isTypst(p.active) ? p.active : p.main;
  return p.main;
}

const compileTimers = new Map<string, ReturnType<typeof setTimeout>>();
const compileSeq = new Map<string, number>();
const typedAt = new Map<string, number>(); // last letter typed

const held = new Set<string>();

/** During `f` (tabs being reopened one by one), no compilation starts: otherwise the first one is redone at once, and we wait twice. */
export async function holdCompile(root: string, f: () => Promise<void>) {
  held.add(root);
  try { await f(); } finally { held.delete(root); }
}

export function requestCompile(root: string, immediate = false) {
  if (held.has(root)) return;
  clearTimeout(compileTimers.get(root));
  if (!immediate) typedAt.set(root, Date.now());
  compileTimers.set(root, setTimeout(() => void runCompile(root), immediate ? 0 : compileDelay(getProject(root)?.compile.ms)));
}

/** Compilation requested by hand: even a document paused after filling the memory is tried again. */
export async function compileAgain(root: string) {
  await api.compileRetry(root).catch(() => {});
  requestCompile(root, true);
}

/**
 * Files replaced in memory for the preview only (never for the export): during the presentation, the kept
 * annotation layer is emptied here, because its annotations are then drawn (and editable) on top of the pages.
 */
export const previewOverlay = new Map<string, Record<string, string>>();

export function overlayOf(p: Project): Record<string, string> {
  return Object.fromEntries(dirtyPaths(p).filter((f) => isTypst(f) || f.endsWith(".bib") || f.endsWith(".yml")).map((f) => [f, p.buffers[f]]));
}

async function runCompile(root: string) {
  const p = getProject(root);
  if (!p) return;
  const main = compileTarget(p);
  if (!main) {
    updateProject(root, { compile: { ...p.compile, pages: [], diagnostics: [], done: false, busy: false } });
    return;
  }
  const seq = (compileSeq.get(root) ?? 0) + 1;
  compileSeq.set(root, seq);
  updateProject(root, (q) => ({ compile: { ...q.compile, busy: true } }));
  const asked = Date.now();
  const request: CompileRequest = { root, main, overlay: { ...overlayOf(p), ...previewOverlay.get(root) } };
  let out;
  try {
    // Mail merge: the preview shows the document filled in with a row of the table.
    const m = mergeView.get(root);
    out = await (m ? api.mergeCompile(request, m.file, m.sheet, m.row, currentLang()) : api.compile(request));
  } catch (e) {
    out = { ok: false, superseded: false, pages: [], ms: 0, words: 0, diagnostics: [{ severity: "error" as const, file: null, line: 1, column: 1, end_line: 1, end_column: 1, message: errMsg(e), hints: [] }] };
  }
  const waited = Math.max(out.ms, Date.now() - asked); // including the wait behind another compilation
  // Sentence or formula being written: we wait for a short pause before showing the error, otherwise it would flicker.
  const quiet = out.ok ? 0 : ERROR_QUIET_MS - (Date.now() - (typedAt.get(root) ?? 0));
  if (quiet > 0) await new Promise((r) => setTimeout(r, quiet));
  if (compileSeq.get(root) !== seq || out.superseded) return; // a more recent compilation is in progress
  const cur = getProject(root);
  if (!cur) return;
  if (!out.ok) {
    updateProject(root, { compile: { ...cur.compile, ok: false, busy: false, ms: out.ms, waited, diagnostics: out.diagnostics, done: true } });
    return;
  }
  // A page whose content has not changed keeps its image; the others will be redrawn when they become visible.
  const old = new Map(cur.compile.pages.map((pg) => [pg.hash, pg]));
  const pages: PageData[] = out.pages.map((pg) => {
    const reused = old.get(pg.hash);
    // Notes cannot be seen on the page: they may change without the fingerprint changing.
    const mark = { notes: pg.notes, group: pg.group, noteAt: pg.noteAt, videos: pg.videos, folded: pg.folded, full: pg.full, enter: pg.enter, reveal: pg.reveal };
    return reused ? { ...reused, index: pg.index, ...mark } : { index: pg.index, width: pg.width, height: pg.height, hash: pg.hash, url: null, ...mark };
  });
  const keep = new Set(pages.map((pg) => pg.url).filter(Boolean));
  cur.compile.pages.filter((pg) => pg.url && !keep.has(pg.url)).forEach((pg) => releaseUrl(pg.url));
  updateProject(root, { compile: { ok: true, busy: false, ms: out.ms, waited, words: out.words, diagnostics: out.diagnostics, pages, done: true } });
  void loadRefs(root);
  // The name of a person from the mail merge must not end up on the home page cover.
  if (main === cur.main && !mergeView.has(root)) keepPreview(root, main, pages);
  gatherSoon(root, request);
}

// ───────────────────────── preview kept on the computer ─────────────────────────
// The first pages appear as soon as the project opens, and the first one is used as the cover on the home page.

const KEEP_AFTER_MS = 4000;
const CACHED = "garde:"; // fingerprint of a page coming from disk: the engine does not know it
const keepTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => Promise<void> }>();
const kept = new Map<string, string>();

function keepPreview(root: string, main: string, pages: PageData[]) {
  const key = [main, pages.length, ...pages.slice(0, 6).map((p) => p.hash)].join(" ");
  clearTimeout(keepTimers.get(root)?.timer);
  keepTimers.delete(root);
  if (!pages.length || kept.get(root) === key) return;
  const run = async () => {
    keepTimers.delete(root);
    kept.set(root, key);
    try { if (!(await api.previewSave(root, main))) kept.delete(root); } catch (e) { kept.delete(root); void api.logEvent("INFO", `aperçu non gardé : ${errMsg(e)}`); }
  };
  keepTimers.set(root, { run, timer: setTimeout(() => void run(), KEEP_AFTER_MS) }); // not while typing
}

/** Project being closed: keeps the pending preview at once (the home page cover is up to date). */
export async function keepPreviewNow(root: string) {
  const w = keepTimers.get(root);
  if (!w) return;
  clearTimeout(w.timer);
  await w.run();
}

/** Shows the last known preview, while waiting for the first compilation. */
export async function showKeptPreview(root: string) {
  const p = getProject(root);
  const main = p?.main;
  if (!main || p.compileMode !== "main") return;
  const c = await api.previewCached(root, main).catch(() => null);
  const cur = getProject(root);
  if (!c || !cur || cur.compile.done || cur.compile.pages.length || cur.main !== main) return;
  const pages: PageData[] = c.pages.map((pg, index) => ({
    index, width: pg.width, height: pg.height, hash: CACHED + index, kind: pg.kind ?? undefined, folded: pg.folded,
    url: !pg.data ? null : pg.kind === "svg" ? URL.createObjectURL(new Blob([pg.data], { type: "image/svg+xml" })) : pg.data,
  }));
  updateProject(root, { compile: { ...cur.compile, pages } });
}

// ───────────────────────── preview memory ─────────────────────────
// Only the pages near the screen keep their image; the others are released (limit in bytes).
// This avoids filling the web engine's memory on a 300-page document with photos.

const PAGE_BUDGET_BYTES = 60 * 1024 * 1024;
export const near = new Map<string, Set<string>>();
const lastUsed = new Map<string, number>();
const rendering = new Set<string>();

/** Reports that a page is (or no longer is) near the visible area. */
export function setNear(root: string, hash: string, isNear: boolean) {
  let set = near.get(root);
  if (!set) near.set(root, (set = new Set()));
  if (isNear) {
    set.add(hash);
    lastUsed.set(root + "\0" + hash, Date.now());
  } else {
    set.delete(hash);
  }
}

export function releaseUrl(url: string | null) {
  if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
}

function evictPages(root: string) {
  const p = getProject(root);
  if (!p) return;
  let total = p.compile.pages.reduce((n, pg) => n + (pg.url ? pg.bytes ?? 0 : 0), 0);
  if (total <= PAGE_BUDGET_BYTES) return;
  const nearSet = near.get(root) ?? new Set<string>();
  const candidates = p.compile.pages
    .filter((pg) => pg.url && !nearSet.has(pg.hash))
    .sort((a, b) => (lastUsed.get(root + "\0" + a.hash) ?? 0) - (lastUsed.get(root + "\0" + b.hash) ?? 0));
  const drop = new Set<string>();
  for (const c of candidates) {
    if (total <= PAGE_BUDGET_BYTES) break;
    total -= c.bytes ?? 0;
    drop.add(c.hash);
    releaseUrl(c.url);
  }
  if (drop.size) {
    updateProject(root, (q) => ({
      compile: { ...q.compile, pages: q.compile.pages.map((pg) => (drop.has(pg.hash) ? { ...pg, url: null, bytes: 0 } : pg)) },
    }));
  }
}

/** Draws a page of the preview (called when it gets near the screen). `widthPx` is used for heavy pages (images). */
export async function ensurePage(root: string, hash: string, widthPx: number) {
  if (hash.startsWith(CACHED)) return;
  const page = getProject(root)?.compile.pages.find((pg) => pg.hash === hash);
  if (!page) return;
  const stale = page.url && page.kind === "png" && page.px !== widthPx;
  if (page.url && !stale) return;
  const key = `${root}\0${hash}\0${widthPx}`;
  if (rendering.has(key)) return;
  rendering.add(key);
  try {
    const r = await api.renderPage(root, page.index, hash, widthPx);
    if (r === null) return; // the document changed in the meantime: the next compilation will ask again
    const url = r.kind === "svg" ? URL.createObjectURL(new Blob([r.data], { type: "image/svg+xml" })) : r.data;
    const cur = getProject(root)?.compile.pages.find((pg) => pg.hash === hash);
    if (!cur) return releaseUrl(url);
    releaseUrl(cur.url);
    updateProject(root, (q) => ({
      compile: { ...q.compile, pages: q.compile.pages.map((pg) => (pg.hash === hash ? { ...pg, url, kind: r.kind, bytes: r.bytes, px: widthPx } : pg)) },
    }));
    lastUsed.set(root + "\0" + hash, Date.now());
    evictPages(root);
  } catch (e) {
    void api.logEvent("ERREUR-APERCU", errMsg(e));
  } finally {
    rendering.delete(key);
  }
}

export function setCompileMode(root: string, mode: CompileMode) {
  updateProject(root, { compileMode: mode });
  requestCompile(root, true);
}

export function setView(root: string, view: View) {
  updateProject(root, { view });
}

/** pdfa: PDF/A-2b, the archiving standard (same rendering, metadata and fonts checked). */
/** handout: handout of the slides (last step of each, two per A4 sheet; with notes: three, notes alongside). */
/** pdfua: accessible PDF (the "Accessible PDF" window first checks that nothing is missing). */
export type ExportFormat = "pdf" | "pdfa" | "pdfua" | "png" | "svg" | "handout" | "handout-notes";

/** `where`: ask, build/ folder, or a given file ("like last time"). */
export async function exportDoc(root: string, format: ExportFormat, where: "ask" | "build" | { path: string }, ppi = 150) {
  const p = getProject(root);
  if (!p) return;
  const main = compileTarget(p);
  if (!main) return toast("error", "Aucun fichier .typ à compiler.");
  await saveAll(root);
  const handout = format === "handout" || format === "handout-notes";
  const ext = format === "pdfa" || format === "pdfua" || handout ? "pdf" : format;
  const label = format === "pdfua" ? t("PDF accessible") : format === "pdfa" ? "PDF/A" : handout ? t("Polycopié") : format.toUpperCase();
  const name = basename(main).replace(/\.typ$/i, "") + (handout ? t("-polycopie") : "") + "." + ext;
  let dest: string | null;
  const before = lastExport(useStore.getState().settings.prefs, root);
  if (typeof where === "object") {
    dest = where.path;
  } else if (where === "ask") {
    // Offered in the folder of this project's last export, if there is one.
    const dir = before ? before.dest.replace(/[\\/][^\\/]*$/, "") : root;
    dest = await saveDialog({ title: t("Enregistrer en {0}").replace("{0}", label), defaultPath: `${dir}/${name}`, filters: [{ name: label, extensions: [ext] }] });
  } else {
    dest = `${root}/build/${name}`;
  }
  if (!dest) return;
  const target = dest;
  // The text in progress goes too (even a file the disk refused to save): the export is identical to the preview.
  const now = getProject(root);
  const overlay = now ? overlayOf(now) : {};
  const files = await guard(() => api.exportPages({ root, main, overlay }, target, format, ppi));
  if (files === undefined) {
    useStore.setState({ problemsOpen: true });
    return;
  }
  const pdfpc = (format === "pdf" || format === "pdfa") && files.some((f) => /\.pdfpc$/i.test(f));
  const what = handout ? t("Polycopié enregistré") : format === "pdfua" ? t("PDF accessible enregistré")
    : format === "pdf" || format === "pdfa" ? (format === "pdf" ? t("PDF enregistré") : t("PDF/A enregistré")) + (pdfpc ? t(" (avec un fichier .pdfpc : les notes, pour d'autres lecteurs de présentation)") : "")
    : files.length > 1 ? `${files.length} images ${format.toUpperCase()} enregistrées` : `Image ${format.toUpperCase()} enregistrée`;
  void refreshTree(root, true); // exported into the project: it appears at once in the files
  toast("success", what, { label: "Afficher", run: () => void revealItemInDir(files[0] ?? target) });
  await setPref(EXPORT_PREF, rememberExport(useStore.getState().settings.prefs, root, { format, dest: target, ppi }));
}

/** Redoes this project's last export (same format, same file); otherwise asks where to save the PDF. */
export async function exportAgain(root: string) {
  const last = lastExport(useStore.getState().settings.prefs, root);
  return last ? exportDoc(root, last.format, { path: last.dest }, last.ppi) : exportDoc(root, "pdf", "ask");
}

export const exportPdf = (root: string, where: "ask" | "build") => exportDoc(root, "pdf", where);

// ───────────────────────── preview ⇄ code ─────────────────────────

export async function followJump(root: string, t: JumpTarget): Promise<void> {
  if (t.kind === "url" && t.url) {
    if (/^https?:\/\//i.test(t.url)) await openUrl(t.url);
  } else if (t.kind === "file" && t.file) {
    if (t.choices?.length) {
      const c = await askPlace(t.choices);
      if (c) await followJump(root, { ...t, file: c.file, line: c.line, column: c.column, choices: undefined });
      return;
    }
    if (t.file.startsWith("@")) { toast("info", `Code d'un paquet : ${t.file}`); return; }
    await openFile(root, t.file);
    setTimeout(() => editors[root]?.goTo(t.line, t.column), 30);
  } else if (t.kind === "page") {
    previews[root]?.scrollTo(t.page, t.x, t.y);
  }
}

/** "Preview" button (toggle): turning it on goes at once to the place of the cursor (or the start of the selection),
 *  then the preview follows what is written; turning it off leaves the preview still (it is scrolled with the mouse). */
export async function toggleFollow(root: string) {
  const on = !previewFollows();
  await setPref("previewFollow", on);
  if (!on) return;
  const p = getProject(root);
  const cur = editors[root]?.cursor();
  if (!p?.active || !cur || !isTypst(p.active)) return;
  const t = await api.previewLocate(root, p.active, cur.line, cur.column).catch(() => null);
  if (t && t.kind === "page") {
    previews[root]?.scrollTo(t.page, t.x, t.y);
    previews[root]?.flash(t.page, t.x, t.y);
  }
  editors[root]?.focus(); // one can keep writing at once
}

export async function locateInPreview(root: string) {
  const p = getProject(root);
  const cur = editors[root]?.cursor();
  if (!p?.active || !cur || !isTypst(p.active)) return;
  if (p.view === "code") setView(root, "both");
  const t = await api.previewLocate(root, p.active, cur.line, cur.column).catch(() => null);
  if (t && t.kind === "page") {
    previews[root]?.scrollTo(t.page, t.x, t.y);
    previews[root]?.flash(t.page, t.x, t.y);
  } else {
    toast("info", "Cet endroit du code n'apparaît pas dans l'aperçu.");
  }
}

/** The preview follows what is written ("previewFollow" setting): on by default; a click on "Preview" turns it off,
 *  to look elsewhere in the document while writing. */
export const followsPref = (prefs: Record<string, unknown>) => prefs["previewFollow"] !== false;
export const previewFollows = () => followsPref(useStore.getState().settings.prefs);

const followTimers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
/**
 * When writing or moving the cursor, the preview goes to the matching place, without flickering and
 * only if it is not already visible. After typing, we wait for the compilation (up-to-date positions).
 */
export function followCursor(root: string, file: string, typed: boolean) {
  clearTimeout(followTimers[root]);
  if (!previewFollows() || !isTypst(file)) return;
  followTimers[root] = setTimeout(async () => {
    const p = getProject(root);
    if (!p || p.view === "code" || p.active !== file || p.compile.busy || !previews[root]) return;
    const cur = editors[root]?.cursor();
    if (!cur) return;
    const t = await api.previewLocate(root, file, cur.line, cur.column).catch(() => null);
    if (t && t.kind === "page") previews[root]?.reveal(t.page, t.x, t.y);
  }, typed ? 1200 : 350);
}
