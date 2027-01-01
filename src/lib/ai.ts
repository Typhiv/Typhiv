// AI assistant (optional, off by default): services offered, discussions stored by project, splitting
// answers into text and code blocks. Pure functions, tested in ai.test.ts.
import { parseEdits, type EditFix, type EditState } from "./ai-edits";
import type { EditCheck } from "./ai-check";
import type { UndoInfo } from "./ai-undo";

export type AiKind = "ollama" | "gemini" | "claude" | "openai" | "web";

export interface AiPreset {
  id: string;
  label: string;
  kind: AiKind;
  /** Default address (empty: the service's); can be changed for services on the computer and "other". */
  base: string;
  model: string;
  needsKey: boolean;
  /** Lighter model of the same service, for simple questions (automatic choice: saves quota and tokens). */
  light?: string;
  /** Model of the same service that sees images, when the normal model does not: used to read a PDF or image. */
  sees?: string;
  /** Where to get a key (or install the service). */
  link: string;
  /** Short sentence displayed in the settings. */
  note: string;
  /** Works without internet (program installed on the computer). */
  offline?: boolean;
  editableBase?: boolean;
  /** free: free online; local: on the computer; paid: paid. */
  group: "free" | "local" | "paid";
  /** Always shown in the list, the others being under "Other services": those really tried, and copy-paste (without a key). */
  first?: boolean;
}

// Checked in December 2026 (service pages and public lists); free offers change often:
// "Available models" (settings) asks the service for its up-to-date list. Order: recommended ones first in each group.
export const AI_PRESETS: AiPreset[] = [
  // ── Free, online (with a daily limit) ──
  { id: "gemini", group: "free", first: true, label: "Google Gemini", kind: "gemini", base: "", model: "gemini-flash-latest", light: "gemini-flash-lite-latest", needsKey: true, link: "https://aistudio.google.com/apikey",
    note: "Conseillé. Gratuit avec une limite par jour (clé gratuite avec un compte Google). Bon en Typst ; parfois surchargé." },
  { id: "web", group: "free", first: true, label: "Copier-coller avec une IA sur le web (sans clé)", kind: "web", base: "", model: "", needsKey: false, link: "",
    note: "Le meilleur résultat gratuit : vous utilisez la version web gratuite de Claude, ChatGPT, Gemini, Copilot… Typhiv copie votre demande, vous collez la réponse ici." },
  { id: "openrouter", group: "free", label: "OpenRouter (modèles gratuits)", kind: "openai", base: "https://openrouter.ai/api/v1", model: "openrouter/free", needsKey: true, link: "https://openrouter.ai/keys",
    note: "Gratuit avec limite. « openrouter/free » choisit tout seul un modèle gratuit disponible ; la liste des modèles « :free » change souvent." },
  { id: "groq", group: "free", label: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", needsKey: true, link: "https://console.groq.com/keys",
    note: "Gratuit avec une limite par minute et par jour. Très rapide, mais ses modèles gratuits connaissent moins bien Typst." },
  // Light default model: the large ones often stay unanswered with the free offer. Name checked on 15 Dec 2026 (public list https://integrate.api.nvidia.com/v1/models); never tried with a real key.
  { id: "nvidia", group: "free", first: true, label: "NVIDIA (Nemotron)", kind: "openai", base: "https://integrate.api.nvidia.com/v1", model: "nvidia/nemotron-3.5-lightning-30b-a3b", sees: "nvidia/nemotron-3.5-super-vl-120b-a12b", needsKey: true, link: "https://build.nvidia.com",
    note: "Les modèles Nemotron de NVIDIA, par le service officiel de NVIDIA (pas les sites « non officiels »). Clé gratuite pour essayer avec un compte NVIDIA Developer, avec une limite ; vérifiez les conditions sur le site." },
  // ── Free, on the computer (offline, without limit) ──
  { id: "ollama", group: "local", label: "Ollama", kind: "ollama", base: "", model: "qwen2.5-coder:7b", needsKey: false, link: "https://ollama.com/download",
    note: "100 % gratuit et sans limite, fonctionne hors ligne, rien ne quitte l'ordinateur. Plus lent et moins bon en Typst : à installer à part.", offline: true, editableBase: true },
  { id: "lmstudio", group: "local", label: "LM Studio", kind: "openai", base: "http://localhost:1234/v1", model: "qwen2.5-coder-7b-instruct", needsKey: false, link: "https://lmstudio.ai",
    note: "Comme Ollama, avec une fenêtre pour choisir les modèles. Lancez son serveur local (onglet Developer).", offline: true, editableBase: true },
  // ── Paid (key with credit) ──
  { id: "claude", group: "paid", label: "Claude (Anthropic)", kind: "claude", base: "", model: "claude-opus-5-5", light: "claude-haiku-5-5", needsKey: true, link: "https://console.anthropic.com/settings/keys",
    note: "Le meilleur pour le code Typst. Payant à l'usage (clé de la Console Anthropic)." },
  { id: "openai", group: "paid", label: "OpenAI (ChatGPT)", kind: "openai", base: "https://api.openai.com/v1", model: "gpt-5-mini", needsKey: true, link: "https://platform.openai.com/api-keys",
    note: "Payant à l'usage (clé de la plateforme OpenAI, différente de l'abonnement ChatGPT)." },
  { id: "deepseek", group: "paid", label: "DeepSeek", kind: "openai", base: "https://api.deepseek.com", model: "deepseek-chat", needsKey: true, link: "https://platform.deepseek.com/api_keys",
    note: "Payant, mais très bon marché." },
  { id: "mistral", group: "paid", label: "Mistral", kind: "openai", base: "https://api.mistral.ai/v1", model: "mistral-small-latest", needsKey: true, link: "https://console.mistral.ai/api-keys",
    note: "Entreprise française. Son offre gratuite a été réduite : comptez sur une offre payante." },
  { id: "xai", group: "paid", label: "Grok (xAI)", kind: "openai", base: "https://api.x.ai/v1", model: "grok-3-mini", needsKey: true, link: "https://console.x.ai",
    note: "Payant à l'usage." },
  { id: "cerebras", group: "paid", label: "Cerebras", kind: "openai", base: "https://api.cerebras.ai/v1", model: "gpt-oss-120b", needsKey: true, link: "https://cloud.cerebras.ai",
    note: "Extrêmement rapide. Demande maintenant une carte bancaire (petit crédit d'essai)." },
  { id: "other", group: "paid", label: "Autre service compatible OpenAI", kind: "openai", base: "", model: "", needsKey: true, link: "",
    note: "Tout service « compatible OpenAI » : indiquez son adresse (finissant souvent par /v1), le modèle et la clé.", editableBase: true },
];

