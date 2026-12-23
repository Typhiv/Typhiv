// Ce que l'IA pense et écrit, affiché pendant qu'elle travaille (évènement « ai-live » du moteur, voir ai_live.rs).
import { listen } from "@tauri-apps/api/event";

/** Morceau reçu. « start » : un essai commence (après une panne, par exemple), ce que l'essai d'avant avait écrit ne compte plus. */
export interface AiLiveEvent { id: string; kind: "start" | "thought" | "text" | "code"; text: string }
/** Passage affiché. « step » : une étape faite par Typhiv (lire un fichier, essayer les modifications…). */
export interface LivePart { kind: "thought" | "text" | "code" | "step"; text: string }
export interface LiveFlow { parts: LivePart[]; /** Nombre de passages avant l'appel en cours. */ mark: number; /** Dernier morceau reçu. */ heardAt: number }

/** Lettres gardées par passage : seule la fin est regardée. */
const KEEP = 12_000;

export const newFlow = (): LiveFlow => ({ parts: [], mark: 0, heardAt: 0 });
/** Un nouvel appel à l'IA commence : ce qui précède reste affiché. */
export function nextCall(f: LiveFlow) { f.mark = f.parts.length; }
export function addStep(f: LiveFlow, text: string) { f.parts.push({ kind: "step", text }); f.mark = f.parts.length; }

export function addLive(f: LiveFlow, e: Pick<AiLiveEvent, "kind" | "text">, now = Date.now()) {
  if (e.kind === "start") { f.parts.length = Math.min(f.parts.length, f.mark); return; }
  f.heardAt = now;
  const last = f.parts.at(-1);
  if (last?.kind === e.kind && f.parts.length > f.mark) last.text = cap(last.text + e.text, e.kind);
  else f.parts.push({ kind: e.kind, text: e.text });
}
/** Les arguments d'un outil doivent garder leur début, pour être lisibles ; ils sont raccourcis à l'affichage. */
const cap = (s: string, kind: LivePart["kind"]) => (kind !== "code" && s.length > KEEP ? "… " + s.slice(-KEEP).replace(/^\S*\s+/, "") : s);

const unescape = (s: string) => s.replace(/\\(?:u([0-9a-fA-F]{4})|([^u]))/g, (_, u: string | undefined, c: string) =>
  (u ? String.fromCharCode(parseInt(u, 16)) : c === "n" ? "\n" : c === "t" ? "  " : c === "r" ? "" : c)).replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, "");

/** Code que l'IA est en train d'écrire, lu dans les arguments (pas encore finis) de l'outil « propose_changes ». */
export function liveCode(json: string): string {
  const out: string[] = [];
  for (const m of json.matchAll(/"(file|new)"\s*:\s*"((?:[^"\\]|\\[^])*)/g)) {
    const s = unescape(m[2]!);
    if (s.trim()) out.push(m[1] === "file" ? `✎ ${s}` : s.trimEnd());
  }
  return out.join("\n");
}

/** Texte à afficher pour un passage ("" : rien à montrer). Les marques des blocs de modification deviennent lisibles. */
export function shown(p: LivePart): string {
  if (p.kind === "code") return liveCode(p.text).slice(-KEEP);
  return p.text.replace(/^<{7} ?(.*)$/gm, "✎ $1").replace(/^={7}\s*$/gm, "↓").replace(/^>{7}.*\n?/gm, "").replace(/^\s+/, "");
}

let started = false;
const hearers = new Set<(e: AiLiveEvent) => void>();
/** Donne un morceau reçu à tous ceux qui écoutent (discussion, relecture) ; chacun reconnaît ses propres demandes. */
export const tellLive = (e: AiLiveEvent) => hearers.forEach((f) => f(e));
/** Écoute ce que l'IA écrit (un seul branchement au moteur) ; sans effet hors de l'application. Renvoie de quoi arrêter. */
export function onAiLive(f: (e: AiLiveEvent) => void): () => void {
  hearers.add(f);
  if (!started) {
    started = true;
    try { void listen<AiLiveEvent>("ai-live", (e) => tellLive(e.payload)).catch(() => { started = false; }); } catch { started = false; }
  }
  return () => void hearers.delete(f);
}
