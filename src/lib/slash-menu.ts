// Menu « / » : dans le texte, taper « / » en début de ligne ou après une espace propose titre, liste, tableau, image,
// formule… (comme Notion, Glyph ou Typserif). Choisir insère le code Typst, avec des cases à remplir (Tab pour passer à la suivante).
import { snippet, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { t } from "../i18n";

export interface SlashItem { id: string; label: string; detail: string; keys: string; tpl?: string }

/** Modèles insérés (syntaxe des snippets de CodeMirror : ${nom} = case à remplir). Sans modèle : une fenêtre s'ouvre. */
export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", label: "Titre", detail: "= Titre", keys: "titre heading h1 chapitre", tpl: "= ${Titre}" },
  { id: "h2", label: "Sous-titre", detail: "== Sous-titre", keys: "sous-titre section h2", tpl: "== ${Sous-titre}" },
  { id: "h3", label: "Petit titre", detail: "=== Petit titre", keys: "h3 sous-section", tpl: "=== ${Titre}" },
  { id: "ul", label: "Liste à puces", detail: "- élément", keys: "liste puces bullet ul", tpl: "- ${}" },
  { id: "ol", label: "Liste numérotée", detail: "+ élément", keys: "liste numérotée ol numéro", tpl: "+ ${}" },
  { id: "table", label: "Tableau", detail: "grille à remplir, collage depuis Excel", keys: "tableau table excel grille" },
  { id: "image", label: "Image avec légende", detail: "#figure(image(…))", keys: "image figure photo", tpl: "#figure(\n  image(\"${chemin}\", width: 80%),\n  caption: [${Légende}],\n) <fig:${nom}>" },
  { id: "video", label: "Vidéo", detail: "fichier de l'ordinateur ou lien YouTube", keys: "vidéo video film mp4 webm youtube vimeo clip" },
  { id: "math", label: "Formule visuelle", detail: "fraction, racine, matrice, intégrale…", keys: "formule équation math maths fraction matrice intégrale" },
  { id: "inline", label: "Formule dans le texte", detail: "$x$", keys: "formule inline math", tpl: "$${x}$" },
  { id: "block", label: "Formule centrée", detail: "$ x $", keys: "formule bloc équation centrée", tpl: "$ ${x} $" },
  { id: "note", label: "Note de bas de page", detail: "#footnote[…]", keys: "note bas de page footnote", tpl: "#footnote[${}]" },
  { id: "quote", label: "Citation", detail: "#quote[…]", keys: "citation quote", tpl: "#quote(block: true)[${}]" },
  { id: "code", label: "Bloc de code", detail: "```langage", keys: "code programme raw", tpl: "```${python}\n${}\n```" },
  { id: "link", label: "Lien", detail: "#link(\"https://…\")", keys: "lien url link internet", tpl: "#link(\"${https://}\")[${texte}]" },
  { id: "ref", label: "Référence à une figure", detail: "@fig:…", keys: "référence renvoi ref", tpl: "@${}" },
  { id: "box", label: "Encadré", detail: "#rect[…]", keys: "encadré cadre boîte box", tpl: "#rect(inset: 8pt, radius: 4pt, stroke: 0.5pt)[${}]" },
  { id: "cols", label: "Deux colonnes", detail: "#columns(2)[…]", keys: "colonnes columns", tpl: "#columns(2)[\n  ${}\n  #colbreak()\n  \n]" },
  { id: "page", label: "Saut de page", detail: "#pagebreak()", keys: "saut page pagebreak", tpl: "#pagebreak()\n${}" },
  { id: "schema", label: "Schéma", detail: "liste, étapes, cycle, organigramme, pyramide…", keys: "schema schéma smartart diagramme graphique organigramme cycle processus pyramide frise chronologie venn matrice étapes" },
  { id: "notes", label: "Note du présentateur", detail: "#notes[…] : visible seulement par vous", keys: "note présentateur diapositive présentation speaker", tpl: "#notes[${}]" },
  { id: "steps", label: "Apparition pas à pas", detail: "#pas-a-pas + #apparait(2)[…]", keys: "apparition étape animation pause diapositive présentation", tpl: "#pas-a-pas[\n  ${Premier point}\n\n  #apparait(2)[${Deuxième point}]\n]" },
  { id: "toc", label: "Table des matières", detail: "#outline()", keys: "table des matières sommaire outline", tpl: "#outline()\n${}" },
];

/** Un « / » qui ouvre le menu : en début de ligne ou après une espace, dans le texte (pas dans une formule, une chaîne, un commentaire ou du code). */
export function slashAt(line: string): { from: number; query: string } | null {
  const m = /(^|\s)\/([\p{L}\p{N}-]*)$/u.exec(line);
  if (!m) return null;
  const from = m.index + m[1]!.length;
  const before = line.slice(0, from);
  if ((before.match(/\$/g)?.length ?? 0) % 2 === 1) return null; // formule ouverte
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return null; // chaîne ouverte
  if (/\/\//.test(before)) return null; // commentaire
  if (/^\s*#(let|set|show|import|include)\b/.test(before)) return null; // ligne de code
  // Dans les arguments d'une fonction (« #figure(image("a") / ») : parenthèse encore ouverte après un « # ».
  const call = before.lastIndexOf("#");
  if (call >= 0) { const rest = before.slice(call); if ((rest.match(/\(/g)?.length ?? 0) > (rest.match(/\)/g)?.length ?? 0)) return null; }
  return { from, query: m[2]! };
}

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Éléments qui correspondent à ce qui suit le « / » (début d'un mot de l'étiquette ou d'un mot-clé). */
export function slashMatches(query: string, items: SlashItem[] = SLASH_ITEMS): SlashItem[] {
  const q = flat(query);
  if (!q) return items;
  return items.filter((i) => `${flat(t(i.label))} ${flat(i.label)} ${flat(i.keys)}`.split(/[\s-]+/).some((w) => w.startsWith(q)));
}

/** Modèle avec ses cases à remplir dans la langue de l'interface (« Titre », « Title », « Titel »). */
export const localTpl = (tpl: string) => tpl.replace(/\$\{([^}]+)\}/g, (_, x: string) => "${" + t(x) + "}");

/** Source de propositions pour l'éditeur. `open` : actions qui ouvrent une fenêtre (tableau, formule), ou à faire après l'insertion (diapo.typ). */
export function slashCompletions(on: () => boolean, open: Partial<Record<string, () => void>> = {}) {
  return (ctx: CompletionContext): CompletionResult | null => {
    if (!on()) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const hit = slashAt(line.text.slice(0, ctx.pos - line.from));
    if (!hit) return null;
    const from = line.from + hit.from;
    const options = slashMatches(hit.query).map((i, n): Completion => ({
      label: "/" + t(i.label), detail: t(i.detail), type: "keyword", boost: -n,
      apply: i.tpl
        ? (view, c, a, b) => { snippet(localTpl(i.tpl!))(view, c, a, b); open[i.id]?.(); }
        : (view, _c, a, b) => { view.dispatch({ changes: { from: a, to: b, insert: "" } }); open[i.id]?.(); },
    }));
    return options.length ? { from, options, filter: false } : null;
  };
}
