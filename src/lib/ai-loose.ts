// Changes badly wrapped by the AI. Typst is full of quotes (`P_"fr"`): small models forget to escape
// them, and the list is then no longer JSON. Seen with NVIDIA (16 Dec 2026): five good corrections refused as "empty",
// then three minutes lost looking for the error. The list is read again thanks to the names of its fields.

export type LooseChange = { file: string; old: string; new: string; why: string };
const KEY = /"(file|old|new|why)"\s*:\s*"/g;
/** End of a value: a quote followed by another field, or by the end of the change. */
const END = /"\s*(?:,\s*"(?:file|old|new|why)"\s*:|,?\s*\}\s*(?:,\s*\{|,?\s*\]|$))/g;

const unescape = (s: string) => s.replace(/\\(?:u([0-9a-fA-F]{4})|(["\\/nrt]))/g, (_, u: string | undefined, c: string) =>
  u ? String.fromCharCode(parseInt(u, 16)) : c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c);

/** The list of changes, whatever its form. []: nothing certain (never only part of the list). */
export function readChanges(v: unknown): Record<string, unknown>[] {
  const list = (x: unknown) => (Array.isArray(x) ? x : x && typeof x === "object" ? [x] : []).filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && !Array.isArray(c));
  if (typeof v !== "string") return list(v);
  try {
    const j = JSON.parse(v) as unknown;
    if (typeof j !== "string") return list(j);
  } catch { /* forgotten quotes: tolerant reading */ }
  const out: Partial<LooseChange>[] = [];
  let cur: Partial<LooseChange> = {};
  KEY.lastIndex = 0;
  for (let m = KEY.exec(v); m; m = KEY.exec(v)) {
    const k = m[1] as keyof LooseChange, from = KEY.lastIndex;
    END.lastIndex = from;
    const e = END.exec(v);
    if (!e || k in cur) return [];
    cur[k] = unescape(v.slice(from, e.index));
    if (e[0].includes("}")) { out.push(cur); cur = {}; }
    KEY.lastIndex = e.index + 1;
  }
  const whole = !Object.keys(cur).length && out.every((c) => c.file && c.old !== undefined && c.new !== undefined);
  return whole ? out : [];
}

/** Arguments of `propose_changes` written in one block ("{"changes": […], "message": "…"}"), even damaged. null: it is not that. */
export function readProposal(raw: string): { changes: Record<string, unknown>[]; message: string } | null {
  const at = raw.search(/"changes"\s*:\s*\[/);
  if (at < 0) return null;
  const changes = readChanges(raw.slice(raw.indexOf("[", at)).replace(/\]\s*,\s*"message"[\s\S]*$/, "]"));
  const said = /"message"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"changes"|\}\s*(?:`{3}\s*)?$)/.exec(raw);
  return changes.length ? { changes, message: said ? unescape(said[1]!) : "" } : null;
}
