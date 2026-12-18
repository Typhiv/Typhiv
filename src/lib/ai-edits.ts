// Modifications proposées par l'IA : blocs
//   <<<<<<< chemin/du/fichier.typ
//   passage actuel
//   =======
//   nouveau passage
//   >>>>>>>
// Rien n'est appliqué sans l'accord de l'utilisateur (Accepter / Refuser, ou tout d'un coup).

export interface AiEdit {
  file: string; search: string; replace: string;
  /** Pourquoi l'IA propose cette modification (la phrase écrite juste avant son bloc), si elle l'a dit. */
  why?: string;
}
/** todo : en attente ; ok : acceptée ; no : refusée ; missing / ambiguous : passage introuvable ou présent plusieurs fois. */
/** undone : acceptée, puis annulée avec « Annuler ». */
export type EditState = "todo" | "ok" | "no" | "missing" | "ambiguous" | "undone";

const BLOCK = /^<{7}[ \t]*([^\n]*?)[ \t]*\r?\n([\s\S]*?)^={7}[ \t]*\r?\n([\s\S]*?)^>{7}[^\n]*$/gm;

/** Le nom désigne-t-il un dossier d'historique Git ? Windows ignore la casse et les points ou espaces finaux. */
const isGitDir = (part: string) => part.replace(/[. ]+$/, "").toLowerCase() === ".git";

/**
 * Chemin proposé par l'IA → chemin du projet, ou null s'il sort du projet ou vise un historique Git. Un `.git` est refusé
 * à n'importe quel niveau (un sous-dossier peut être lui-même un dépôt, par exemple un modèle cloné). Les deux-points
 * sont refusés : sous Windows ils désignent un lecteur (« c: ») ou un flux caché d'un fichier (« a.typ:x »).
 */
