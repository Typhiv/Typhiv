// Annuler une modification de l'IA déjà acceptée, même plus tard et même si le fichier a changé ailleurs entre-temps.
// Au moment d'accepter, on note ce qui est enlevé, ce qui est mis à la place et quelques caractères autour ; pour annuler,
// on retrouve cet endroit et on remet l'ancien texte. Si l'endroit n'est plus reconnaissable, on ne touche à rien.
import { placeEdit, type AiEdit } from "./ai-edits";

export interface UndoInfo {
  /** Texte enlevé / texte mis à la place. */
  old: string;
  neu: string;
  /** Texte juste avant et juste après (pour retrouver l'endroit). */
  pre: string;
  post: string;
  /** Le fichier a été créé par cette modification. */
  created?: boolean;
}

const AROUND = 80;

/** À noter juste avant d'appliquer `e` à `before` (null : le fichier n'existe pas encore). null si elle ne s'applique pas. */
export function makeUndo(before: string | null, e: AiEdit): UndoInfo | null {
  if (before === null) return e.search.trim() ? null : { old: "", neu: e.replace, pre: "", post: "", created: true };
  const r = placeEdit(before, e);
  if (typeof r === "string") return null;
  return { old: before.slice(r.from, r.to), neu: r.insert, pre: before.slice(Math.max(0, r.from - AROUND), r.from), post: before.slice(r.to, r.to + AROUND) };
}

/** Où remettre l'ancien texte dans `text` ; null si l'endroit n'existe plus ou n'est pas certain. */
export function undoPlace(text: string, info: UndoInfo): { from: number; to: number; insert: string } | null {
  // L'éditeur travaille toujours avec des fins de ligne simples, même si le fichier du disque avait celles de Windows.
  const lf = (s: string) => (text.includes("\r") ? s : s.replace(/\r\n/g, "\n"));
  const u = { old: lf(info.old), neu: lf(info.neu), pre: lf(info.pre), post: lf(info.post) };
  const tries = [AROUND, 40, 20, 8].map((n) => ({ n, pre: u.pre.slice(-n), post: u.post.slice(0, n) }));
  // Le texte a changé d'un seul côté : l'autre côté suffit s'il est assez long. Sans rien autour, on ne devine pas : la même
  // phrase peut exister ailleurs, écrite par l'utilisateur.
  for (const [pre, post] of [[u.pre.slice(-20), ""], ["", u.post.slice(0, 20)]] as const) if ((pre + post).trim().length >= 8) tries.push({ n: 0, pre, post });
  for (const { n, pre, post } of tries) {
    const needle = pre + u.neu + post;
    // Passage supprimé par l'IA : sans texte autour, rien ne dit où le remettre.
    if (!needle.trim() || (!u.neu.trim() && n < 20)) return null;
    const at = text.indexOf(needle);
    if (at < 0) continue;
    if (text.indexOf(needle, at + 1) >= 0) return null; // plusieurs endroits possibles : on ne devine pas
    return { from: at + pre.length, to: at + pre.length + u.neu.length, insert: u.old };
  }
  return null;
}
