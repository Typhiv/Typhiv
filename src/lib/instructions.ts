/** File where the user writes their instructions for the AI (same default name as the Rust core). */
export const INSTRUCTIONS_FILE = "settings/consignes-ia.md";

/**
 * Is this file name that of the AI instructions? `consignes-ia.md`, `consigne-ia.md`, `Consignes_IA.md`,
 * `consigne.ia.md`…: the case, hyphens, underscores, spaces and dots of the name are ignored.
 */
export function isInstructionsFile(path: string): boolean {
  const name = (path.split("/").pop() ?? "").toLowerCase();
  if (!name.endsWith(".md")) return false;
  const stem = name.slice(0, -3).replace(/[-_ .]/g, "");
  return stem === "consignesia" || stem === "consigneia";
}

/**
 * The project's instructions file, wherever it is (same rule as the Rust core, `find_instructions`):
 * if there are several, the one in `settings/`, then the one at the root, then the closest to the root.
 */
export function findInstructions(paths: string[]): string | null {
  const rank = (p: string): [number, number, number] => {
    const depth = p.split("/").length - 1;
    return [p.toLowerCase().startsWith("settings/") && depth === 1 ? 0 : depth === 0 ? 1 : 2, depth, p.length];
  };
  const found = paths.filter(isInstructionsFile).sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  return found[0] ?? null;
}

/**
 * Would deleting `path` make the instructions file disappear? True if it is that very file,
 * or a folder containing it. Moving or renaming it is still allowed: the AI finds it anywhere.
 */
export function deletesInstructions(path: string, files: string[]): boolean {
  if (isInstructionsFile(path)) return true;
  const dir = path.replace(/\/+$/, "") + "/";
  return files.some((f) => f.startsWith(dir) && isInstructionsFile(f));
}

/**
 * Would renaming `path` to `target` make the AI lose the instructions file? True if it is that file and the new
 * name is no longer recognised (e.g. "notes.md"). Moving it to another folder, or changing the case, is still allowed.
 */
export function renameLosesInstructions(path: string, target: string): boolean {
  return isInstructionsFile(path) && !isInstructionsFile(target);
}