export function cleanPath(raw: string): string | null {
  const p = raw.trim().replace(/^[`"'*]+|[`"'*]+$/g, "").replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  if (!p || p.startsWith("/") || p.includes(":")) return null;
  const parts = p.split("/");
  if (parts.some((x) => x === ".." || x === "" || x === "." || isGitDir(x))) return null;
  return p;
}

const dropLastNewline = (s: string) => s.replace(/\r?\n$/, "");

const WHY = /^\s*(?:[-*]\s+)?(?:\*\*|__)?(?:pourquoi|raison|why|reason|warum|grund)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*/i;

/**
 * Le « pourquoi » d'un bloc : le dernier paragraphe écrit juste avant lui (de préférence « Pourquoi : … »). Une phrase
 * d'introduction (« Voici les modifications : ») n'en est pas un. Renvoie aussi le texte restant, sans ce paragraphe ;
 * une ligne ``` juste avant le bloc (l'IA entoure parfois ses blocs de ```) est laissée en place.
 */
function takeWhy(before: string): { rest: string; why?: string } {
  const fence = /(\r?\n[ \t]*```[\w-]*[ \t]*)?\s*$/.exec(before)!;
  const core = before.slice(0, fence.index);
  // Début du dernier paragraphe : après la dernière ligne vide ou la dernière ligne ``` (fin du bloc précédent).
  let start = 0;
  for (const m of core.matchAll(/\r?\n[ \t]*\r?\n|^[ \t]*```[^\n]*$/gm)) start = m.index! + m[0].length;
  const last = core.slice(start).trim();
  if (!last || last.length > 600) return { rest: before };
  const tagged = WHY.test(last);
  if (!tagged && (last.length > 300 || /[:：]$/.test(last) || /^#/.test(last))) return { rest: before };
  const why = last.replace(WHY, "").replace(/\s*\n\s*/g, " ").trim();
  if (!why) return { rest: before };
  return { rest: core.slice(0, start) + "\n" + before.slice(fence.index), why };
}

/** Sépare une réponse en texte d'explication et en modifications proposées (chacune avec son « pourquoi » s'il y en a un). */
export function parseEdits(src: string): { text: string; edits: AiEdit[] } {
  const edits: AiEdit[] = [];
  let text = "";
  let last = 0;
  for (const m of src.matchAll(BLOCK)) {
    const [all, file, search, replace] = m as unknown as [string, string, string, string];
    const before = src.slice(last, m.index!);
    last = m.index! + all.length;
    const f = cleanPath(file);
    if (!f) { text += before + all; continue; } // chemin refusé : le bloc reste affiché tel quel
    const { rest, why } = takeWhy(before);
    text += rest;
    edits.push({ file: f, search: dropLastNewline(search), replace: dropLastNewline(replace), ...(why ? { why } : {}) });
  }
  text += src.slice(last);
  // Blocs ``` restés vides (l'IA a entouré ses modifications de ```), lignes vides en trop.
  const clean = text.replace(/^[ \t]*```[\w-]*[ \t]*\r?\n(?:[ \t]*\r?\n)*[ \t]*```[ \t]*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text: clean, edits };
}

/** Ajouté par le moteur à la fin d'une réponse coupée par le service (même texte que `CUT_MARK` dans ai.rs). */
export const CUT_MARK = "[[typhive:reponse-coupee]]";

/** Réponse sans la marque « coupée » ni le bloc resté inachevé (il n'est pas valable), et l'était-elle ? */
export function takeCut(reply: string): { text: string; cut: boolean } {
  const at = reply.lastIndexOf(CUT_MARK);
  if (at < 0 || reply.slice(at + CUT_MARK.length).trim()) return { text: reply, cut: false };
  const body = reply.slice(0, at).trimEnd();
  let open = -1;
  for (const m of body.matchAll(/^(<{7}|>{7})/gm)) open = m[1]![0] === "<" ? m.index! : -1;
  return { text: (open < 0 ? body : takeWhy(body.slice(0, open)).rest).trim(), cut: true };
}

/**
 * Ligne comparée « à l'œil », comme la recopie une IA : espaces (même insécables) réduits à un seul, espaces autour de « » ignorés,
 * apostrophes et guillemets typographiques confondus avec les droits, « … » avec « ... ».
 */
export const looseLine = (l: string) => l
  .replace(/[\u00a0\u202f\u2007\u2009\t ]+/g, " ")
  .replace(/«\s*/g, "«").replace(/\s*»/g, "»")
  .replace(/[’‘ʼ]/g, "'").replace(/[“”„]/g, '"').replace(/…/g, "...")
  .trim();

/**
 * Où se trouve le passage `search` dans `text`, du plus strict au plus tolérant : exact ; puis ligne à ligne sans les espaces
 * en bord de ligne ; puis « à l'œil » (voir `looseLine`) en ignorant les lignes vides. Seul un endroit unique est retenu.
 */
export function locate(text: string, search: string): { from: number; to: number } | "missing" | "ambiguous" {
  if (!search.trim()) return "missing";
  const first = text.indexOf(search);
  if (first >= 0) return text.indexOf(search, first + 1) >= 0 ? "ambiguous" : { from: first, to: first + search.length };
  const want = search.replace(/\r/g, "").split("\n").map((l) => l.trim());
  while (want.length && !want[want.length - 1]) want.pop();
  while (want.length && !want[0]) want.shift();
  if (!want.length) return "missing";
  const lines: { start: number; end: number; t: string }[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    lines.push({ start: pos, end: pos + raw.replace(/\r$/, "").length, t: raw.trim() });
    pos += raw.length + 1;
  }
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (want.every((w, k) => lines[i + k]!.t === w)) hits.push(i);
  }
  if (hits.length > 1) return "ambiguous";
  if (hits.length === 1) {
    const i = hits[0]!;
    return { from: lines[i]!.start, to: lines[i + want.length - 1]!.end };
  }
  // Dernier essai : l'IA a changé des espaces, des guillemets ou des lignes vides en recopiant.
  const loose = want.map(looseLine).filter(Boolean);
  const full = lines.filter((l) => l.t).map((l) => ({ ...l, t: looseLine(l.t) }));
  const near: number[] = [];
  for (let i = 0; i + loose.length <= full.length; i++) {
    if (loose.every((w, k) => full[i + k]!.t === w)) near.push(i);
  }
  if (near.length === 0) return "missing";
  if (near.length > 1) return "ambiguous";
  const i = near[0]!;
  return { from: full[i]!.start, to: full[i + loose.length - 1]!.end };
}

/**
 * Chemin du projet le plus proche de celui donné par l'IA, quand celui-ci n'existe pas (l'IA devine parfois le dossier) :
 * même nom à la casse près, puis même nom de fichier dans un autre dossier s'il n'y en a qu'un. Sinon, inchangé.
 */
export function matchPath(file: string, files: string[]): string {
  if (files.includes(file)) return file;
  const low = file.toLowerCase();
  const same = files.filter((f) => f.toLowerCase() === low);
  if (same.length === 1) return same[0]!;
  const base = low.split("/").pop()!;
  const byName = files.filter((f) => f.toLowerCase().split("/").pop() === base);
  return byName.length === 1 ? byName[0]! : file;
}

/**
 * Fichier visé par une CRÉATION (première partie vide) : seulement le même chemin, à la casse près (Windows ne fait pas la différence).
 * Un fichier du même nom dans un autre dossier n'est pas celui que l'IA veut créer.
 */
export function samePath(file: string, files: string[]): string {
  if (files.includes(file)) return file;
  const same = files.filter((f) => f.toLowerCase() === file.toLowerCase());
  return same.length === 1 ? same[0]! : file;
}

const appendAt = (text: string, add: string) => ({ from: text.length, to: text.length, insert: (text === "" || text.endsWith("\n") ? "" : "\n") + add });

/**
 * Où placer une modification dans un texte. Première partie vide : ajout à la fin. Une suppression dont le passage est
 * introuvable reste « introuvable » : on n'écrit jamais dans le fichier un texte que l'IA voulait enlever. (Les blocs remplis à
 * l'envers par certains modèles sont réécrits en ajout avant l'affichage, par `correctEdits`.)
 */
export function placeEdit(text: string, e: AiEdit): { from: number; to: number; insert: string } | "missing" | "ambiguous" {
  if (!e.search.trim()) return appendAt(text, e.replace);
  const r = locate(text, e.search);
  if (typeof r === "string") return r;
  return { from: r.from, to: r.to, insert: e.replace };
}

/** Texte utile d'une modification (à copier ou insérer à la main) : le nouveau passage, ou le seul passage donné. */
export const usefulText = (e: AiEdit) => (e.replace.trim() ? e.replace : e.search);

/** Applique une modification à un texte (null : le fichier n'existe pas encore). */
export function applyEdit(text: string | null, e: AiEdit): { ok: true; text: string; from: number; to: number } | { ok: false; reason: "missing" | "ambiguous" } {
  if (text === null) return e.search.trim() ? { ok: false, reason: "missing" } : { ok: true, text: e.replace, from: 0, to: 0 };
  // Première partie vide sur un fichier existant : ajout à la fin.
  const r = placeEdit(text, e);
  if (typeof r === "string") return { ok: false, reason: r };
  return { ok: true, text: text.slice(0, r.from) + r.insert + text.slice(r.to), from: r.from, to: r.to };
}

/** Résumé de modifications : fichiers touchés, lignes ajoutées et retirées. */
export function editStat(edits: AiEdit[]): { files: number; add: number; del: number } {
  const lines = edits.flatMap(editLines);
  return { files: new Set(edits.map((e) => e.file)).size, add: lines.filter((l) => l.kind === "add").length, del: lines.filter((l) => l.kind === "del").length };
}

/** Lignes à afficher pour une modification : retirées (−) puis ajoutées (+), sans les lignes identiques autour. */
export function editLines(e: AiEdit): { kind: "del" | "add" | "same"; text: string }[] {
  const a = e.search ? e.search.split("\n") : [];
  const b = e.replace ? e.replace.split("\n") : [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out: { kind: "del" | "add" | "same"; text: string }[] = [];
  if (s > 0) out.push({ kind: "same", text: a[s - 1]! });
  for (const l of a.slice(s, ea)) out.push({ kind: "del", text: l });
  for (const l of b.slice(s, eb)) out.push({ kind: "add", text: l });
  if (ea < a.length) out.push({ kind: "same", text: a[ea]! });
  return out;
}

/** Une modification qui n'a pas pu être placée (passage absent ou présent plusieurs fois). */
export interface FailedEdit { file: string; search: string; state: "missing" | "ambiguous" | "inverted" }

type Tr = (s: string, vars?: Record<string, string>) => string;
const fill: Tr = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/**
 * Question renvoyée à l'IA pour qu'elle refasse ses modifications ratées (comme un agent qui se corrige).
 * L'IA reçoit de nouveau le contenu ACTUEL des fichiers avec la question : elle peut recopier le bon passage.
 */
export function fixQuestion(failed: FailedEdit[], tr: Tr = fill): string {
  const lines = failed.map((f) => {
    const first = f.search.split("\n").map((l) => l.trim()).find((l) => l) ?? "";
    const quote = first.length > 80 ? first.slice(0, 79) + "…" : first;
    if (f.state === "inverted") return "- " + tr("{file} : « {quote} » n'est pas dans ce fichier, mais ton nouveau texte y est déjà. Si tu as mis les deux parties à l'envers, remets le texte ACTUEL en haut et ta version en bas ; si la faute n'existe pas, ne propose rien pour ce passage.", { file: f.file, quote });
    return "- " + tr(f.state === "missing"
      ? "{file} : le passage « {quote} » n'existe pas dans ce fichier."
      : "{file} : le passage « {quote} » se trouve plusieurs fois dans ce fichier.", { file: f.file, quote });
  });
  return [
    tr("Ces modifications n'ont pas pu être appliquées :"),
    ...lines,
    tr("Relis le contenu actuel de ces fichiers et refais seulement ces modifications, en recopiant exactement un passage qui existe une seule fois. N'invente pas de texte."),
  ].join("\n");
}

/**
 * Où montrer une modification dans le texte actuel du fichier : le nouveau passage si elle a été acceptée,
 * sinon l'ancien. Si ce passage n'est plus là (ou s'y trouve plusieurs fois), son autre version ; sinon null.
 */
export function showAt(text: string, e: AiEdit, accepted: boolean): number | null {
  const tries = accepted ? [e.replace, e.search] : [e.search, e.replace];
  for (const s of tries) {
    if (!s.trim()) continue;
    const r = locate(text, s);
    if (typeof r !== "string") return r.from;
  }
  return null;
}

// ───────────────────────── rattrapage des modifications mal placées par l'IA ─────────────────────────

/** Écart entre deux textes (nombre de caractères à changer), calculé sur deux lignes de mémoire seulement. */
function distance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Correction inutile : le passage « à corriger » n'est nulle part, mais le texte proposé est déjà dans le fichier (l'IA a inventé
 * une faute, ou mis le texte actuel à la place du nouveau). Un simple raccourci du passage cité ne compte pas.
 */
export function alreadyThere(text: string, e: AiEdit): boolean {
  const neu = looseLine(e.replace), old = looseLine(e.search);
  if (neu.length < 12 || !old) return false;
  if (neu === old) return true;
  return locate(text, e.search) === "missing" && !old.includes(neu) && locate(text, e.replace) !== "missing";
}

/**
 * Le texte du haut est introuvable et celui du bas est déjà dans le fichier : l'IA a-t-elle mis les deux À L'ENVERS (« swapped » :
 * une vraie modification, à remettre dans le bon sens), ou inventé une faute (« useless ») ? Sa phrase « Pourquoi » le dit souvent :
 * « corriger « ancien » en « nouveau » ». Sinon « unsure » : on ne devine pas. null : rien de tout cela.
 */
export function upsideDown(text: string, e: AiEdit): "swapped" | "useless" | "unsure" | null {
  if (!alreadyThere(text, e)) return null;
  const old = looseLine(e.search), neu = looseLine(e.replace);
  if (old === neu) return "useless";
  const quoted = [...looseLine(e.why ?? "").matchAll(/«([^»]+)»|"([^"]+)"|`([^`]+)`/g)].map((m) => (m[1] ?? m[2] ?? m[3])!.trim()).filter(Boolean);
  // Mot entier : « se trouve » est aussi le début de « se trouvent ».
  const has = (s: string, w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(s);
  const side = quoted.map((w) => (has(old, w) && !has(neu, w) ? "top" : has(neu, w) && !has(old, w) ? "bottom" : "")).filter(Boolean);
  if (side[0] === "top" && side[1] === "bottom") return "useless";
  if (side[0] === "bottom" && side[1] === "top") return "swapped";
  return "unsure";
}

/**
 * Blocs « ancien / nouveau » qui font passer un fichier de `before` à `after` : un par groupe de lignes changées (elles restent
 * à leur place : les corrections de Typhiv n'ajoutent presque jamais de ligne), chacun assez long pour n'exister qu'une fois.
 */
export function changeBlocks(file: string, before: string, after: string, why: string): string {
  const a = before.split("\n"), b = after.split("\n");
  const groups: [number, number, number, number][] = [];
  if (a.length === b.length) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { const g = groups.at(-1); if (g && i - g[1] <= 1) g[1] = g[3] = i + 1; else groups.push([i, i + 1, i, i + 1]); }
  } else {
    let s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    // Une ligne de plus : un ajout pur n'aurait rien à remplacer.
    if (s + e >= a.length) { if (s) s--; else e--; }
    groups.push([s, a.length - e, s, b.length - e]);
  }
  return groups.map(([s, e, s2, e2]) => {
    const once = () => { const x = a.slice(s, e).join("\n"); const i = before.indexOf(x); return !!x.trim() && before.indexOf(x, i + 1) < 0; };
    while (!once() && (s > 0 || e < a.length)) { if (s > 0) { s--; s2--; } else { e++; e2++; } }
    return `Pourquoi : ${why}\n<<<<<<< ${file}\n${a.slice(s, e).join("\n")}\n=======\n${b.slice(s2, e2).join("\n")}\n>>>>>>>`;
  }).join("\n\n");
}

/** Phrases d'une ligne, avec leur place. */
function sentences(line: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let at = 0;
  for (const m of line.matchAll(/[.!?…][»")\]]*\s+/g)) { out.push({ from: at, to: m.index! + m[0].trimEnd().length }); at = m.index! + m[0].length; }
  if (at < line.length) out.push({ from: at, to: line.trimEnd().length });
  return out;
}

/** Ressemblance de 0 (rien à voir) à 1 (identiques). */
export const similarity = (a: string, b: string) => (a || b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 1);

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));

/**
 * Passage qui ressemble beaucoup à \`search\` (l'IA l'a mal recopié : une formule réécrite, un mot changé, une ligne en plus ou
 * en moins). Prudent : il faut au moins 80 % de ressemblance, et nettement plus que tout autre endroit du fichier.
 */
export function fuzzyLocate(text: string, search: string): { from: number; to: number } | null {
  const r = fuzzy(text, search);
  return r && !r.rival ? { from: r.from, to: r.to } : null;
}

/** Le passage le plus ressemblant ; `rival` : un autre endroit lui ressemble presque autant (on ne devine pas lequel). */
function fuzzy(text: string, search: string): { from: number; to: number; rival: boolean } | null {
  const want = search.replace(/\r/g, "").split("\n").map(looseLine).filter(Boolean);
  const target = want.join("\n");
  if (!want.length || want.length > 40 || target.length > 4000 || target.length < 12) return null;
  const lines: { start: number; end: number; t: string }[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    const t = looseLine(raw);
    if (t) lines.push({ start: pos, end: pos + raw.replace(/\r$/, "").length, t });
    pos += raw.length + 1;
  }
  const wantWords = words(target);
  // 1. Tri rapide par mots en commun, 2. vraie ressemblance caractère par caractère sur les meilleurs candidats.
  const cands: { i: number; n: number; quick: number }[] = [];
  for (const n of [want.length, want.length - 1, want.length + 1]) {
    if (n < 1) continue;
    for (let i = 0; i + n <= lines.length; i++) {
      const w = words(lines.slice(i, i + n).map((l) => l.t).join("\n"));
      let common = 0;
      for (const x of w) if (wantWords.has(x)) common++;
      const union = w.size + wantWords.size - common;
      cands.push({ i, n, quick: union ? common / union : 0 });
    }
  }
  cands.sort((a, b) => b.quick - a.quick);
  const scored = cands.slice(0, 6).map((c) => ({ ...c, sim: similarity(target, lines.slice(c.i, c.i + c.n).map((l) => l.t).join("\n")) }));
  scored.sort((a, b) => b.sim - a.sim);
  const best = scored[0];
  // Une ligne Typst est souvent un paragraphe entier : l'IA n'en cite qu'une phrase ou deux.
  const part = want.length === 1 ? fuzzySentence(text, lines, want[0]!) : null;
  if (part && part.sim > (best?.sim ?? 0)) return { from: part.from, to: part.to, rival: part.rival };
  if (!best || best.sim < 0.8) return null;
  // Un autre endroit presque aussi ressemblant (et qui ne chevauche pas le premier) : on ne devine pas.
  const rival = scored.find((c) => c !== best && (c.i + c.n <= best.i || c.i >= best.i + best.n));
  return { from: lines[best.i]!.start, to: lines[best.i + best.n - 1]!.end, rival: !!rival && rival.sim > best.sim - 0.1 };
}

const REMOVAL = /supprim|suppression|enl[eè]v|retir|effac|en trop|inutile|superflu|redondan|doublon|en double|répét|\bdelet|\bremov|redundan|duplicat|unnecessary|lösch|entfern|überflüssig|doppelt/i;

/**
 * Bloc sans nouveau texte dont le passage est introuvable : l'IA voulait-elle SUPPRIMER un passage (mal recopié, ou déjà parti),
 * plutôt qu'ajouter un texte mis du mauvais côté ? Oui si sa raison le dit, si un passage du fichier y ressemble, ou si au moins
 * la moitié de ces lignes y sont déjà.
 */
export function isLostRemoval(text: string, e: AiEdit): boolean {
  if (REMOVAL.test(e.why ?? "") || fuzzy(text, e.search)) return true;
  const here = new Set(text.split("\n").map(looseLine));
  const want = e.search.split("\n").map(looseLine).filter(Boolean);
  const size = (l: string[]) => l.reduce((n, x) => n + x.length, 0);
  return size(want.filter((l) => here.has(l))) * 2 >= size(want);
}

/** Même recherche à l'intérieur des lignes : une ou plusieurs phrases qui se suivent (85 % de ressemblance au moins). */
function fuzzySentence(text: string, lines: { start: number; end: number }[], want: string): { from: number; to: number; sim: number; rival: boolean } | null {
  const n = sentences(want).length;
  const wantWords = words(want);
  const cands: { from: number; to: number; quick: number }[] = [];
  for (const l of lines) {
    const parts = sentences(text.slice(l.start, l.end));
    for (let i = 0; i + n <= parts.length; i++) {
      const from = l.start + parts[i]!.from, to = l.start + parts[i + n - 1]!.to;
      const w = words(text.slice(from, to));
      let common = 0;
      for (const x of w) if (wantWords.has(x)) common++;
      cands.push({ from, to, quick: common / Math.max(1, w.size + wantWords.size - common) });
    }
  }
  cands.sort((a, b) => b.quick - a.quick);
  const scored = cands.slice(0, 6).map((c) => ({ ...c, sim: similarity(want, looseLine(text.slice(c.from, c.to))) })).sort((a, b) => b.sim - a.sim);
  const best = scored[0];
  if (!best || best.sim < 0.85) return null;
  return { ...best, rival: scored.some((c) => c !== best && (c.to <= best.from || c.from >= best.to) && c.sim > best.sim - 0.1) };
}

/** Réponse de l'IA où le bloc de modification n° \`index\` vise un autre fichier et/ou cite un autre passage actuel. */
export function rewriteEdit(src: string, index: number, patch: { file?: string; search?: string; replace?: string }): string {
  let n = -1;
  return src.replace(BLOCK, (all, file: string, search: string, replace: string) => {
    if (!cleanPath(file)) return all;
    n++;
    if (n !== index) return all;
    const s = patch.search === undefined ? search : patch.search ? patch.search + "\n" : "";
    const r = patch.replace === undefined ? replace : patch.replace ? patch.replace + "\n" : "";
    return `<<<<<<< ${patch.file ?? file}\n${s}=======\n${r}>>>>>>>`;
  });
}

/** Réponse de l'IA sans certaines de ses modifications (bloc et « Pourquoi : … » retirés). */
export function removeEdits(src: string, indexes: number[]): string {
  let out = "", last = 0, n = -1;
  for (const m of src.matchAll(BLOCK)) {
    const before = src.slice(last, m.index!);
    last = m.index! + m[0].length;
    if (cleanPath(m[1]!)) n++;
    out += cleanPath(m[1]!) && indexes.includes(n) ? takeWhy(before).rest : before + m[0];
  }
  return (out + src.slice(last)).replace(/\n{3,}/g, "\n\n").trim();
}

/** Ce que Typhiv a corrigé dans une réponse : modification déplacée vers le bon fichier, ou passage retrouvé à peu près. */
export interface EditFix { edit: number; kind: "moved" | "approx" | "reversed" | "swapped"; from?: string }

/**
 * Corrige une réponse de l'IA avant de l'afficher, quand c'est sûr :
 * - passage absent du fichier nommé, mais présent une seule fois dans UN autre fichier du projet (l'IA a cru qu'il fallait modifier
 *   le fichier ouvert) : la modification vise ce fichier-là ;
 * - passage mal recopié mais très ressemblant à un seul endroit du fichier : le vrai texte remplace la copie (la partie rouge
 *   montre alors exactement ce qui sera remplacé, à vérifier avant d'accepter).
 * - bloc « à l'envers » (nouveau texte au-dessus de =======, rien en dessous, et rien de tel dans le fichier) : réécrit comme un
 *   ajout à la fin du fichier, pour que le panneau le montre en vert, comme l'éditeur, au lieu de le barrer en rouge. Une
 *   suppression mal recopiée n'en est pas un (voir `isLostRemoval`) : elle reste « introuvable », et l'IA peut la refaire.
 * Sinon, rien ne change (la modification sera marquée « introuvable »).
 */
export async function correctEdits(content: string, files: string[], read: (file: string) => Promise<string | null>): Promise<{ content: string; fixes: EditFix[] }> {
  const cache = new Map<string, Promise<string | null>>();
  const get = (f: string) => { if (!cache.has(f)) cache.set(f, read(f).catch(() => null)); return cache.get(f)!; };
  const ext = (f: string) => f.toLowerCase().split(".").pop() ?? "";
  const fixes: EditFix[] = [];
  let out = content;
  const edits = parseEdits(content).edits;
  for (const [i, raw] of edits.entries()) {
    if (!raw.search.trim()) continue;
    const e = { ...raw, file: matchPath(raw.file, files) };
    const text = files.includes(e.file) ? await get(e.file) : null;
    // Trouvé (même plusieurs fois) dans le fichier nommé : rien à rattraper.
    if (text !== null && locate(text, e.search) !== "missing") continue;
    // Le texte proposé est déjà en place : rien à rattraper (et surtout pas « à peu près »).
    if (text !== null && alreadyThere(text, e)) {
      if (upsideDown(text, e) === "swapped") {
        out = rewriteEdit(out, i, { file: e.file, search: e.replace, replace: e.search });
        fixes.push({ edit: i, kind: "swapped" });
      }
      continue;
    }
    const others: string[] = [];
    for (const f of files) {
      if (f === e.file || ext(f) !== ext(e.file)) continue;
      const t = await get(f);
      if (t !== null && typeof locate(t, e.search) !== "string") others.push(f);
    }
    if (others.length === 1) {
      out = rewriteEdit(out, i, { file: others[0] });
      fixes.push({ edit: i, kind: "moved", from: e.file });
      continue;
    }
    // Rien en dessous de ======= : jamais de rapprochement « à peu près » (il ferait supprimer un passage ressemblant).
    if (!e.replace.trim()) {
      if (text !== null && !isLostRemoval(text, e)) {
        out = rewriteEdit(out, i, { file: e.file, search: "", replace: e.search });
        fixes.push({ edit: i, kind: "reversed" });
      }
      continue;
    }
    const z = text !== null ? fuzzyLocate(text, e.search) : null;
    if (z) {
      out = rewriteEdit(out, i, { file: e.file, search: text!.slice(z.from, z.to) });
      fixes.push({ edit: i, kind: "approx" });
    }
  }
  return { content: out, fixes };
}