export const AI_GROUPS: [AiPreset["group"], string][] = [
  ["free", "Gratuits, en ligne (avec limite)"],
  ["local", "Gratuits, sur l'ordinateur (hors ligne)"],
  ["paid", "Payants"],
];

/**
 * Services always shown: the recommended ones, the chosen one, and those whose key is saved. A service the
 * user uses is thus never hidden. `keys`: null as long as we do not know.
 */
export function shortList(value: string, keys: Record<string, boolean> | null): { first: AiPreset[]; others: AiPreset[] } {
  const shown = (p: AiPreset) => !!p.first || p.id === value || !!keys?.[p.id];
  return { first: AI_PRESETS.filter(shown), others: AI_PRESETS.filter((p) => !shown(p)) };
}

/**
 * State of a service in the list. "Ready" only if the service itself accepted the key (asked by the user on 1 Jan 2027); everything that needs
 * something from the person says "Settings", and why on hover. `hasKey`: null as long as we do not know (nothing is displayed).
 * A program on the computer is not queried.
 */
export type KeyCheck = "ok" | "bad" | "unknown";
export type ServiceState = "ready" | "free" | "checking" | "nokey" | "badkey" | "unsure" | "offline" | "local";
export const SERVICE_STATES: Record<ServiceState, string> = {
  ready: "Prêt", free: "Sans clé", checking: "Vérification…", nokey: "Paramètres", badkey: "Paramètres", unsure: "Paramètres", offline: "Hors ligne", local: "Paramètres",
};
export const STATE_REASONS: Partial<Record<ServiceState, string>> = {
  nokey: "Aucune clé enregistrée pour ce service.",
  badkey: "Ce service refuse la clé enregistrée : vérifiez qu'elle est copiée en entier, ou créez-en une autre.",
  unsure: "La clé n'a pas pu être vérifiée (service surchargé ou injoignable).",
  local: "Programme à installer et à lancer vous-même sur l'ordinateur.",
};
/** The person has something to do in the settings of this service. */
export const needsSettings = (st: ServiceState | null) => st !== null && SERVICE_STATES[st] === "Paramètres";
/** `check`: null while the service is being asked. */
export function serviceState(p: AiPreset, online: boolean, hasKey: boolean | null, check: KeyCheck | null = null): ServiceState | null {
  if (p.offline) return "local";
  if (p.needsKey && hasKey === null) return null;
  if (p.needsKey && !hasKey) return "nokey";
  if (!online) return "offline";
  if (!p.needsKey) return "free";
  return check === null ? "checking" : check === "ok" ? "ready" : check === "bad" ? "badkey" : "unsure";
}

/** Starting cards of an empty discussion: about the selected passage, otherwise the open file. */
export type Starter = "fix" | "improve";
export function starterQuestion(kind: Starter, file: string, sel: { text: string; line1: number; line2: number } | null, tr: (k: string, v: Record<string, string | number>) => string): string {
  if (sel?.text.trim()) return selectionQuestion(kind === "fix" ? "fix" : "rephrase", { file, ...sel }, tr);
  return tr(kind === "fix"
    ? "Corrige les fautes d'orthographe et de grammaire du fichier « {file} », sans rien changer d'autre."
    : "Reformule les phrases lourdes ou confuses du fichier « {file} », sans changer le sens ni le code Typst.", { file });
}

export const DEFAULT_PRESET = "gemini";

