// Petits ponts entre composants : l'éditeur et l'aperçu s'enregistrent ici pour que les panneaux
// (snippets, recherche, plan…) puissent les piloter sans passer par l'état React.

/**
 * Texte qui vient d'arriver d'un collègue, par fichier (« dossier\0fichier »). L'éditeur l'affiche sans le mettre dans
 * « annuler » : Ctrl+Z ne doit défaire que sa propre frappe, jamais le travail reçu.
 */
export const received = new Map<string, string>();

export interface EditorHandle {
  insert(text: string): void;
  /** Insère un snippet au format VS Code ; Tab passe d'un champ à l'autre. */
  insertSnippet(body: string): void;
  goTo(line: number, column: number): void;
  goToOffset(pos: number): void;
  focus(): void;
  /** Le curseur est-il à l'intérieur d'une formule $…$ ? */
  inMath(): boolean;
  /** Passage sélectionné (null : rien de sélectionné). */
  selection(): { text: string; line1: number; line2: number } | null;
  /** Passage à corriger : la sélection, sinon le paragraphe du curseur (null : rien d'écrit là). */
  passage(): import("./suggestions").Passage | null;
  cursor(): { line: number; column: number };
  /** Surligne toutes les occurrences d'un texte (`null` pour effacer). */
  highlight(query: string | null, caseSensitive?: boolean): void;
  /** Souligne les fautes d'orthographe et de grammaire trouvées. */
  setFaults(faults: import("./spell").Fault[]): void;
  /** Remplace le texte entre deux positions (utilisé par la correction orthographique). */
  replaceRange(from: number, to: number, text: string): void;
  /** Plusieurs remplacements d'un coup (un seul Ctrl+Z les annule tous). */
  edit(edits: { from: number; to: number; insert: string }[]): void;
  /** Si le mot juste avant le curseur est le préfixe d'un snippet (`lookup` donne son texte), le remplace. */
  expandPrefix(lookup: (word: string) => string | null): boolean;
  /** Entoure la sélection (ou un texte d'exemple, qui reste sélectionné) : `*gras*`, `#underline[…]`… */
  wrap(before: string, after: string, placeholder: string): void;
  /** Ctrl+B, Ctrl+I : met en gras ou en italique, ou l'enlève. Sans effet si le curseur n'est pas dans l'éditeur. */
  mark(mark: import("./marks").Mark): void;
  /** F12 : ouvre l'endroit où est écrit ce qui est sous le curseur. */
  definition(): void;
  /** Alt+F12 : montre ce code sous la ligne, sans quitter l'endroit. */
  peek(): void;
  /** F2 : renommer partout ce qui est sous le curseur. */
  rename(): void;
  /** Met un préfixe au début des lignes sélectionnées (`= `, `- `…) ; un second clic l'enlève. */
  linePrefix(prefix: string): void;
  /** Texte entier et remplacement complet (mise en forme du code) en gardant la position du curseur. */
  getText(): string;
  replaceAll(text: string): void;
  /** Modification de l'IA affichée dans ce fichier : l'accepter ou la refuser (false si elle n'y est pas). */
  aiDecide(key: string, accepted: boolean): boolean;
  /** Fait défiler jusqu'à une modification de l'IA affichée (false si elle n'y est pas). */
  aiReveal(key: string): boolean;
}
export interface PreviewHandle {
  /** Numéro (à partir de 1) de la page affichée. */
  page(): number;
  scrollTo(page: number, x: number, y: number): void;
  flash(page: number, x: number, y: number): void;
  /** Défile jusqu'à ce point seulement s'il n'est pas déjà visible (l'aperçu suit le curseur). */
  reveal(page: number, x: number, y: number): void;
}

export const editors: Record<string, EditorHandle | undefined> = {};
export const previews: Record<string, PreviewHandle | undefined> = {};

import type { RefReport } from "../api";
/** Dernière analyse des références par projet (alimente la complétion après `@`). */
export const refsCache: Record<string, RefReport | undefined> = {};
