// Answers of the AI services about the saved keys: asked once a day at most, and again when a key changes. Kept on this computer (yes or no, never the key).
import { api } from "../api";
import type { AiPreset, KeyCheck } from "./ai";

const AT = "typhive-ia-cles", DAY = 86_400_000;
type Saved = Record<string, { check: KeyCheck; at: number; base: string }>;
const read = (): Saved => { try { const v = JSON.parse(localStorage.getItem(AT) ?? "{}") as unknown; return v && typeof v === "object" && !Array.isArray(v) ? v as Saved : {}; } catch { return {}; } };
const write = (s: Saved) => { try { localStorage.setItem(AT, JSON.stringify(s)); } catch { /* asked again next time */ } };
const asked = new Map<string, Promise<KeyCheck>>();

/** To be called when a key is saved or erased. */
export function forgetKeyCheck(id: string) { const s = read(); delete s[id]; write(s); asked.delete(id); }

export function checkKey(p: AiPreset, base: string): Promise<KeyCheck> {
  const old = read()[p.id];
  if (old && old.base === base && old.check === "ok" && Date.now() - old.at < DAY) return Promise.resolve("ok");
  const going = asked.get(p.id);
  if (going) return going;
  const job = api.aiKeyCheck(p.id, p.kind as "openai", base || null).catch((): KeyCheck => "unknown").then((check) => {
    if (asked.get(p.id) !== job) return check; // the key changed meanwhile
    asked.delete(p.id);
    if (check !== "unknown") write({ ...read(), [p.id]: { check, at: Date.now(), base } });
    // Overloaded service: what it said before stays true.
    return check === "unknown" && old?.check === "ok" && old.base === base ? "ok" : check;
  });
  asked.set(p.id, job);
  return job;
}
