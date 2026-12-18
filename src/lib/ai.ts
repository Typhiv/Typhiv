// Assistant IA (facultatif, désactivé par défaut) : services proposés, discussions rangées par projet, découpage
// des réponses en texte et en blocs de code. Fonctions pures, testées dans ai.test.ts.
import { parseEdits, type EditFix, type EditState } from "./ai-edits";
import type { EditCheck } from "./ai-check";
import type { UndoInfo } from "./ai-undo";

export type AiKind = "ollama" | "gemini" | "claude" | "openai" | "web";

export interface AiPreset {
  id: string;
  label: string;
  kind: AiKind;
  /** Adresse par défaut (vide : celle du service) ; modifiable pour les services sur l'ordinateur et « autre ». */
  base: string;
  model: string;
  needsKey: boolean;
  /** Modèle plus léger du même service, pour les questions simples (choix automatique : économise le quota et les jetons). */
  light?: string;
  /** Modèle du même service qui voit les images, quand le modèle normal ne les voit pas : pris pour lire un PDF ou une image. */
  sees?: string;
  /** Où obtenir une clé (ou installer le service). */
  link: string;
  /** Phrase courte affichée dans les réglages. */
  note: string;
  /** Fonctionne sans internet (programme installé sur l'ordinateur). */
  offline?: boolean;
  editableBase?: boolean;
  /** free : gratuit en ligne ; local : sur l'ordinateur ; paid : payant. */
  group: "free" | "local" | "paid";
}

// Vérifié en décembre 2026 (pages des services et listes publiques) ; les offres gratuites changent souvent :
// « Modèles disponibles » (réglages) demande au service sa liste à jour. Ordre : conseillés d'abord dans chaque groupe.
export const AI_PRESETS: AiPreset[] = [
  // ── Gratuits, en ligne (avec une limite par jour) ──
  { id: "gemini", group: "free", label: "Google Gemini", kind: "gemini", base: "", model: "gemini-flash-latest", light: "gemini-flash-lite-latest", needsKey: true, link: "https://aistudio.google.com/apikey",
    note: "Conseillé. Gratuit avec une limite par jour (clé gratuite avec un compte Google). Bon en Typst ; parfois surchargé." },
  { id: "web", group: "free", label: "Copier-coller avec une IA sur le web (sans clé)", kind: "web", base: "", model: "", needsKey: false, link: "",
    note: "Le meilleur résultat gratuit : vous utilisez la version web gratuite de Claude, ChatGPT, Gemini, Copilot… Typhiv copie votre demande, vous collez la réponse ici." },
  { id: "openrouter", group: "free", label: "OpenRouter (modèles gratuits)", kind: "openai", base: "https://openrouter.ai/api/v1", model: "openrouter/free", needsKey: true, link: "https://openrouter.ai/keys",
    note: "Gratuit avec limite. « openrouter/free » choisit tout seul un modèle gratuit disponible ; la liste des modèles « :free » change souvent." },
  { id: "groq", group: "free", label: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", needsKey: true, link: "https://console.groq.com/keys",
    note: "Gratuit avec une limite par minute et par jour. Très rapide, mais ses modèles gratuits connaissent moins bien Typst." },
  // Modèle par défaut léger : les gros restent souvent sans réponse avec l'offre gratuite. Nom vérifié le 15.12.2026 (liste publique https://integrate.api.nvidia.com/v1/models) ; jamais essayé avec une vraie clé.
  { id: "nvidia", group: "free", label: "NVIDIA (Nemotron)", kind: "openai", base: "https://integrate.api.nvidia.com/v1", model: "nvidia/nemotron-3.5-lightning-30b-a3b", sees: "nvidia/nemotron-3.5-super-vl-120b-a12b", needsKey: true, link: "https://build.nvidia.com",
    note: "Les modèles Nemotron de NVIDIA, par le service officiel de NVIDIA (pas les sites « non officiels »). Clé gratuite pour essayer avec un compte NVIDIA Developer, avec une limite ; vérifiez les conditions sur le site." },
  // ── Gratuits, sur l'ordinateur (hors ligne, sans limite) ──
  { id: "ollama", group: "local", label: "Ollama", kind: "ollama", base: "", model: "qwen2.5-coder:7b", needsKey: false, link: "https://ollama.com/download",
    note: "100 % gratuit et sans limite, fonctionne hors ligne, rien ne quitte l'ordinateur. Plus lent et moins bon en Typst : à installer à part.", offline: true, editableBase: true },
  { id: "lmstudio", group: "local", label: "LM Studio", kind: "openai", base: "http://localhost:1234/v1", model: "qwen2.5-coder-7b-instruct", needsKey: false, link: "https://lmstudio.ai",
    note: "Comme Ollama, avec une fenêtre pour choisir les modèles. Lancez son serveur local (onglet Developer).", offline: true, editableBase: true },
  // ── Payants (clé avec crédit) ──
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

/** État d'un service dans la liste. `hasKey` : null tant qu'on ne sait pas (rien n'est affiché). Un programme de l'ordinateur n'est pas interrogé. */
export type ServiceState = "ready" | "nokey" | "offline" | "local";
export const SERVICE_STATES: Record<ServiceState, string> = { ready: "Prêt", nokey: "Clé manquante", offline: "Hors ligne", local: "À lancer vous-même" };
export function serviceState(p: AiPreset, online: boolean, hasKey: boolean | null): ServiceState | null {
  if (p.offline) return "local";
  if (p.needsKey && hasKey === null) return null;
  if (p.needsKey && !hasKey) return "nokey";
  return online ? "ready" : "offline";
}

/** Cartes de démarrage d'une discussion vide : sur le passage sélectionné, sinon sur le fichier ouvert. */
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

/** Réglages IA : service choisi pour ce projet (sinon celui par défaut), avec ses modèle et adresse. */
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
    /** Le service vient-il d'un choix propre à ce projet ? */
    projectChoice: preset.id === perProject,
  };
}