export function presetById(id: unknown): AiPreset {
  return AI_PRESETS.find((p) => p.id === id) ?? AI_PRESETS.find((p) => p.id === DEFAULT_PRESET)!;
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

/** AI settings: service chosen for this project (otherwise the default one), with its model and address. */
export function aiConfig(prefs: Record<string, unknown>, root?: string | null) {
  const perProject = root ? obj(prefs["aiProjectProvider"])[root] : undefined;
  const preset = presetById(AI_PRESETS.some((p) => p.id === perProject) ? perProject : prefs["aiProvider"]);
  const m = obj(prefs["aiModels"])[preset.id];
  const b = obj(prefs["aiBases"])[preset.id];
  return {
    enabled: prefs["aiEnabled"] === true,
    preset,
    model: (typeof m === "string" ? m.trim() : "") || preset.model,
    base: (preset.editableBase && typeof b === "string" ? b.trim() : "") || preset.base,
    /** Does the service come from this project's own choice? */
    projectChoice: preset.id === perProject,
  };
}

/** "Service of each project" preference after a choice (choosing the default service erases the project's own choice). */
export function withProjectProvider(prefs: Record<string, unknown>, root: string, id: string): Record<string, unknown> {
  const map = { ...obj(prefs["aiProjectProvider"]) };
  if (id === presetById(prefs["aiProvider"]).id) delete map[root];
  else map[root] = id;
  return map;
}

// ───────────── discussions ─────────────

export interface AiMsg {
  role: "user" | "assistant";
  content: string;
  error?: boolean;
  /** A change was requested, and the AI suggested none, even after a reminder (displayed, never sent). */
  nothing?: boolean;
  /** Answer cut by the service (too long): the end is missing (displayed, never sent). */
  cut?: boolean;
  /** Fix found by Typhiv without AI, perhaps in a file the AI is not allowed to read: its lines are never sent. */
  local?: boolean;
  /** This message says that the user stopped the answer ("Stop" button). */
  stopped?: boolean;
  /** State of each change suggested in this message (Accept / Reject). */
  edits?: EditState[];
  /** Changes recovered by Typhiv (wrong file, passage copied wrongly): displayed, never sent to the AI. */
  fixes?: EditFix[];
  /** Attachments of the question (PDFs, images: full paths); sent only once, with this question. */
  files?: string[];
  /** What is needed to undo each accepted change (never sent to the AI). */
  undo?: (UndoInfo | null)[];
  /** What the AI consulted before answering (displayed, never sent), and tokens used in all if known. */
  steps?: string[];
  tokens?: number;
  /** Time of the answer (ms): in all, spent waiting for the AI, and when each step started. */
  ms?: number;
  thinkMs?: number;
  stepMs?: number[];
  /** Model that answered (displayed small under the answer). */
  model?: string;
  /** Trial compilation of each change: null = compiles, text = new error (displayed, never sent). */
  checks?: (EditCheck | undefined)[];
  /** Changes removed: even after correction, the document did not compile with them (displayed, never sent). */
  dropped?: { file: string; err: string }[];
  /** The AI asks for a clarification: suggested answers, as buttons under its question. */
  choices?: string[];
  /** Useless corrections removed: the suggested text was already in the file (displayed, never sent). */
  useless?: number;
}
export interface AiChat { id: string; title: string; msgs: AiMsg[]; updated: number }
export interface AiChats { chats: AiChat[]; current: string | null }

export const MAX_CHATS = 30;
/** Messages sent to the service with each question (the most recent): beyond this, the conversation is expensive and slows down. */
export const SENT_MSGS = 60;
/** The last messages leave in full; in older ones, change blocks are summed up in one line. */
export const FULL_MSGS = 2;

const STATE_WORD: Record<EditState, string> = { todo: "en attente", ok: "acceptée", no: "refusée", undone: "acceptée puis annulée", missing: "pas appliquée (passage introuvable)", ambiguous: "pas appliquée (passage en plusieurs endroits)" };

/**
 * Old AI answer, shorter: each change block becomes "[Change suggested in "f": accepted]".
 * The up-to-date files are attached to each question: sending old blocks again would cost tokens for nothing.
 */
export function shortReply(m: AiMsg): string {
  const { edits } = parseEdits(m.content);
  if (!edits.length) return m.content;
  let i = 0;
  return m.content.replace(/^<{7}[ \t]*([^\n]*?)[ \t]*\r?\n[\s\S]*?^={7}[ \t]*\r?\n[\s\S]*?^>{7}[^\n]*$/gm, (all, file: string) => {
    const e = edits[i];
    if (!e || e.file !== file.trim().replace(/^[`"'*]+|[`"'*]+$/g, "").replace(/\\/g, "/").replace(/^(\.\/)+/, "")) return all;
    const word = STATE_WORD[m.edits?.[i] ?? "todo"];
    i++;
    return `[Modification proposée de « ${e.file} » : ${word}]`;
  });
}

/**
 * Project files mentioned in the question: full path or name with extension ("conclusion.typ"), or "@conclusion".
 * They are attached to the question even if the AI only reads the open file.
 */
export function mentionedFiles(question: string, files: string[]): string[] {
  const q = question.toLowerCase();
  const out: string[] = [];
  const bounded = (needle: string) => {
    let from = 0;
    for (;;) {
      const i = q.indexOf(needle, from);
      if (i < 0) return false;
      const before = q[i - 1] ?? " ", after = q[i + needle.length] ?? " ";
      if (!/[\p{L}\p{N}_\-./]/u.test(before) && !/[\p{L}\p{N}_\-]/u.test(after)) return true;
      from = i + 1;
    }
  };
  for (const f of files) {
    if (!/\.(typ|bib|ya?ml|md|txt|csv|json|toml)$/i.test(f)) continue;
    const low = f.toLowerCase(), name = low.split("/").pop()!, stem = name.replace(/\.[^.]+$/, "");
    if (bounded(low) || bounded(name) || bounded("@" + stem)) out.push(f);
  }
  return out;
}

// ───────────── what the AI can read ─────────────

/** project: everything; file: the open file; tabs: the open tabs; picked: the ticked files; none: nothing. */
export type Scope = "none" | "file" | "tabs" | "picked" | "project";
export const scopeOf = (prefs: Record<string, unknown>): Scope => (["none", "file", "tabs", "picked"].includes(prefs["aiScope"] as string) ? prefs["aiScope"] as Scope : "project");

/** Files the AI can read (text), as in the engine (`TEXT_EXT`). */
export const isReadable = (f: string) => /\.(typ|bib|ya?ml|md|txt|csv|json|toml)$/i.test(f);

/** Files ticked for this project (preference `aiPicked`), without those that no longer exist. */
export function pickedFiles(prefs: Record<string, unknown>, root: string, files: string[]): string[] {
  const l = obj(prefs["aiPicked"])[root];
  return Array.isArray(l) ? files.filter((f) => l.includes(f) && isReadable(f)) : [];
}
export const withPicked = (prefs: Record<string, unknown>, root: string, list: string[]): Record<string, unknown> => ({ ...obj(prefs["aiPicked"]), [root]: list });

/** Beyond this, a data file is only attached if it is ticked or mentioned (same rule as the engine, `BIG_DATA_CHARS`). */
const BIG_DATA = 20_000;
/** The engine never attaches more than this. */
const BUDGET = 200_000;

/** Estimate (rough: 1 token ≈ 3.5 characters) of what the files read add to EACH question. */
export function contextTokens(scope: Scope, tree: { path: string; is_dir: boolean; size: number }[], x: { active: string | null; tabs: string[]; picked: string[]; cited: string[] }): number {
  if (scope === "none") return 0;
  const want = new Set(x.cited);
  if (scope === "file" && x.active) want.add(x.active);
  if (scope === "tabs") x.tabs.forEach((f) => want.add(f));
  if (scope === "picked") x.picked.forEach((f) => want.add(f));
  let chars = 0;
  for (const e of tree) {
    if (e.is_dir || !isReadable(e.path)) continue;
    const whole = scope === "project" && (/\.(typ|bib|ya?ml)$/i.test(e.path) || e.size <= BIG_DATA);
    if (whole || want.has(e.path)) chars += e.size;
  }
  return Math.round(Math.min(chars, BUDGET) / 3.5);
}

/** Words too common to tell which file a request is about. */
const COMMON_WORDS = /^(?:dans|avec|pour|cette|tout|tous|toute|toutes|sont|être|fait|faire|plus|moins|mets|mettre|ajoute|ajouter|change|changer|corrige|corriger|modifie|modifier|remplace|supprime|crée|peux|veux|voudrais|merci|fichier|projet|document|rapport|texte|page|that|this|with|from|have|please|make|change|replace|remove|file|project|text|eine|einen|einer|diese|dieser|nicht|bitte|datei|projekt|dokument|ändere|ersetze)$/;

/**
 * Files to give the AI at once, so that it does not have to request them one by one (seen in the log, 26 Dec 2026: reading and searching
 * made up two thirds of the steps of long questions). `first` first (mentioned, open, main); then the whole project if it fits
 * in `max` letters, otherwise those whose name or text contains the words of the request, the most relevant first.
 */
export function likelyFiles(question: string, files: { path: string; text: string }[], first: string[], max: number): string[] {
  const by = new Map(files.map((f) => [f.path, f.text]));
  const out: string[] = [];
  let left = max;
  const take = (p: string) => { const n = by.get(p)?.length; if (n !== undefined && n <= left && !out.includes(p)) { out.push(p); left -= n; } };
  first.forEach(take);
  if (files.reduce((n, f) => n + f.text.length, 0) <= max) { files.forEach((f) => take(f.path)); return out; }
  const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  // Plurals do not count: "les pertes" finds "perte".
  const wanted = [...new Set(question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !COMMON_WORDS.test(w)).map((w) => plain(w).replace(/[sx]$/, "")))];
  const texts = files.map((f) => ({ path: f.path, name: plain(f.path), text: plain(f.text) }));
  // A word present everywhere designates no file; a rare word does.
  const weight = wanted.map((w) => { const n = texts.filter((f) => f.text.includes(w) || f.name.includes(w)).length; return n ? 1 / n : 0; });
  texts.map((f) => ({ path: f.path, score: wanted.reduce((s, w, i) => s + (f.name.includes(w) ? 3 : f.text.includes(w) ? 1 : 0) * weight[i]!, 0) }))
    .filter((f) => f.score > 0).sort((a, b) => b.score - a.score).forEach((f) => take(f.path));
  return out;
}

const ACTION = /(ajout|ajoute|modifi|corrig|réécri|reecri|refai|refais|cré|cree|fais|faire|transform|remplac|supprim|enl[eè]v|tradui|raccourc|rallong|restructur|tableau|figure|équation|equation|formule|graphi|courbe|code|fonction|mise en page|compil|erreur|bug|import|change|insèr|inser|génèr|gener|rédig|redig|écri|ecri|réorganis|resum|résum|pdf|image|add|fix|rewrite|create|make|table|write|translate|ändere|erstelle|füge|übersetze)/i;

/**
 * Model for this question: the service's light model (if it has one and the automatic choice is on) for a
 * simple, short question; the normal model as soon as something must be changed, created, corrected, an attachment
 * read, or the question is long. A model chosen by hand (other than these two) is always respected.
 */
export function pickModel(cfg: { preset: AiPreset; model: string }, question: string, opts: { auto: boolean; files: number; debug?: boolean; quick?: boolean }): string {
  const { preset, model } = cfg;
  // Correcting or translating a text: the model chosen in the settings is enough (the light model too, and it is faster).
  if (opts.quick) return model;
  if (opts.auto && opts.files && preset.sees && model === preset.model) return preset.sees;
  if (!opts.auto || !preset.light || (model !== preset.model && model !== preset.light)) return model;
  const strong = model === preset.light ? preset.model : model;
  // Debugging mode: always the normal model (understanding an error takes more thinking).
  const simple = !opts.debug && !opts.files && question.trim().length <= 280 && !ACTION.test(question);
  return simple ? preset.light : strong;
}

const TEXT_WORK = /corrig|correc|orthograph|grammai|syntax|\brelis|\brelire|relecture|fautes?\b|reformul|raccourci|tradui|proofread|spelling|grammar|rephras|shorten|translat|korrigier|rechtschreib|grammatik|\bformulier|umformulier|\bkürze|übersetz/i;
const NEEDS_TOOLS = /compil|erreur|\berrors?\b|fehler(?!frei)|tou(?:t|s) les? (?:projet|document|fichier|chapitre)|toutes? les? (?:page|section|partie)|whole (?:project|document)|all (?:files|chapters)|ganze[ns]? (?:projekt|dokument)|tableau|\btable|tabelle|figure|image|bild|graphi|diagram|courbe|[ée]quation|(?<!re)formule|gleichung|biblio|citation|\bmise en page|layout|\bpages?\b|\bseite|fonction|function|\bajoute|\bcrée|\bcree|\badd\b|\bcreate|hinzu|erstelle/i;

/** The user mentions old versions themselves: that is already their agreement for the AI to read them. */
export const asksPast = (q: string) => /(?:ancien(?:ne)?s?|vieil+es?|précédentes?|precedentes?|dernières?|autres?)\s+versions?|versions?\s+(?:précédente|precedente|ancienne|antérieure|anterieure|d['’](?:avant|hier|il y a)|de\s+git|git\b|du\s+\d)|historique\s+(?:de\s+)?(?:git|(?:des\s+)?versions?)|\bgit\b|\bcommits?\b|(?:previous|older?|earlier|last)\s+versions?|version\s+history|(?:frühere|alte|vorherige|letzte)n?\s+version(?:en)?|versionsverlauf/i.test(q);

/** "Erreurs d'orthographe", "spelling errors", "Tippfehler": language mistakes, not compilation errors. */
const LANGUAGE_ERRORS = /\b(?:erreurs?\s+(?:(?:d['’]\s*|de\s+(?:la\s+)?)(?:orthograph\w*|grammaire|fran[çc]ais|anglais|allemand|langue|langage|frappe|conjugaison|accords?|ponctuation|style|typographie|vocabulaire)|orthographiques?|grammaticales?|typographiques?|linguistiques?)|(?:spelling|grammar|grammatical|typing|typographical|punctuation|language)(?:\s+(?:and|or|&)\s+(?:spelling|grammar|grammatical|typing|punctuation))?\s+errors?|errors?\s+(?:in|of)\s+(?:the\s+)?(?:spelling|grammar|punctuation)|(?:rechtschreib|grammatik|tipp|schreib|komma|sprach|zeichensetzungs)fehlern?|fehlern?\s+in\s+der\s+(?:rechtschreibung|grammatik|zeichensetzung))/gi;

/** The whole document, and not the open file: "traduis le rapport", "les fautes du document", "everywhere". */
const WHOLE = /(?:\b(?:les?|du|des|aux?|mon|ma|mes|ce|cette|notre|votre|the|this|my|our|whole|entire|das|dem|des|dieses?|mein\w*|unser\w*|ganzen?s?)\s+|\bl['’]|\bla\s+)(?:projet|document|rapport|mémoire|memoire|thèse|these|dossier|livre|manuel|project|report|thesis|essay|paper|book|projekt|dokument|bericht|arbeit|buch)(?:e?s)?(?![\p{L}\p{N}])|\bpartout\b|\beverywhere\b|\bthroughout\b|überall/iu;
/** Only a part ("l'introduction du rapport"): it is a passage, not the whole document. */
const ONE_PART = /\b(?:intro(?:duction)?|conclusion|résumé|abstract|summary|partie|chapitre|section|paragraphe|phrase|titre|passage|chapter|paragraph|sentence|title|heading|einleitung|zusammenfassung|fazit|kapitel|abschnitt|absatz|satz|titel)(?![\p{L}\p{N}])/iu;

/** Does the user ask to CHANGE a file (and not for an explanation)? An answer without a suggestion is then suspicious. */
export function wantsEdit(question: string): boolean {
  const q = question.trim();
  if (/\?\s*$/.test(q) && !/^(?:peux|pourrais|can|could|kannst|könntest)\b/i.test(q)) return false;
  return /(?:^|[\s,.;:'’])(?:(?:r?ajoute|modifie|change|corrige|remplace|supprime|enlève|enleve|retire|insère|insere|réécris|reecris|écris|ecris|rédige|redige|refais|crée|cree|mets|transforme|traduis|raccourcis|rallonge|reformule|déplace|deplace|range)(?:[ -](?:moi|le|la|les|un|une|des|ce|cette|dans|à|en|l'|d'|du|au)|\s)|(?:r?ajouter|modifier|corriger|remplacer|supprimer|insérer|réécrire|rédiger|créer|traduire)\s)/i.test(" " + q + " ")
    || /\b(?:add|change|replace|remove|delete|insert|write|rewrite|create|translate|shorten|fix)\s+(?:a|an|the|this|these|my|it|some|all)\b/i.test(q)
    || /\b(?:füge|ändere|ersetze|lösche|schreibe?|erstelle|übersetze|korrigiere|entferne)\b/i.test(q);
}

/**
 * Short request about a text (correct, rephrase, shorten, translate, explain a passage): a single answer is enough.
 * Everything else (layout, errors, several files…) goes through the steps, slower but safer.
 * `several`: the AI can read a project with several files. "Traduis le rapport" then concerns all of them, not only the one
 * that is open (the only one attached to a short request).
 */
export function isQuickText(question: string, opts: { files: number; debug?: boolean; several?: boolean }): boolean {
  if (opts.files || opts.debug) return false;
  const cut = question.indexOf("```typst\n");
  // Only the request counts: neither the passage nor the file names ("tableaux.typ").
  const ask = (cut < 0 ? question : question.slice(0, cut)).replace(/«[^»]*»|“[^”]*”|„[^“]*“|[^\s]+\.\w{2,4}\b/g, " ").replace(LANGUAGE_ERRORS, " orthographe ");
  if (ask.trim().length > 300 || NEEDS_TOOLS.test(ask)) return false;
  if (asksPast(ask)) return false;
  // Failed changes to redo: the files must be read again.
  if (/n'ont pas pu être|could not be applied|konnten nicht/.test(ask)) return false;
  if (opts.several && cut < 0 && WHOLE.test(ask) && !ONE_PART.test(ask)) return false;
  return TEXT_WORK.test(ask) || (cut >= 0 && /expliqu|explain|erklär/i.test(ask));
}

/**
 * General request to repair what does not compile ("corrige mon bug", "🐞 Expliquer"): Typhiv first searches alone.
 * A real question ("pourquoi…") or another request in the same sentence goes to the AI.
 */
export function isFixRequest(question: string, debug: boolean): boolean {
  const q = question.trim();
  // "Corrige les erreurs d'orthographe": the AI proofreads, there is nothing to repair in the code.
  if (q.search(LANGUAGE_ERRORS) >= 0) return false;
  if (q.length > 400 || /pourquoi|\bwhy\b|warum|comment (?:faire|je)|\bajoute|\badd\b|hinzu|tradui|translat|reformul|rephras/i.test(q)) return false;
  return /\b(?:corrige|répare|repare|résou|resou|fix|solve|repair|behebe?|korrigier)/i.test(q) && (debug || /\bbugs?\b|erreur|\berrors?\b|fehler|compil|kompil/i.test(q));
}

/** What makes a layout request precise: a named element, a measurement, a quoted passage. */
const PRECISE = /\d|«|`|"|marge|police|colonne|titre|couleur|interligne|ligne|cadre|encadr|tableau|figure|image|en-t[êe]te|pied de page|num[ée]rot|sommaire|table des|page de garde|couverture|centr|gras|italique|justifi|formule|comme (?:dans|sur|le|la)|margin|font|column|heading|colou?r|spacing|line|header|footer|cover|rand|ränder|schrift|spalte|überschrift|farbe|abstand|zeile/i;

/**
 * Layout request with nothing precise ("make me something clean and airy"): the AI asks a question before working. Seen by
 * the user on 26 Dec 2026: 3 min 25 s, the whole document rewritten, and SMALLER margins for an "airy" text.
 */
export function isVague(question: string): boolean {
  const q = question.trim();
  if (q.length > 220 || /\?\s*$/.test(q) || PRECISE.test(q)) return false;
  return /mi(?:se|s|settre|tre) en (?:page|forme)|mettre? en (?:page|forme)|\bjolie?s?\b|plus (?:beau|belle|propre|clair)|présentable|esthétique|a[ée]r[ée]|(?:am[ée]liore|arrange|embellis)[a-z]* (?:mon|ma|le|la|ce|cette|tout)|\blayout\b|\b(?:look )?nicer\b|look (?:good|better)|\bimprove (?:my|the|this)|\bschöner?\b|gestalt|verbessere? (?:mein|das|den|die)/i.test(q);
}

/** Simple hello or test: no need for the project or the tools. */
export const isHello = (q: string) => /^\W*(?:(?:petit )?(?:essai|test)|bonjour|salut|coucou|hello|hi|hey|merci(?: beaucoup)?|thanks?(?: you)?|hallo|danke|[çc]a (?:marche|va)|comment (?:vas[ -]tu|allez[ -]vous|[çc]a va)|how are you|wie geht(?:'s| es dir| es ihnen)?|tu (?:es là|marches|fonctionnes)|are you there)\W*$/i.test(q.trim());

/** Service overloaded, down, or quota of THIS model used up: the service's other model (normal / light) may answer. */
export function otherModel(preset: AiPreset, model: string, error: string): string | null {
  // Model picked by Typhiv to see images: at the slightest refusal (except the key), back to the normal model, with the PDF's
  // text.
  if (preset.sees && model === preset.sees && model !== preset.model && /HTTP (?!401)\d{3} /.test(error)) return preset.model;
  if (!/HTTP (?:429|5\d\d) /.test(error) && !error.includes(TOO_SLOW)) return null;
  return siblingModel(preset, model);
}
/** Start of the message "the service answered nothing" (same text as `TOO_SLOW` in ai.rs). */
export const TOO_SLOW = "Le service d'IA n'a pas répondu à temps";
/**
 * The same service's other model (normal / light). Model chosen by hand in a free service: the service's recommended
 * model. null: there is none (paid service: never a model the user did not choose).
 */
export function siblingModel(preset: AiPreset, model: string): string | null {
  if (model !== preset.model && model !== preset.light) return preset.group === "free" && preset.model ? preset.model : null;
  if (!preset.light) return null;
  return model === preset.light ? preset.model : model === preset.model ? preset.light : null;
}

/** The AI did not find the text in what it was given (word requested by `QUICK_RULES`, ai.rs): the tools are needed. */
export const needsTools = (reply: string) => /^\W*OUTILS\W*$/.test(reply.trim());

/** Short readable duration: "8 s", "1 min 05 s". */
export function seconds(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

const storeKey = (root: string) => `typhive.ai.chats:${root}`;

/** Discussions the full storage refused: kept in memory until Typhiv closes (by storage, then by project). */
const unsaved = new WeakMap<object, Map<string, AiChats>>();
let storageAlert: (() => void) | null = null;
/** The panel indicates here how to warn that discussions can no longer be saved. */
export function setStorageAlert(f: (() => void) | null) { storageAlert = f; }

export function loadChats(root: string, storage: Pick<Storage, "getItem"> = localStorage): AiChats {
  const kept = unsaved.get(storage)?.get(root);
  if (kept) return kept;
  try {
    const v = JSON.parse(storage.getItem(storeKey(root)) ?? "null") as AiChats | null;
    if (v && Array.isArray(v.chats)) {
      const chats = v.chats.filter((c) => c && typeof c.id === "string" && Array.isArray(c.msgs));
      return { chats, current: chats.some((c) => c.id === v.current) ? v.current : (chats[0]?.id ?? null) };
    }
  } catch { /* damaged data: start from scratch */ }
  return { chats: [], current: null };
}

/**
 * Key that sends the question: Enter (as in a messaging app). Shift+Enter makes a new line; while typing an accent
 * or a composed character (Asian keyboard, dead key), Enter only validates the character.
 */
export const sendsOnKey = (e: { key: string; shiftKey: boolean; isComposing?: boolean }) => e.key === "Enter" && !e.shiftKey && !e.isComposing;

const draftKey = (root: string) => `typhive.ai.draft:${root}`;

/** Question being written: kept when switching to another panel, another project, or closing Typhiv. */
export function loadDraft(root: string, storage: Pick<Storage, "getItem"> = localStorage): string {
  try { return storage.getItem(draftKey(root)) ?? ""; } catch { return ""; }
}

export function saveDraft(root: string, text: string, storage: Pick<Storage, "setItem" | "removeItem"> = localStorage) {
  try { if (text) storage.setItem(draftKey(root), text); else storage.removeItem(draftKey(root)); } catch { /* storage full: the draft stays on screen */ }
}

/** Saves the discussions. Storage full: nothing is erased or lost, they stay in memory and the user is warned (once). */
export function saveChats(root: string, data: AiChats, storage: Pick<Storage, "setItem"> = localStorage) {
  const kept = unsaved.get(storage);
  try {
    storage.setItem(storeKey(root), JSON.stringify(data));
    kept?.delete(root);
  } catch {
    const known = kept?.has(root);
    if (kept) kept.set(root, data); else unsaved.set(storage, new Map([[root, data]]));
    if (!known) storageAlert?.();
  }
}

export function newChat(data: AiChats, now = Date.now()): AiChats {
  const chat: AiChat = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: "", msgs: [], updated: now };
  return { chats: [chat, ...data.chats].slice(0, MAX_CHATS), current: chat.id };
}

/** Renames a discussion (empty name: unchanged). */
export function renameChat(data: AiChats, id: string, title: string): AiChats {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!t) return data;
  return { ...data, chats: data.chats.map((c) => (c.id === id ? { ...c, title: t } : c)) };
}

export function deleteChat(data: AiChats, id: string): AiChats {
  const chats = data.chats.filter((c) => c.id !== id);
  return { chats, current: data.current === id ? (chats[0]?.id ?? null) : data.current };
}

/** Title of a discussion: the start of the first question. */
export function chatTitle(first: string): string {
  const t = first.replace(/\s+/g, " ").trim();
  return t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t;
}

/** Adds a message to a discussion; the discussion moves to the top of the list. */
export function addMsg(data: AiChats, id: string, msg: AiMsg, now = Date.now()): AiChats {
  const chat = data.chats.find((c) => c.id === id);
  if (!chat) return data;
  const next: AiChat = { ...chat, msgs: [...chat.msgs, msg], updated: now, title: chat.title || (msg.role === "user" ? chatTitle(msg.content) : "") };
  return { chats: [next, ...data.chats.filter((c) => c.id !== id)], current: data.current };
}

/** Messages to send: without the displayed errors, the most recent, starting with a question. */
export function toSend(msgs: AiMsg[]): { role: string; content: string; files?: string[] }[] {
  // Question stopped before the answer: the AI knows it, so as not to answer it in addition to the new one.
  const marked = msgs.map((m, i) => (m.role === "user" && msgs[i + 1]?.stopped ? { ...m, content: `${m.content}\n[Demande arrêtée par l'utilisateur avant la réponse : n'y réponds pas, sauf si la suite s'y rapporte.]` } : m));
  let out = marked.filter((m) => !m.error).slice(-SENT_MSGS);
  while (out.length && out[0]!.role !== "user") out = out.slice(1);
  const last = out.length - 1;
  // Questions left unanswered (stop, error): their attachments were not read, they leave again with the last one.
  let first = last;
  while (first > 0 && out[first - 1]!.role === "user") first--;
  const unread = [...new Set(out.slice(Math.max(first, 0)).flatMap((m) => m.files ?? []))].slice(-5);
  return out.map((m, i) => {
    const old = i < out.length - FULL_MSGS;
    const said = m.role === "assistant" && (old || m.local) ? shortReply(m) : m.content;
    // The answers as buttons are part of its question: "the 2nd one" must be understood.
    const content = m.choices?.length ? `${said}\n[Réponses proposées : ${m.choices.map((c, n) => `${n + 1}. ${c}`).join(" ; ")}]` : said;
    // Attachments: always with the last question (see `earlierFiles` for the earlier ones).
    if (i === last && unread.length) return { role: m.role, content, files: unread };
    if (m.files?.length && i < first) {
      const names = m.files.map((f) => f.split(/[\\/]/).pop()).join(", ");
      return { role: m.role, content: `${content}\n[Pièce(s) jointe(s) à cette question : ${names}]` };
    }
    return { role: m.role, content };
  });
}

/**
 * Attachments of earlier questions, to give again with the last one: the AI remembers nothing between two questions.
 * Without them, it searched the project in vain for a PDF "already read" (8 minutes lost, seen on 16 Dec 2026).
 */
export function earlierFiles(msgs: AiMsg[], now: string[] = []): string[] {
  const all = [...new Set(msgs.filter((m) => !m.error).slice(-SENT_MSGS).flatMap((m) => (m.role === "user" ? m.files ?? [] : [])))];
  const room = 5 - now.length;
  return room > 0 ? all.filter((f) => !now.includes(f)).slice(-room) : [];
}

// ───────────── right-click on a selection ─────────────

export type SelectionAction = "rephrase" | "shorten" | "fix" | "english" | "explain" | "other";
export const SELECTION_ACTIONS: [SelectionAction, string][] = [
  ["rephrase", "Reformuler (plus clair)"],
  ["shorten", "Raccourcir"],
  ["fix", "Corriger (orthographe et code Typst)"],
  ["english", "Traduire en anglais"],
  ["explain", "Expliquer ce passage"],
  ["other", "Autre demande…"],
];
const SELECTION_ASK: Record<SelectionAction, string> = {
  rephrase: "Reformule ce passage de « {file} » (lignes {a}–{b}) pour qu'il soit plus clair, sans changer le sens ni casser le code Typst :",
  shorten: "Raccourcis ce passage de « {file} » (lignes {a}–{b}) en gardant l'essentiel et le code Typst :",
  fix: "Corrige l'orthographe, la grammaire et le code Typst de ce passage de « {file} » (lignes {a}–{b}), sans rien changer d'autre :",
  english: "Traduis en anglais ce passage de « {file} » (lignes {a}–{b}), en gardant le code Typst intact :",
  explain: "Explique simplement ce que fait ce passage de « {file} » (lignes {a}–{b}), sans le modifier :",
  other: "À propos de ce passage de « {file} » (lignes {a}–{b}) : ",
};
/** Longer than this, the passage is cut (it is in the attached file anyway). */
export const SELECTION_MAX = 8000;

/** Question sent to the AI for a selected passage (the passage follows, between ```). */
export function selectionQuestion(a: SelectionAction, s: { file: string; text: string; line1: number; line2: number }, tr: (k: string, v: Record<string, string | number>) => string): string {
  const head = tr(SELECTION_ASK[a], { file: s.file, a: s.line1, b: s.line2 });
  const body = s.text.length > SELECTION_MAX ? s.text.slice(0, SELECTION_MAX) + "\n…" : s.text;
  return `${head}\n\`\`\`typst\n${body}\n\`\`\`${a === "other" ? "\n" : ""}`;
}

/** Changes the state of a suggested change (message no. `msg` of the discussion, `count` changes in all). */
export function setEditState(data: AiChats, id: string, msg: number, edit: number, state: EditState, count: number): AiChats {
  return {
    ...data,
    chats: data.chats.map((c) => {
      if (c.id !== id || !c.msgs[msg]) return c;
      const msgs = c.msgs.slice();
      const cur = msgs[msg]!;
      const edits = Array.from({ length: count }, (_, i): EditState => cur.edits?.[i] ?? "todo");
      edits[edit] = state;
      msgs[msg] = { ...cur, edits };
      return { ...c, msgs };
    }),
  };
}

/** Records what is needed to undo change no. `edit` of message no. `msg` (right before applying it). */
export function setUndo(data: AiChats, id: string, msg: number, edit: number, undo: UndoInfo | null): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id !== id || !c.msgs[msg] ? c : { ...c, msgs: c.msgs.map((m, i) => {
    if (i !== msg) return m;
    const list = Array.from({ length: Math.max(m.undo?.length ?? 0, edit + 1) }, (_, k) => m.undo?.[k] ?? null);
    list[edit] = undo;
    return { ...m, undo: list };
  }) })) };
}

/** Stores the result of the trial compilation of the changes of message no. `msg`. */
export function setChecks(data: AiChats, id: string, msg: number, checks: (EditCheck | undefined)[]): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id !== id || !c.msgs[msg] ? c : { ...c, msgs: c.msgs.map((m, i) => (i === msg ? { ...m, checks } : m)) })) };
}

/** Removes the last message if it is an error (before trying again). */
export function dropLastError(data: AiChats, id: string): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id === id && c.msgs.at(-1)?.error ? { ...c, msgs: c.msgs.slice(0, -1) } : c)) };
}

// ───────────── answers: text and code blocks ─────────────

export type Part = { type: "text"; text: string } | { type: "code"; lang: string; code: string };

/** Splits an answer into text and ```code``` blocks. An unclosed block goes up to the end. */
export function splitCode(src: string): Part[] {
  const out: Part[] = [];
  const re = /^[ \t]*```[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)(?:^[ \t]*```[ \t]*$|(?![\s\S]))/gm;
  let last = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(src)); ) {
    if (m.index === re.lastIndex) { re.lastIndex++; continue; }
    const before = src.slice(last, m.index);
    if (before.trim()) out.push({ type: "text", text: before.trim() });
    out.push({ type: "code", lang: (m[1] ?? "").toLowerCase(), code: (m[2] ?? "").replace(/\n$/, "") });
    last = re.lastIndex;
  }
  const rest = src.slice(last);
  if (rest.trim()) out.push({ type: "text", text: rest.trim() });
  return out;
}

/** Location of a NEW instructions file for the AI. */
export { INSTRUCTIONS_FILE, findInstructions, isInstructionsFile } from "./instructions";
