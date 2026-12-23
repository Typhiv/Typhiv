// Fins de ligne : Windows en écrit deux caractères, l'éditeur un seul. Le même texte ne doit pas passer pour une modification.
export const toLf = (s: string) => s.replace(/\r\n?/g, "\n");
export const sameText = (a: string, b: string) => a === b || toLf(a) === toLf(b);

/** Plus petit morceau à remplacer pour passer de `from` à `to` : le curseur et le défilement restent en place. */
export function smallestChange(from: string, to: string): { from: number; to: number; insert: string } {
  const max = Math.min(from.length, to.length);
  let a = 0, z = 0;
  while (a < max && from[a] === to[a]) a++;
  while (z < max - a && from[from.length - 1 - z] === to[to.length - 1 - z]) z++;
  return { from: a, to: from.length - z, insert: to.slice(a, to.length - z) };
}