/** Préférence « service de chaque projet » après un choix (choisir le service par défaut efface le choix propre au projet). */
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
  /** Une modification était demandée, et l'IA n'en a proposé aucune, même relancée (affiché, jamais envoyé). */
  nothing?: boolean;
  /** Réponse coupée par le service (trop longue) : il manque la fin (affiché, jamais envoyé). */
  cut?: boolean;
  /** Correction trouvée par Typhiv sans IA, peut-être dans un fichier que l'IA n'a pas le droit de lire : ses lignes ne partent jamais. */
  local?: boolean;
  /** Ce message dit que l'utilisateur a arrêté la réponse (bouton « Arrêter »). */
  stopped?: boolean;
  /** État de chaque modification proposée dans ce message (Accepter / Refuser). */
  edits?: EditState[];
  /** Modifications rattrapées par Typhiv (mauvais fichier, passage mal recopié) : affiché, jamais envoyé à l'IA. */
  fixes?: EditFix[];
  /** Pièces jointes de la question (PDF, images : chemins complets) ; envoyées une seule fois, avec cette question. */
  files?: string[];
  /** De quoi annuler chaque modification acceptée (jamais envoyé à l'IA). */
  undo?: (UndoInfo | null)[];
  /** Ce que l'IA a consulté avant de répondre (affiché, jamais envoyé), et jetons utilisés en tout s'ils sont connus. */
  steps?: string[];
  tokens?: number;
  /** Temps de la réponse (ms) : en tout, passé à attendre l'IA, et à quel moment chaque étape a commencé. */
  ms?: number;
  thinkMs?: number;
  stepMs?: number[];
  /** Modèle qui a répondu (affiché en petit sous la réponse). */
  model?: string;
  /** Compilation d'essai de chaque modification : null = compile, texte = nouvelle erreur (affiché, jamais envoyé). */
  checks?: (EditCheck | undefined)[];
  /** Modifications retirées : même après correction, le document ne compilait pas avec elles (affiché, jamais envoyé). */
  dropped?: { file: string; err: string }[];
  /** Corrections inutiles retirées : le texte proposé était déjà dans le fichier (affiché, jamais envoyé). */
  useless?: number;
}
export interface AiChat { id: string; title: string; msgs: AiMsg[]; updated: number }
export interface AiChats { chats: AiChat[]; current: string | null }

