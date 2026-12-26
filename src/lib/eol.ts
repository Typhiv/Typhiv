// Line endings: Windows writes them as two characters, the editor as one. The same text must not pass for a change.
export const toLf = (s: string) => s.replace(/\r\n?/g, "\n");
export const sameText = (a: string, b: string) => a === b || toLf(a) === toLf(b);

/** Smallest piece to replace to go from `from` to `to`: the cursor and scrolling stay in place. */
export function smallestChange(from: string, to: string): { from: number; to: number; insert: string } {
  const max = Math.min(from.length, to.length);
  let a = 0, z = 0;
  while (a < max && from[a] === to[a]) a++;
  while (z < max - a && from[from.length - 1 - z] === to[to.length - 1 - z]) z++;
  return { from: a, to: from.length - z, insert: to.slice(a, to.length - z) };
}
