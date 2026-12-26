/**
 * Path to write in the file `fromFile` to designate `target` (both relative to the project root).
 * Typst reads a relative path from the folder of the file containing it: an image `assets/a.png` mentioned
 * from `main/chap.typ` must be written `../assets/a.png`, otherwise Typst looks for it in `main/assets/`.
 * Without a known starting file, the path is written from the project root (`/assets/a.png`).
 */
export function pathFrom(fromFile: string | null | undefined, target: string): string {
  const t = target.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!fromFile) return "/" + t;
  const dir = fromFile.replace(/\\/g, "/").replace(/^\/+/, "").split("/").slice(0, -1);
  const parts = t.split("/");
  let common = 0;
  while (common < dir.length && common < parts.length - 1 && dir[common] === parts[common]) common++;
  return [...Array(dir.length - common).fill(".."), ...parts.slice(common)].join("/");
}