export const MAX_CHATS = 30;
/** Messages envoyés au service à chaque question (les plus récents) : au-delà, la conversation coûte cher et ralentit. */
export const SENT_MSGS = 60;
/** Les derniers messages partent en entier ; dans les plus anciens, les blocs de modification sont résumés en une ligne. */
export const FULL_MSGS = 2;

const STATE_WORD: Record<EditState, string> = { todo: "en attente", ok: "acceptée", no: "refusée", undone: "acceptée puis annulée", missing: "pas appliquée (passage introuvable)", ambiguous: "pas appliquée (passage en plusieurs endroits)" };

/**
 * Ancienne réponse de l'IA, en plus court : chaque bloc de modification devient « [Modification proposée de « f » : acceptée] ».
 * Les fichiers à jour sont joints à chaque question : renvoyer les vieux blocs coûterait des jetons pour rien.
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
 * Fichiers du projet cités dans la question : chemin complet ou nom avec extension (« conclusion.typ »), ou « @conclusion ».
 * Ils sont joints à la question même si l'IA ne lit que le fichier ouvert.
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

// ───────────── ce que l'IA peut lire ─────────────

/** project : tout ; file : le fichier ouvert ; tabs : les onglets ouverts ; picked : les fichiers cochés ; none : rien. */
export type Scope = "none" | "file" | "tabs" | "picked" | "project";
export const scopeOf = (prefs: Record<string, unknown>): Scope => (["none", "file", "tabs", "picked"].includes(prefs["aiScope"] as string) ? prefs["aiScope"] as Scope : "project");

/** Fichiers que l'IA sait lire (du texte), comme dans le moteur (`TEXT_EXT`). */
export const isReadable = (f: string) => /\.(typ|bib|ya?ml|md|txt|csv|json|toml)$/i.test(f);

/** Fichiers cochés pour ce projet (préférence `aiPicked`), sans ceux qui n'existent plus. */
export function pickedFiles(prefs: Record<string, unknown>, root: string, files: string[]): string[] {
  const l = obj(prefs["aiPicked"])[root];
  return Array.isArray(l) ? files.filter((f) => l.includes(f) && isReadable(f)) : [];
}
export const withPicked = (prefs: Record<string, unknown>, root: string, list: string[]): Record<string, unknown> => ({ ...obj(prefs["aiPicked"]), [root]: list });

/** Au-delà, un fichier de données n'est joint que s'il est coché ou cité (même règle que le moteur, `BIG_DATA_CHARS`). */
const BIG_DATA = 20_000;
/** Le moteur ne joint jamais plus que cela. */
const BUDGET = 200_000;

/** Estimation (grossière : 1 jeton ≈ 3,5 caractères) de ce que les fichiers lus ajoutent à CHAQUE question. */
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

const ACTION = /(ajout|ajoute|modifi|corrig|réécri|reecri|refai|refais|cré|cree|fais|faire|transform|remplac|supprim|enl[eè]v|tradui|raccourc|rallong|restructur|tableau|figure|équation|equation|formule|graphi|courbe|code|fonction|mise en page|compil|erreur|bug|import|change|insèr|inser|génèr|gener|rédig|redig|écri|ecri|réorganis|resum|résum|pdf|image|add|fix|rewrite|create|make|table|write|translate|ändere|erstelle|füge|übersetze)/i;

