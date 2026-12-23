// Fenêtre « ce qui a changé dans ce fichier » (panneau Versions) : le texte de Git devient des passages, chacun avec la
// ligne du fichier où aller. Les lignes techniques du début (« diff --git », « index »…) ne sont pas montrées.

export interface DiffLine { text: string; kind: "add" | "del" | "same"; /** ligne dans le fichier actuel (texte enlevé : là où il était) */ line: number }
export interface DiffPart { /** première ligne changée */ line: number; lines: DiffLine[] }
export interface DiffView { parts: DiffPart[]; /** le fichier n'existe plus : nulle part où aller */ deleted: boolean }

/** `null` : rien à découper (fichier identique, image, message d'erreur) ; le texte est alors montré tel quel. */
export function parseDiff(diff: string): DiffView | null {
  const parts: DiffPart[] = [];
  let next = 1;
  let deleted = false;
  const rows = diff.split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  for (const row of rows) {
    if (row.startsWith("@@")) {
      // « @@ -28,6 +28,13 @@ » ; « @@ nouveau fichier @@ » (moteur) : tout le fichier, depuis la ligne 1.
      next = Math.max(1, Number(/^@@ -\S+ \+(\d+)/.exec(row)?.[1] ?? 1));
      parts.push({ line: next, lines: [] });
      continue;
    }
    const part = parts[parts.length - 1];
    if (!part) {
      if (row.startsWith("deleted file") || row === "+++ /dev/null") deleted = true;
      continue;
    }
    if (row.startsWith("\\")) continue; // « \ No newline at end of file »
    const kind = row[0] === "+" ? "add" : row[0] === "-" ? "del" : "same";
    if (kind !== "same" && !part.lines.some((l) => l.kind !== "same")) part.line = next;
    part.lines.push({ text: row.slice(1).replace(/\r$/, ""), kind, line: next });
    if (kind !== "del") next++;
  }
  return parts.length ? { parts, deleted } : null;
}

/**
 * Ligne où aller dans le texte ouvert. Git compare le fichier enregistré : s'il a été retouché depuis, la ligne a pu bouger ;
 * on prend alors la plus proche qui a le même texte. Introuvable : la ligne annoncée, sans dépasser la fin.
 */
export function lineInText(text: string, at: DiffLine): number {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const last = Math.max(1, lines.length);
  if (at.kind === "del" || !at.text.trim() || lines[at.line - 1] === at.text) return Math.min(at.line, last);
  let best = 0;
  lines.forEach((l, i) => { if (l === at.text && (!best || Math.abs(i + 1 - at.line) < Math.abs(best - at.line))) best = i + 1; });
  return best || Math.min(at.line, last);
}
