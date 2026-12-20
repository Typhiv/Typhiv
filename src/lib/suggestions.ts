// Relecture : corrections proposées par un collègue. Où se trouve chacune dans le texte d'aujourd'hui, et qui l'a écrite.
// Sans effet de bord, testé seul. Rangement sur le disque : crates/typhive-core/src/suggestions.rs.
import type { Suggestion } from "../api";
import { undoPlace } from "./ai-undo";

/** Début de la clé d'une correction de relecture dans l'éditeur (les autres clés sont celles de l'IA). */
export const REVIEW_PREFIX = "relecture:";
export const suggestionKey = (id: string) => REVIEW_PREFIX + id;

/** Texte gardé de chaque côté du passage. */
const AROUND = 80;
/** Un passage plus court, seul de son espèce mais entouré d'autre chose, n'est peut-être pas celui qui était visé. */
const SURE = 20;

export interface Passage { before: string; pre: string; post: string; line: number }

/** Passage choisi dans `text` ; rien de choisi : le paragraphe du curseur. null s'il n'y a que du vide. */
export function passageAt(text: string, from: number, to: number): Passage | null {
  if (from === to) {
    const gap = /\n[ \t]*\n/g;
    let start = 0, end = text.length;
    for (let m = gap.exec(text); m; m = gap.exec(text)) {
      if (m.index >= from) { end = m.index; break; }
      start = m.index + m[0].length;
      gap.lastIndex = m.index + m[0].length - 1; // deux lignes vides de suite
    }
    [from, to] = [Math.min(start, from), Math.max(end, from)];
  }
  while (from < to && /\s/.test(text[from]!)) from++;
  while (to > from && /\s/.test(text[to - 1]!)) to--;
  if (from === to) return null;
  return { before: text.slice(from, to), pre: text.slice(Math.max(0, from - AROUND), from), post: text.slice(to, to + AROUND), line: text.slice(0, from).split("\n").length };
}

/** Où appliquer la correction ; « done » : le texte la contient déjà ; « missing » : l'endroit a trop changé, on ne devine pas. */
export function placeSuggestion(text: string, s: Pick<Suggestion, "before" | "after" | "pre" | "post">): { from: number; to: number; insert: string } | "missing" | "done" {
  // Mêmes fins de ligne que le fichier : celles de Windows sur le disque, simples dans l'éditeur.
  const nl = text.includes("\r\n") ? "\r\n" : "\n", fit = (x: string) => x.replace(/\r?\n/g, nl);
  const [before, after, around, beyond] = [s.before, s.after, s.pre, s.post].map(fit) as [string, string, string, string];
  const pre = around.slice(-SURE), post = beyond.slice(0, SURE);
  const at = undoPlace(text, { old: after, neu: before, pre: around, post: beyond });
  if ((after.trim() || (pre + post).length >= SURE) && text.includes(pre + after + post) && !text.includes(pre + before + post)) return "done";
  if (at) return at;
  const i = text.indexOf(before);
  if (before.trim().length >= SURE && i >= 0 && text.indexOf(before, i + 1) < 0) return { from: i, to: i + before.length, insert: after };
  return "missing";
}

/** Proposée par la personne qui utilise cet ordinateur ? */
export const isMine = (s: Pick<Suggestion, "author" | "login">, me: { name: string; login?: string | null }) =>
  s.login && me.login ? s.login.toLowerCase() === me.login.toLowerCase() : s.author === me.name;

/** Fichier d'une correction dans la liste de Git (son vrai nom ne dirait rien à personne). */
export const isSuggestionFile = (path: string) => /^\.typhive\/relecture\/[^/]+\.json$/.test(path);