/**
 * Modèle pour cette question : le modèle léger du service (s'il en a un et que le choix automatique est actif) pour une
 * question simple et courte ; le modèle normal dès qu'il faut modifier, créer, corriger, lire une pièce jointe, ou que
 * la question est longue. Un modèle choisi à la main (autre que ces deux-là) est toujours respecté.
 */
export function pickModel(cfg: { preset: AiPreset; model: string }, question: string, opts: { auto: boolean; files: number; debug?: boolean; quick?: boolean }): string {
  const { preset, model } = cfg;
  // Corriger ou traduire un texte : le modèle choisi dans les réglages suffit (le modèle léger aussi, et il est plus rapide).
  if (opts.quick) return model;
  if (opts.auto && opts.files && preset.sees && model === preset.model) return preset.sees;
  if (!opts.auto || !preset.light || (model !== preset.model && model !== preset.light)) return model;
  const strong = model === preset.light ? preset.model : model;
  // Mode débogage : toujours le modèle normal (comprendre une erreur demande plus de réflexion).
  const simple = !opts.debug && !opts.files && question.trim().length <= 280 && !ACTION.test(question);
  return simple ? preset.light : strong;
}

const TEXT_WORK = /corrig|correc|orthograph|grammai|syntax|\brelis|\brelire|relecture|fautes?\b|reformul|raccourci|tradui|proofread|spelling|grammar|rephras|shorten|translat|korrigier|rechtschreib|grammatik|\bformulier|umformulier|\bkürze|übersetz/i;
const NEEDS_TOOLS = /compil|erreur|\berrors?\b|fehler(?!frei)|tou(?:t|s) les? (?:projet|document|fichier|chapitre)|toutes? les? (?:page|section|partie)|whole (?:project|document)|all (?:files|chapters)|ganze[ns]? (?:projekt|dokument)|tableau|\btable|tabelle|figure|image|bild|graphi|diagram|courbe|[ée]quation|(?<!re)formule|gleichung|biblio|citation|\bmise en page|layout|\bpages?\b|\bseite|fonction|function|\bajoute|\bcrée|\bcree|\badd\b|\bcreate|hinzu|erstelle/i;

