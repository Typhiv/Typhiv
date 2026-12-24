// Réunir deux versions d'un même texte parties d'une version commune : ce que l'on vient de taper et ce qu'un collègue a envoyé.
// Rien n'est deviné : si les deux ont changé le même passage, `merge3` renvoie `null`.
import { smallestChange, toLf } from "./eol";

export interface Change { from: number; to: number; insert: string }

/** Lignes avec leur fin de ligne : mises bout à bout, elles redonnent exactement le texte. */
const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** Au-delà de ce nombre de lignes différentes, le détail ne sert plus : un seul grand morceau. */
const MAX_DIFF = 1500;

/** Groupes de lignes différentes (algorithme de Myers), en numéros de ligne ; `null` si les textes ont trop peu en commun. */
function hunks(a: string[], b: string[]): { a0: number; a1: number; b0: number; b1: number }[] | null {
  const n = a.length, m = b.length, max = Math.min(n + m, MAX_DIFF);
  const v = new Int32Array(2 * max + 3), mid = max + 1;
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[mid + k - 1]! < v[mid + k + 1]!) ? v[mid + k + 1]! : v[mid + k - 1]! + 1;
      while (x < n && x - k < m && a[x] === b[x - k]) x++;
      v[mid + k] = x;
      if (x < n || x - k < m) continue;
      // Arrivé au bout : on remonte le chemin en notant chaque ligne ajoutée ou retirée.
      const out: { a0: number; a1: number; b0: number; b1: number }[] = [];
      let cx = n, cy = m;
      for (let e = d; e > 0; e--) {
        const w = trace[e]!, at = (q: number) => w[q + e + 1]!, kk = cx - cy;
        const pk = kk === -e || (kk !== e && at(kk - 1) < at(kk + 1)) ? kk + 1 : kk - 1;
        const px = at(pk), py = px - pk;
        const [ex, ey] = pk === kk + 1 ? [px, py + 1] : [px + 1, py];
        const last = out[out.length - 1];
        if (last && last.a0 === ex && last.b0 === ey) { last.a0 = px; last.b0 = py; }
        else out.push({ a0: px, a1: ex, b0: py, b1: ey });
        cx = px; cy = py;
      }
      return out.reverse();
    }
  }
  return null;
}

/** Petits morceaux à remplacer pour passer de `from` à `to`, dans l'ordre. */
export function changesBetween(from: string, to: string): Change[] {
  if (from === to) return [];
  const whole = smallestChange(from, to);
  const a = lines(from), b = lines(to);
  const found = hunks(a, b);
  if (!found) return [whole];
  const start = [0];
  for (const l of a) start.push(start[start.length - 1]! + l.length);
  const out: Change[] = [];
  const add = (at: number, x: string, y: string) => {
    if (x === y) return;
    const c = smallestChange(x, y);
    out.push({ from: at + c.from, to: at + c.to, insert: c.insert });
  };
  for (const h of found) {
    if (h.a1 - h.a0 === h.b1 - h.b0) for (let i = 0; i < h.a1 - h.a0; i++) add(start[h.a0 + i]!, a[h.a0 + i]!, b[h.b0 + i]!);
    else add(start[h.a0]!, a.slice(h.a0, h.a1).join(""), b.slice(h.b0, h.b1).join(""));
  }
  return out;
}

/**
 * Texte qui contient les deux changements, ou `null` si le même passage a été changé des deux côtés.
 * Deux ajouts au même endroit sont gardés l'un après l'autre (celui du collègue d'abord) : rien n'est perdu.
 */
export function merge3(base: string, mine: string, theirs: string): string | null {
  const [o, m, t] = [toLf(base), toLf(mine), toLf(theirs)];
  if (m === t || o === m) return t;
  if (o === t) return m;
  const x = changesBetween(o, t), y = changesBetween(o, m);
  let out = "", at = 0, i = 0, j = 0;
  const put = (c: Change) => { out += o.slice(at, c.from) + c.insert; at = c.to; };
  while (i < x.length || j < y.length) {
    const a = x[i], b = y[j];
    if (!b || (a && a.to <= b.from)) { put(a!); i++; continue; }
    if (!a || b.to <= a.from) { put(b); j++; continue; }
    if (a.from !== b.from || a.to !== b.to || a.insert !== b.insert) return null;
    put(a); i++; j++; // exactement le même changement
  }
  return out + o.slice(at);
}
