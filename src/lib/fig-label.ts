/** Figure label name from a file name: "Schéma labo.png" → "fig:schema-labo". */
export function figSlug(fileName: string): string {
  const stem = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.[^.]+$/, "");
  const s = stem.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return "fig:" + (s || "image");
}

/** Same name, made unique among the labels already used: fig:essai, fig:essai-2, fig:essai-3… */
export function uniqueLabel(base: string, used: Iterable<string>): string {
  const taken = new Set(used);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Fills in an image code template. Without `{label}` or a final label, ` <{label}>` is added so that `@fig:name` always works. */
export function renderImageTemplate(tpl: string, vars: { name: string; path: string | null; label: string }): string {
  let t = tpl;
  // A label already written at the end, even with a variable (`<fig:{name}>`), is never doubled.
  if (!t.includes("{label}") && !/<[\w:.{}-]+>\s*$/.test(t)) t =t.replace(/\s+$/, "") + " <{label}>";
  // A single pass: a file name containing "{label}" or "{path}" stays as is.
  return t.replace(/\{(name|label|path)\}/g, (all, k: string) => (k === "name" ? vars.name : k === "label" ? vars.label : vars.path ?? all));
}
