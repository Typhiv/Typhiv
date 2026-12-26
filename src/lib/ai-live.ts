// What the AI thinks and writes, displayed while it works (the engine's "ai-live" event, see ai_live.rs).
import { listen } from "@tauri-apps/api/event";

/** Piece received. "start": an attempt begins (after a failure, for example), what the previous attempt had written no longer counts. */
export interface AiLiveEvent { id: string; kind: "start" | "thought" | "text" | "code"; text: string }
/** Passage displayed. "step": a step done by Typhiv (reading a file, trying the changes…). */
export interface LivePart { kind: "thought" | "text" | "code" | "step"; text: string }
export interface LiveFlow { parts: LivePart[]; /** Number of passages before the current call. */ mark: number; /** Last piece received. */ heardAt: number }

/** Letters kept per passage: only the end is looked at. */
const KEEP = 12_000;

export const newFlow = (): LiveFlow => ({ parts: [], mark: 0, heardAt: 0 });
/** A new call to the AI begins: what comes before stays displayed. */
export function nextCall(f: LiveFlow) { f.mark = f.parts.length; }
export function addStep(f: LiveFlow, text: string) { f.parts.push({ kind: "step", text }); f.mark = f.parts.length; }

export function addLive(f: LiveFlow, e: Pick<AiLiveEvent, "kind" | "text">, now = Date.now()) {
  if (e.kind === "start") { f.parts.length = Math.min(f.parts.length, f.mark); return; }
  f.heardAt = now;
  const last = f.parts.at(-1);
  if (last?.kind === e.kind && f.parts.length > f.mark) last.text = cap(last.text + e.text, e.kind);
  else f.parts.push({ kind: e.kind, text: e.text });
}
/** The arguments of a tool must keep their start, to be readable; they are shortened when displayed. */
const cap = (s: string, kind: LivePart["kind"]) => (kind !== "code" && s.length > KEEP ? "… " + s.slice(-KEEP).replace(/^\S*\s+/, "") : s);

const unescape = (s: string) => s.replace(/\\(?:u([0-9a-fA-F]{4})|([^u]))/g, (_, u: string | undefined, c: string) =>
  (u ? String.fromCharCode(parseInt(u, 16)) : c === "n" ? "\n" : c === "t" ? "  " : c === "r" ? "" : c)).replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, "");

/** Code the AI is writing, read from the (not yet finished) arguments of the "propose_changes" tool. */
export function liveCode(json: string): string {
  const out: string[] = [];
  for (const m of json.matchAll(/"(file|new)"\s*:\s*"((?:[^"\\]|\\[^])*)/g)) {
    const s = unescape(m[2]!);
    if (s.trim()) out.push(m[1] === "file" ? `✎ ${s}` : s.trimEnd());
  }
  return out.join("\n");
}

/** Text to display for a passage ("": nothing to show). The markers of change blocks become readable. */
export function shown(p: LivePart): string {
  if (p.kind === "code") return liveCode(p.text).slice(-KEEP);
  return p.text.replace(/^<{7} ?(.*)$/gm, "✎ $1").replace(/^={7}\s*$/gm, "↓").replace(/^>{7}.*\n?/gm, "").replace(/^\s+/, "");
}

let started = false;
const hearers = new Set<(e: AiLiveEvent) => void>();
/** Gives a received piece to all those listening (discussion, review); each recognises its own requests. */
export const tellLive = (e: AiLiveEvent) => hearers.forEach((f) => f(e));
/** Listens to what the AI writes (a single connection to the engine); no effect outside the application. Returns a way to stop. */
export function onAiLive(f: (e: AiLiveEvent) => void): () => void {
  hearers.add(f);
  if (!started) {
    started = true;
    try { void listen<AiLiveEvent>("ai-live", (e) => tellLive(e.payload)).catch(() => { started = false; }); } catch { started = false; }
  }
  return () => void hearers.delete(f);
}
