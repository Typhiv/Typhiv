// "What changed in this file" window (Versions panel): Git's text becomes passages, each with the
// line of the file to go to. The technical lines of the start ("diff --git", "index"…) are not shown.

export interface DiffLine { text: string; kind: "add" | "del" | "same"; /** line in the current file (text removed: where it was) */ line: number }
export interface DiffPart { /** first changed line */ line: number; lines: DiffLine[] }
export interface DiffView { parts: DiffPart[]; /** the file no longer exists: nowhere to go */ deleted: boolean }

/** `null`: nothing to split (identical file, image, error message); the text is then shown as is. */
export function parseDiff(diff: string): DiffView | null {
  const parts: DiffPart[] = [];
  let next = 1;
  let deleted = false;
  const rows = diff.split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  for (const row of rows) {
    if (row.startsWith("@@")) {
      // "@@ -28,6 +28,13 @@"; "@@ nouveau fichier @@" (engine): the whole file, from line 1.
      next = Math.max(1, Number(/^@@ -\S+ \+(\d+)/.exec(row)?.[1] ?? 1));
      parts.push({ line: next, lines: [] });
      continue;
    }
    const part = parts[parts.length - 1];
    if (!part) {
      if (row.startsWith("deleted file") || row === "+++ /dev/null") deleted = true;
      continue;
    }
    if (row.startsWith("\\")) continue; // "\ No newline at end of file"
    const kind = row[0] === "+" ? "add" : row[0] === "-" ? "del" : "same";
    if (kind !== "same" && !part.lines.some((l) => l.kind !== "same")) part.line = next;
    part.lines.push({ text: row.slice(1).replace(/\r$/, ""), kind, line: next });
    if (kind !== "del") next++;
  }
  return parts.length ? { parts, deleted } : null;
}

/**
 * Line to go to in the open text. Git compares the saved file: if it was edited since, the line may have moved;
 * we then take the closest one with the same text. Not found: the announced line, without going past the end.
 */
export function lineInText(text: string, at: DiffLine): number {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const last = Math.max(1, lines.length);
  if (at.kind === "del" || !at.text.trim() || lines[at.line - 1] === at.text) return Math.min(at.line, last);
  let best = 0;
  lines.forEach((l, i) => { if (l === at.text && (!best || Math.abs(i + 1 - at.line) < Math.abs(best - at.line))) best = i + 1; });
  return best || Math.min(at.line, last);
}
