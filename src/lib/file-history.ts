// Historique d'un fichier : ses versions Git et ses sauvegardes automatiques dans une seule liste, et la reprise d'un
// ancien passage. Règles sans effet de bord (l'affichage est dans components/FileHistory.tsx).
import type { Commit, FileVersion } from "../api";
import type { Row } from "./linediff";

export interface Version {
  key: string;
  /** Millisecondes depuis 1970. */
  time: number;
  source: "git" | "backup";
  /** Titre de la version Git ("" pour une sauvegarde). */
  title: string;
  who: string;
  /** Texte déjà connu (sauvegarde) ; une version Git est lue quand on la choisit. */
  text?: string;
}

/** Les deux sources ensemble, la plus récente d'abord. */
export function versionsOf(log: Commit[], backups: FileVersion[]): Version[] {
  return [
    ...log.map((c): Version => ({ key: c.hash, time: new Date(typeof c.date === "number" ? (c.date as number) * 1000 : c.date).getTime(), source: "git", title: c.subject, who: c.author })),
    ...backups.map((b): Version => ({ key: b.id, time: b.time * 1000, source: "backup", title: "", who: "", text: b.text })),
  ].sort((a, b) => b.time - a.time);
}

/** Jour d'une version, compté sur le calendrier : 0 = aujourd'hui, 1 = hier… */
export function daysAgo(time: number, now: number): number {
  const day = (x: number) => { const d = new Date(x); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };
  return day(now) - day(time);
}

/** Passage différent : `at` = sa première ligne dans la comparaison, `old` = les lignes de l'ancienne version, `line` / `count` = celles d'aujourd'hui (à partir de 0). */
export interface Passage { at: number; old: string[]; line: number; count: number }

export function passages(rows: Row[]): Passage[] {
  const out: Passage[] = [];
  let next = 0, open: Passage | null = null;
  rows.forEach((r, k) => {
    if (r.kind === "same") { open = null; next++; return; }
    if (!open) out.push(open = { at: k, old: [], line: next, count: 0 });
    if (r.kind !== "add") open.old.push(r.left!);
    if (r.kind !== "del") { open.count++; next++; }
  });
  return out;
}

/** Changement à faire dans le texte d'aujourd'hui pour y remettre l'ancien passage. */
export function takeBack(text: string, p: Passage): { from: number; to: number; insert: string } {
  const lines = text === "" ? [] : text.split("\n");
  const start = (n: number) => lines.slice(0, n).reduce((s, l) => s + l.length + 1, 0);
  const old = p.old.join("\n");
  if (!lines.length) return { from: 0, to: 0, insert: old };
  if (p.count === 0) return p.line >= lines.length ? { from: text.length, to: text.length, insert: "\n" + old } : { from: start(p.line), to: start(p.line), insert: old + "\n" };
  const from = start(p.line), to = start(p.line + p.count) - 1; // sans le retour à la ligne de la fin
  if (p.old.length) return { from, to, insert: old };
  return p.line + p.count < lines.length ? { from, to: to + 1, insert: "" } : { from: Math.max(0, from - 1), to, insert: "" };
}
