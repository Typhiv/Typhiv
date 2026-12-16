// Modifications mal emballées par l'IA. Le Typst est plein de guillemets (`P_"fr"`) : de petits modèles oublient de les
// protéger, la liste n'est alors plus du JSON. Vu avec NVIDIA (16.12.2026) : cinq bonnes corrections refusées comme « vides »,
// puis trois minutes perdues à chercher l'erreur. On relit la liste grâce aux noms de ses champs.

export type LooseChange = { file: string; old: string; new: string; why: string };
const KEY = /"(file|old|new|why)"\s*:\s*"/g;
/** Fin d'une valeur : un guillemet suivi d'un autre champ, ou de la fin de la modification. */
const END = /"\s*(?:,\s*"(?:file|old|new|why)"\s*:|,?\s*\}\s*(?:,\s*\{|,?\s*\]|$))/g;

const unescape = (s: string) => s.replace(/\\(?:u([0-9a-fA-F]{4})|(["\\/nrt]))/g, (_, u: string | undefined, c: string) =>
  u ? String.fromCharCode(parseInt(u, 16)) : c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c);

/** La liste des modifications, quelle que soit sa forme. [] : rien de sûr (jamais une partie seulement de la liste). */
export function readChanges(v: unknown): Record<string, unknown>[] {
  const list = (x: unknown) => (Array.isArray(x) ? x : x && typeof x === "object" ? [x] : []).filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && !Array.isArray(c));
  if (typeof v !== "string") return list(v);
  try {
    const j = JSON.parse(v) as unknown;
    if (typeof j !== "string") return list(j);
  } catch { /* guillemets oubliés : lecture souple */ }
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

/** Arguments de `propose_changes` écrits d'un bloc (« {"changes": […], "message": "…"} »), même abîmés. null : ce n'en est pas. */
export function readProposal(raw: string): { changes: Record<string, unknown>[]; message: string } | null {
  const at = raw.search(/"changes"\s*:\s*\[/);
  if (at < 0) return null;
  const changes = readChanges(raw.slice(raw.indexOf("[", at)).replace(/\]\s*,\s*"message"[\s\S]*$/, "]"));
  const said = /"message"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"changes"|\}\s*(?:`{3}\s*)?$)/.exec(raw);
  return changes.length ? { changes, message: said ? unescape(said[1]!) : "" } : null;
}
