// Presentations: slide sorter, slide too full split in two, themes. The engine prepares the texts (deck.rs, theme.rs), always
// tried in memory first; they are written here, in one go, so that a single Ctrl+Z undoes them.
import { api, errMsg, type CompileRequest, type DeckChange, type DeckSlot, type DeckView, type ProposalView, type Rewrite, type ThemeChoice } from "../api";
import { currentLang, t } from "../i18n";
import { previews } from "../lib/bridge";
import { changeOf, likeEol, startOrder } from "../lib/deck";
import { shownPage } from "../lib/slides";
import { translateDiag } from "../lib/typst-errors";
import { askChoice, getProject, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { compileTarget, overlayOf, previewOverlay, requestCompile } from "./compile";
import { writeRange } from "./files";
import { refreshTree } from "./projects";
import { textOf } from "./suggestions";

function requestOf(root: string, changed: Rewrite[] = []): CompileRequest | null {
  const p = getProject(root), main = p && compileTarget(p);
  if (!p || !main) return null;
  return { root, main, overlay: { ...overlayOf(p), ...previewOverlay.get(root), ...Object.fromEntries(changed.map((r) => [r.file, likeEol(r.before, r.after)])) } };
}

const stale = () => new Error(t("Le texte a changé entre-temps : réessayez dans un instant."));

/** Checks everything, then writes. A new file is created directly; the others change in their tab. */
async function write(root: string, changes: Rewrite[]) {
  for (const r of changes) if (((await textOf(root, r.file)) ?? "") !== r.before) throw stale();
  // New files first: the document must never ask for a file that is not there yet.
  for (const r of [...changes].sort((a, b) => a.before.length - b.before.length)) {
    if (!r.before) await api.writeText(root, r.file, r.after);
    else await writeRange(root, r.file, r.before, changeOf(r.before, likeEol(r.before, r.after)));
  }
  if (changes.some((r) => !r.before)) void refreshTree(root, true);
  requestCompile(root, true);
}

/** Slides of the document as shown by the preview. Refused while the text is ahead of the last compilation. */
export async function readDeck(root: string): Promise<DeckView> {
  const d = await api.deckRead(root);
  if ((await textOf(root, d.file)) !== d.text) throw stale();
  return d;
}

/** Writes the slides in this order, with the settings prepared for some of them. The result must compile: otherwise nothing is written and the reason is returned. */
export async function saveDeck(root: string, deck: DeckView, order: DeckSlot[], settings: DeckChange[] = []): Promise<string | null> {
  if (refuseIfReadOnly(root)) return null;
  try {
    const changes = await api.deckArrange(root, deck, settings, order, currentLang());
    const req = requestOf(root, changes);
    if (!req) throw stale();
    const out = await api.checkCompile(req);
    const error = out.ok ? null : out.diagnostics.find((d) => d.severity === "error");
    if (error) return t("Avec ces changements, le document ne compile plus : {err}", { err: translateDiag(error.message, currentLang()).text });
    await write(root, changes);
    toast("success", settings.length ? "Diapositives réglées. Ctrl+Z dans le texte revient en arrière." : "Diapositives rangées. Ctrl+Z dans le texte revient en arrière.");
    return null;
  } catch (e) { return t(errMsg(e)); }
}

/** "Split in two". True: done. */
export async function cutSlide(root: string, page: number): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  try {
    const req = requestOf(root);
    if (!req) throw stale();
    await write(root, [await api.deckCut(req, page, currentLang())]);
    toast("success", "Diapositive coupée en deux. Ctrl+Z dans le texte revient en arrière.");
    return true;
  } catch (e) { toast("info", t(errMsg(e))); return false; }
}

/** Theme or sorter asked for in a document that is not a presentation: says how to make one, and offers to create it (requested by the user, 31 Dec 2026). */
export async function explainSlides(root: string) {
  if (!getProject(root)?.compile.pages.length) return toast("info", "L'aperçu est vide : attendez qu'il s'affiche, ou corrigez les erreurs, puis réessayez.");
  const answer = await askChoice({
    title: "Comment faire une présentation ?",
    message: t(SLIDES_HELP, { page: '#set page(paper: "presentation-16-9")', title: "= Mon titre", cut: "#pagebreak()" }),
    options: [{ id: "stay", label: "Fermer" }, { id: "new", label: "Créer une présentation…", kind: "primary" }],
  });
  if (answer === "new") useStore.setState({ modal: { type: "welcome-new", tpl: "bundled:slides" } });
}

const SLIDES_HELP = "Ce document a des pages en hauteur, comme une feuille. Une présentation a des pages larges, comme un écran : une page par diapositive.\n\nLe plus simple : créez une présentation à partir d'un modèle, puis remplacez le texte par le vôtre.\n\nOu à la main, dans un document à part :\n1. Tout en haut, écrivez {page}\n2. Commencez chaque diapositive par son titre : {title}\n3. Entre deux diapositives, écrivez {cut}. Le bouton « Diapositive » du panneau « Format » le fait pour vous.\n\nEnsuite, « Thème », « Trier les diapos » et « ▶ Présenter » fonctionnent.";

/** Shows page `at` (from 0) in the preview. */
export function showSlide(root: string, at: number) {
  previews[root]?.scrollTo(shownPage(getProject(root)?.compile.pages ?? [], at + 1), 0, 0);
}

/** A slide as it will be at one of its clicks (0: from the start), in memory. The engine counts pages from 1. `null`: nothing to show. */
export async function trySlide(root: string, deck: DeckView, change: DeckChange, click: number): Promise<ProposalView | null> {
  const s = deck.slides[change.piece];
  if (!s || s.page === null) return null;
  const changes = await api.deckArrange(root, deck, [change], startOrder(deck.slides), currentLang());
  const req = requestOf(root, changes);
  return req && api.proposalView(req, req.main, 0, 0, Math.max(1, s.page - s.pages + 2) + click, 900);
}

/** The presentation with this theme, in memory. `null`: no document to compile. */
export async function tryTheme(root: string, choice: ThemeChoice, page: number): Promise<ProposalView | null> {
  const req = requestOf(root);
  if (!req) return null;
  const changes = await api.themePlan(req, choice, currentLang());
  return api.proposalView(requestOf(root, changes)!, req.main, 0, 0, page, 1200);
}

/** Without a choice: the theme is taken away, the document gets its own look back. */
export async function setTheme(root: string, choice: ThemeChoice | null): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  try {
    const req = requestOf(root);
    if (!req) throw stale();
    const changes = await api.themePlan(req, choice, currentLang());
    await write(root, changes);
    toast("success", choice ? "Thème posé. Ses réglages sont dans le fichier du thème (theme.typ), à changer quand vous voulez." : "Thème retiré.");
    return true;
  } catch (e) { toast("error", t(errMsg(e))); return false; }
}