/** L'utilisateur parle lui-même d'anciennes versions : c'est déjà son accord pour que l'IA les lise. */
export const asksPast = (q: string) => /(?:ancien(?:ne)?s?|vieil+es?|précédentes?|precedentes?|dernières?|autres?)\s+versions?|versions?\s+(?:précédente|precedente|ancienne|antérieure|anterieure|d['’](?:avant|hier|il y a)|de\s+git|git\b|du\s+\d)|historique\s+(?:de\s+)?(?:git|(?:des\s+)?versions?)|\bgit\b|\bcommits?\b|(?:previous|older?|earlier|last)\s+versions?|version\s+history|(?:frühere|alte|vorherige|letzte)n?\s+version(?:en)?|versionsverlauf/i.test(q);

/** « Erreurs d'orthographe », « spelling errors », « Tippfehler » : des fautes de langue, pas des erreurs de compilation. */
const LANGUAGE_ERRORS = /\b(?:erreurs?\s+(?:(?:d['’]\s*|de\s+(?:la\s+)?)(?:orthograph\w*|grammaire|fran[çc]ais|anglais|allemand|langue|langage|frappe|conjugaison|accords?|ponctuation|style|typographie|vocabulaire)|orthographiques?|grammaticales?|typographiques?|linguistiques?)|(?:spelling|grammar|grammatical|typing|typographical|punctuation|language)(?:\s+(?:and|or|&)\s+(?:spelling|grammar|grammatical|typing|punctuation))?\s+errors?|errors?\s+(?:in|of)\s+(?:the\s+)?(?:spelling|grammar|punctuation)|(?:rechtschreib|grammatik|tipp|schreib|komma|sprach|zeichensetzungs)fehlern?|fehlern?\s+in\s+der\s+(?:rechtschreibung|grammatik|zeichensetzung))/gi;

/** Tout le document, et non le fichier ouvert : « traduis le rapport », « les fautes du document », « everywhere ». */
const WHOLE = /(?:\b(?:les?|du|des|aux?|mon|ma|mes|ce|cette|notre|votre|the|this|my|our|whole|entire|das|dem|des|dieses?|mein\w*|unser\w*|ganzen?s?)\s+|\bl['’]|\bla\s+)(?:projet|document|rapport|mémoire|memoire|thèse|these|dossier|livre|manuel|project|report|thesis|essay|paper|book|projekt|dokument|bericht|arbeit|buch)(?:e?s)?(?![\p{L}\p{N}])|\bpartout\b|\beverywhere\b|\bthroughout\b|überall/iu;
/** Une partie seulement (« l'introduction du rapport ») : c'est un passage, pas tout le document. */
const ONE_PART = /\b(?:intro(?:duction)?|conclusion|résumé|abstract|summary|partie|chapitre|section|paragraphe|phrase|titre|passage|chapter|paragraph|sentence|title|heading|einleitung|zusammenfassung|fazit|kapitel|abschnitt|absatz|satz|titel)(?![\p{L}\p{N}])/iu;

/** L'utilisateur demande-t-il de CHANGER un fichier (et non une explication) ? Une réponse sans proposition est alors suspecte. */
export function wantsEdit(question: string): boolean {
  const q = question.trim();
  if (/\?\s*$/.test(q) && !/^(?:peux|pourrais|can|could|kannst|könntest)\b/i.test(q)) return false;
  return /(?:^|[\s,.;:'’])(?:(?:r?ajoute|modifie|change|corrige|remplace|supprime|enlève|enleve|retire|insère|insere|réécris|reecris|écris|ecris|rédige|redige|refais|crée|cree|mets|transforme|traduis|raccourcis|rallonge|reformule|déplace|deplace|range)(?:[ -](?:moi|le|la|les|un|une|des|ce|cette|dans|à|en|l'|d'|du|au)|\s)|(?:r?ajouter|modifier|corriger|remplacer|supprimer|insérer|réécrire|rédiger|créer|traduire)\s)/i.test(" " + q + " ")
    || /\b(?:add|change|replace|remove|delete|insert|write|rewrite|create|translate|shorten|fix)\s+(?:a|an|the|this|these|my|it|some|all)\b/i.test(q)
    || /\b(?:füge|ändere|ersetze|lösche|schreibe?|erstelle|übersetze|korrigiere|entferne)\b/i.test(q);
}

/**
 * Demande courte sur un texte (corriger, reformuler, raccourcir, traduire, expliquer un passage) : une seule réponse suffit.
 * Tout le reste (mise en page, erreurs, plusieurs fichiers…) passe par les étapes, plus lentes mais plus sûres.
 * `several` : l'IA peut lire un projet de plusieurs fichiers. « Traduis le rapport » les concerne alors tous, pas seulement celui
 * qui est ouvert (le seul joint à une demande courte).
 */
export function isQuickText(question: string, opts: { files: number; debug?: boolean; several?: boolean }): boolean {
  if (opts.files || opts.debug) return false;
  const cut = question.indexOf("```typst\n");
  // Seule la demande compte : ni le passage, ni les noms de fichiers (« tableaux.typ »).
  const ask = (cut < 0 ? question : question.slice(0, cut)).replace(/«[^»]*»|“[^”]*”|„[^“]*“|[^\s]+\.\w{2,4}\b/g, " ").replace(LANGUAGE_ERRORS, " orthographe ");
  if (ask.trim().length > 300 || NEEDS_TOOLS.test(ask)) return false;
  if (asksPast(ask)) return false;
  // Modifications ratées à refaire : les fichiers doivent être relus.
  if (/n'ont pas pu être|could not be applied|konnten nicht/.test(ask)) return false;
  if (opts.several && cut < 0 && WHOLE.test(ask) && !ONE_PART.test(ask)) return false;
  return TEXT_WORK.test(ask) || (cut >= 0 && /expliqu|explain|erklär/i.test(ask));
}

/**
 * Demande générale de réparer ce qui ne compile pas (« corrige mon bug », « 🐞 Expliquer ») : Typhiv cherche d'abord seul.
 * Une vraie question (« pourquoi… ») ou une autre demande dans la même phrase va à l'IA.
 */
export function isFixRequest(question: string, debug: boolean): boolean {
  const q = question.trim();
  // « Corrige les erreurs d'orthographe » : c'est l'IA qui relit, il n'y a rien à réparer dans le code.
  if (q.search(LANGUAGE_ERRORS) >= 0) return false;
  if (q.length > 400 || /pourquoi|\bwhy\b|warum|comment (?:faire|je)|\bajoute|\badd\b|hinzu|tradui|translat|reformul|rephras/i.test(q)) return false;
  return /\b(?:corrige|répare|repare|résou|resou|fix|solve|repair|behebe?|korrigier)/i.test(q) && (debug || /\bbugs?\b|erreur|\berrors?\b|fehler|compil|kompil/i.test(q));
}

/** Simple bonjour ou essai : pas besoin du projet ni des outils. */
export const isHello = (q: string) => /^\W*(?:(?:petit )?(?:essai|test)|bonjour|salut|coucou|hello|hi|hey|merci(?: beaucoup)?|thanks?(?: you)?|hallo|danke|[çc]a (?:marche|va)|comment (?:vas[ -]tu|allez[ -]vous|[çc]a va)|how are you|wie geht(?:'s| es dir| es ihnen)?|tu (?:es là|marches|fonctionnes)|are you there)\W*$/i.test(q.trim());

/** Service surchargé, en panne, ou quota de CE modèle épuisé : l'autre modèle du service (normal / léger) peut répondre. */
export function otherModel(preset: AiPreset, model: string, error: string): string | null {
  // Modèle pris par Typhiv pour voir les images : au moindre refus (sauf la clé), retour au modèle normal, avec le texte du PDF.
  if (preset.sees && model === preset.sees && model !== preset.model && /HTTP (?!401)\d{3} /.test(error)) return preset.model;
  if (!/HTTP (?:429|5\d\d) /.test(error) && !error.includes(TOO_SLOW)) return null;
  return siblingModel(preset, model);
}
/** Début du message « le service n'a rien répondu » (même texte que `TOO_SLOW` dans ai.rs). */
export const TOO_SLOW = "Le service d'IA n'a pas répondu à temps";
/**
 * L'autre modèle du même service (normal / léger). Modèle choisi à la main dans un service gratuit : le modèle conseillé
 * du service. null : il n'y en a pas (service payant : jamais un modèle que l'utilisateur n'a pas choisi).
 */
export function siblingModel(preset: AiPreset, model: string): string | null {
  if (model !== preset.model && model !== preset.light) return preset.group === "free" && preset.model ? preset.model : null;
  if (!preset.light) return null;
  return model === preset.light ? preset.model : model === preset.model ? preset.light : null;
}

/** L'IA n'a pas trouvé le texte dans ce qu'on lui a donné (mot demandé par `QUICK_RULES`, ai.rs) : il faut les outils. */
export const needsTools = (reply: string) => /^\W*OUTILS\W*$/.test(reply.trim());

/** Durée courte et lisible : « 8 s », « 1 min 05 s ». */
export function seconds(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

const storeKey = (root: string) => `typhive.ai.chats:${root}`;

/** Discussions que le stockage, plein, a refusées : gardées en mémoire jusqu'à la fermeture de Typhiv (par stockage, puis par projet). */
const unsaved = new WeakMap<object, Map<string, AiChats>>();
let storageAlert: (() => void) | null = null;
/** Le panneau indique ici comment prévenir que les discussions ne peuvent plus être enregistrées. */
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
  } catch { /* données abîmées : on repart de zéro */ }
  return { chats: [], current: null };
}

/**
 * Touche qui envoie la question : Entrée (comme dans une messagerie). Maj+Entrée va à la ligne ; pendant la saisie d'un accent
 * ou d'un caractère composé (clavier asiatique, touche morte), Entrée ne fait que valider le caractère.
 */
export const sendsOnKey = (e: { key: string; shiftKey: boolean; isComposing?: boolean }) => e.key === "Enter" && !e.shiftKey && !e.isComposing;

const draftKey = (root: string) => `typhive.ai.draft:${root}`;

/** Question en cours d'écriture : gardée quand on passe à un autre panneau, un autre projet, ou qu'on ferme Typhiv. */
export function loadDraft(root: string, storage: Pick<Storage, "getItem"> = localStorage): string {
  try { return storage.getItem(draftKey(root)) ?? ""; } catch { return ""; }
}

export function saveDraft(root: string, text: string, storage: Pick<Storage, "setItem" | "removeItem"> = localStorage) {
  try { if (text) storage.setItem(draftKey(root), text); else storage.removeItem(draftKey(root)); } catch { /* stockage plein : le brouillon reste à l'écran */ }
}

/** Enregistre les discussions. Stockage plein : rien n'est effacé ni perdu, elles restent en mémoire et l'utilisateur est prévenu (une fois). */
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

/** Renomme une discussion (nom vide : inchangé). */
export function renameChat(data: AiChats, id: string, title: string): AiChats {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!t) return data;
  return { ...data, chats: data.chats.map((c) => (c.id === id ? { ...c, title: t } : c)) };
}

export function deleteChat(data: AiChats, id: string): AiChats {
  const chats = data.chats.filter((c) => c.id !== id);
  return { chats, current: data.current === id ? (chats[0]?.id ?? null) : data.current };
}

/** Titre d'une discussion : le début de la première question. */
export function chatTitle(first: string): string {
  const t = first.replace(/\s+/g, " ").trim();
  return t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t;
}

/** Ajoute un message à une discussion ; la discussion remonte en tête de liste. */
export function addMsg(data: AiChats, id: string, msg: AiMsg, now = Date.now()): AiChats {
  const chat = data.chats.find((c) => c.id === id);
  if (!chat) return data;
  const next: AiChat = { ...chat, msgs: [...chat.msgs, msg], updated: now, title: chat.title || (msg.role === "user" ? chatTitle(msg.content) : "") };
  return { chats: [next, ...data.chats.filter((c) => c.id !== id)], current: data.current };
}

/** Messages à envoyer : sans les erreurs affichées, les plus récents, en commençant par une question. */
export function toSend(msgs: AiMsg[]): { role: string; content: string; files?: string[] }[] {
  // Question arrêtée avant la réponse : l'IA le sait, pour ne pas y répondre en plus de la nouvelle.
  const marked = msgs.map((m, i) => (m.role === "user" && msgs[i + 1]?.stopped ? { ...m, content: `${m.content}\n[Demande arrêtée par l'utilisateur avant la réponse : n'y réponds pas, sauf si la suite s'y rapporte.]` } : m));
  let out = marked.filter((m) => !m.error).slice(-SENT_MSGS);
  while (out.length && out[0]!.role !== "user") out = out.slice(1);
  const last = out.length - 1;
  // Questions restées sans réponse (arrêt, erreur) : leurs pièces jointes n'ont pas été lues, elles repartent avec la dernière.
  let first = last;
  while (first > 0 && out[first - 1]!.role === "user") first--;
  const unread = [...new Set(out.slice(Math.max(first, 0)).flatMap((m) => m.files ?? []))].slice(-5);
  return out.map((m, i) => {
    const old = i < out.length - FULL_MSGS;
    const content = m.role === "assistant" && (old || m.local) ? shortReply(m) : m.content;
    // Pièces jointes : toujours avec la dernière question (voir `earlierFiles` pour celles d'avant).
    if (i === last && unread.length) return { role: m.role, content, files: unread };
    if (m.files?.length && i < first) {
      const names = m.files.map((f) => f.split(/[\\/]/).pop()).join(", ");
      return { role: m.role, content: `${content}\n[Pièce(s) jointe(s) à cette question : ${names}]` };
    }
    return { role: m.role, content };
  });
}

/**
 * Pièces jointes des questions d'avant, à redonner avec la dernière : l'IA ne se souvient de rien entre deux questions.
 * Sans elles, elle cherchait en vain dans le projet un PDF « déjà lu » (8 minutes perdues, vu le 16.12.2026).
 */
export function earlierFiles(msgs: AiMsg[], now: string[] = []): string[] {
  const all = [...new Set(msgs.filter((m) => !m.error).slice(-SENT_MSGS).flatMap((m) => (m.role === "user" ? m.files ?? [] : [])))];
  const room = 5 - now.length;
  return room > 0 ? all.filter((f) => !now.includes(f)).slice(-room) : [];
}

// ───────────── clic droit sur une sélection ─────────────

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
/** Plus long que cela, le passage est coupé (il est de toute façon dans le fichier joint). */
export const SELECTION_MAX = 8000;

/** Question envoyée à l'IA pour un passage sélectionné (le passage suit, entre ```). */
export function selectionQuestion(a: SelectionAction, s: { file: string; text: string; line1: number; line2: number }, tr: (k: string, v: Record<string, string | number>) => string): string {
  const head = tr(SELECTION_ASK[a], { file: s.file, a: s.line1, b: s.line2 });
  const body = s.text.length > SELECTION_MAX ? s.text.slice(0, SELECTION_MAX) + "\n…" : s.text;
  return `${head}\n\`\`\`typst\n${body}\n\`\`\`${a === "other" ? "\n" : ""}`;
}

/** Change l'état d'une modification proposée (message n° `msg` de la discussion, `count` modifications en tout). */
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

/** Note de quoi annuler la modification n° `edit` du message n° `msg` (juste avant de l'appliquer). */
export function setUndo(data: AiChats, id: string, msg: number, edit: number, undo: UndoInfo | null): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id !== id || !c.msgs[msg] ? c : { ...c, msgs: c.msgs.map((m, i) => {
    if (i !== msg) return m;
    const list = Array.from({ length: Math.max(m.undo?.length ?? 0, edit + 1) }, (_, k) => m.undo?.[k] ?? null);
    list[edit] = undo;
    return { ...m, undo: list };
  }) })) };
}

/** Range le résultat de la compilation d'essai des modifications du message n° `msg`. */
export function setChecks(data: AiChats, id: string, msg: number, checks: (EditCheck | undefined)[]): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id !== id || !c.msgs[msg] ? c : { ...c, msgs: c.msgs.map((m, i) => (i === msg ? { ...m, checks } : m)) })) };
}

/** Retire le dernier message s'il s'agit d'une erreur (avant de réessayer). */
export function dropLastError(data: AiChats, id: string): AiChats {
  return { ...data, chats: data.chats.map((c) => (c.id === id && c.msgs.at(-1)?.error ? { ...c, msgs: c.msgs.slice(0, -1) } : c)) };
}

// ───────────── réponses : texte et blocs de code ─────────────

export type Part = { type: "text"; text: string } | { type: "code"; lang: string; code: string };

/** Sépare une réponse en texte et en blocs ```code```. Un bloc non fermé va jusqu'à la fin. */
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

/** Emplacement d'un NOUVEAU fichier de consignes pour l'IA. */
export { INSTRUCTIONS_FILE, findInstructions, isInstructionsFile } from "./instructions";
