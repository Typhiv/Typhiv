// "/" menu: in the text, typing "/" at the start of a line or after a space offers heading, list, table, image,
// formula… (like Notion, Glyph or Typserif). Choosing inserts the Typst code, with fields to fill in (Tab to move to the next one).
import { snippet, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { t } from "../i18n";

export interface SlashItem { id: string; label: string; detail: string; keys: string; tpl?: string;
  /** "Formatting" panel: subsection, sign and tooltip. Without `group`, the item is already elsewhere there (headings, lists…). */
  group?: "insert" | "slides"; sample?: string; hint?: string;
  /** Must be on its own line. */
  block?: boolean;
  /** The selected text goes into the first field. */
  wraps?: boolean;
  /** Placed by its own action (`slashOpeners`), which looks at the slide; `tpl`: only if it cannot. */
  own?: boolean;
}

/** Inserted templates (CodeMirror snippet syntax: ${name} = field to fill in). Without a template: a window opens. */
export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", label: "Titre", detail: "= Titre", keys: "titre heading h1 chapitre", tpl: "= ${Titre}" },
  { id: "h2", label: "Sous-titre", detail: "== Sous-titre", keys: "sous-titre section h2", tpl: "== ${Sous-titre}" },
  { id: "h3", label: "Petit titre", detail: "=== Petit titre", keys: "h3 sous-section", tpl: "=== ${Titre}" },
  { id: "ul", label: "Liste à puces", detail: "- élément", keys: "liste puces bullet ul", tpl: "- ${}" },
  { id: "ol", label: "Liste numérotée", detail: "+ élément", keys: "liste numérotée ol numéro", tpl: "+ ${}" },
  { id: "table", label: "Tableau", detail: "grille à remplir, collage depuis Excel", keys: "tableau table excel grille", sample: "▦", group: "insert", hint: "Grille à remplir, ou à coller depuis Excel" },
  { id: "linked", label: "Tableau lié à Excel", detail: "suit le fichier Excel ou CSV", keys: "tableau table excel csv données lié fichier feuille", sample: "⟳", group: "insert", hint: "Tableau pris dans un fichier Excel ou CSV, à jour dès que vous enregistrez ce fichier" },
  { id: "image", label: "Image avec légende", detail: "#figure(image(…))", keys: "image figure photo", tpl: "#figure(\n  image(\"${chemin}\", width: 80%),\n  caption: [${Légende}],\n) <fig:${nom}>", sample: "▣", group: "insert", hint: "Image avec légende (changez le nom du fichier)", block: true },
  { id: "video", label: "Vidéo", detail: "fichier de l'ordinateur ou lien YouTube", keys: "vidéo video film mp4 webm youtube vimeo clip", sample: "▶", group: "insert", hint: "Vidéo de l'ordinateur ou lien YouTube, lue pendant la présentation" },
  { id: "math", label: "Formule visuelle", detail: "fraction, racine, matrice, intégrale…", keys: "formule équation math maths fraction matrice intégrale", sample: "∑", group: "insert", hint: "Fractions, racines, matrices, intégrales… en cliquant" },
  { id: "inline", label: "Formule dans le texte", detail: "$x$", keys: "formule inline math", tpl: "$${x}$", sample: "x", group: "insert", hint: "Petite formule au milieu d'une phrase" },
  { id: "block", label: "Formule centrée", detail: "$ x $", keys: "formule bloc équation centrée", tpl: "$ ${x} $", sample: "𝑥²", group: "insert", hint: "Formule seule, au milieu de la page", block: true },
  { id: "note", label: "Note de bas de page", detail: "#footnote[…]", keys: "note bas de page footnote", tpl: "#footnote[${}]" },
  { id: "quote", label: "Citation", detail: "#quote[…]", keys: "citation quote", tpl: "#quote(block: true)[${}]" },
  { id: "code", label: "Bloc de code", detail: "```langage", keys: "code programme raw", tpl: "```${python}\n${}\n```", sample: "{ }", group: "insert", hint: "Code d'un programme, en couleurs", block: true },
  { id: "link", label: "Lien", detail: "#link(\"https://…\")", keys: "lien url link internet", tpl: "#link(\"${https://}\")[${texte}]" },
  { id: "ref", label: "Référence à une figure", detail: "@fig:…", keys: "référence renvoi ref", tpl: "@${}", sample: "@", group: "insert", hint: "Renvoi à une figure, un tableau ou un titre qui a une étiquette" },
  { id: "box", label: "Encadré", detail: "#rect[…]", keys: "encadré cadre boîte box", tpl: "#rect(inset: 8pt, radius: 4pt, stroke: 0.5pt)[${}]", sample: "▭", group: "insert", hint: "Texte entouré d'un cadre", wraps: true, block: true },
  { id: "cols", label: "Deux colonnes", detail: "#columns(2)[…]", keys: "colonnes columns", tpl: "#columns(2)[\n  ${}\n  #colbreak()\n  \n]", sample: "▥", group: "insert", hint: "Texte sur deux colonnes", wraps: true, block: true },
  { id: "page", label: "Saut de page", detail: "#pagebreak()", keys: "saut page pagebreak", tpl: "#pagebreak()\n${}" },
  { id: "textbox", label: "Bloc de texte", detail: "taille, position, fond, bordure", keys: "bloc zone texte placer position fond bordure cadre", sample: "T", group: "insert", hint: "Texte placé où vous voulez, avec sa taille, son fond et sa bordure" },
  { id: "schema", label: "Schéma", detail: "liste, étapes, cycle, organigramme, pyramide…", keys: "schema schéma smartart diagramme graphique organigramme cycle processus pyramide frise chronologie venn matrice étapes", sample: "⛶", group: "insert", hint: "Étapes, cycle, organigramme, pyramide… à partir d'une simple liste" },
  { id: "chart", label: "Graphique", detail: "courbes, barres, secteurs, depuis Excel", keys: "graphique graphe chart courbe barres histogramme camembert secteurs excel csv données statistiques diagramme", sample: "▥", group: "insert", hint: "Courbes, barres ou secteurs à partir d'un tableau Excel ou CSV" },
  { id: "slide", label: "Diapositive", detail: "= Titre, sur une nouvelle page", keys: "diapositive diapo slide nouvelle page présentation", tpl: "#pagebreak(weak: true)\n= ${Titre}\n\n- ${Premier point}", sample: "＋", group: "slides", hint: "Une page de plus, avec son titre", block: true },
  { id: "notes", label: "Note du présentateur", detail: "#notes[…] : visible seulement par vous", keys: "note présentateur diapositive présentation speaker", tpl: "#notes[${}]", sample: "✎", group: "slides", hint: "Texte que vous seul voyez, sur l'écran du présentateur", wraps: true },
  { id: "steps", label: "Apparition pas à pas", detail: "#pas-a-pas + #apparait(2)[…]", keys: "apparition étape animation pause diapositive présentation", tpl: "#pas-a-pas[\n  ${Premier point}\n\n  #apparait(2)[${Deuxième point}]\n]", sample: "⋯", group: "slides", hint: "Les points de la diapositive apparaissent un par un", wraps: true, block: true, own: true },
  { id: "gloss", label: "Acronyme ou mot expliqué", detail: "@hei : forme longue la première fois", keys: "acronyme abréviation glossaire sigle définition mot terme", sample: "Aa", group: "insert", hint: "Acronymes, abréviations et mots à expliquer, avec leur liste à la fin du document" },
  { id: "biblio", label: "Bibliographie", detail: "sources, avec le style de votre école", keys: "bibliographie biblio sources citation style apa ieee chicago", sample: "❝", group: "insert", hint: "Style des citations (APA, IEEE, Chicago…) et liste des sources" },
  { id: "toc", label: "Table des matières", detail: "#outline()", keys: "table des matières sommaire outline", tpl: "#outline()\n${}", sample: "☰", group: "insert", hint: "Liste des titres avec leur page, tenue à jour toute seule", block: true },
];

/** A "/" that opens the menu: at the start of a line or after a space, in the text (not in a formula, a string, a comment or code). */
export function slashAt(line: string): { from: number; query: string } | null {
  const m = /(^|\s)\/([\p{L}\p{N}-]*)$/u.exec(line);
  if (!m) return null;
  const from = m.index + m[1]!.length;
  const before = line.slice(0, from);
  if ((before.match(/\$/g)?.length ?? 0) % 2 === 1) return null; // open formula
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return null; // open string
  if (/\/\//.test(before)) return null; // comment
  if (/^\s*#(let|set|show|import|include)\b/.test(before)) return null; // line of code
  // In the arguments of a function ("#figure(image("a") /"): bracket still open after a "#".
  const call = before.lastIndexOf("#");
  if (call >= 0) { const rest = before.slice(call); if ((rest.match(/\(/g)?.length ?? 0) > (rest.match(/\)/g)?.length ?? 0)) return null; }
  return { from, query: m[2]! };
}

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Items matching what follows the "/" (start of a word of the label or of a keyword). */
export function slashMatches(query: string, items: SlashItem[] = SLASH_ITEMS): SlashItem[] {
  const q = flat(query);
  if (!q) return items;
  const has = (s: string) => flat(s).split(/[\s-]+/).some((w) => w.startsWith(q));
  const found = items.filter((i) => has(`${t(i.label)} ${i.label} ${i.keys}`));
  // The one that bears this name first ("/graphique" offered "Schéma" before "Graphique").
  const named = (i: SlashItem) => has(t(i.label)) || has(i.label);
  return [...found.filter(named), ...found.filter((i) => !named(i))];
}

/** Template with its fields to fill in in the interface language ("Titre", "Title", "Titel"). */
export const localTpl = (tpl: string) => tpl.replace(/\$\{([^}]+)\}/g, (_, x: string) => "${" + t(x) + "}");

/** Source of suggestions for the editor. `open`: actions that open a window (table, formula), or to do after insertion (diapo.typ). */
export function slashCompletions(on: () => boolean, open: Partial<Record<string, () => void>> = {}) {
  return (ctx: CompletionContext): CompletionResult | null => {
    if (!on()) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const hit = slashAt(line.text.slice(0, ctx.pos - line.from));
    if (!hit) return null;
    const from = line.from + hit.from;
    const options = slashMatches(hit.query).map((i, n): Completion => ({
      label: "/" + t(i.label), detail: t(i.detail), type: "keyword", boost: -n,
      apply: i.tpl && !(i.own && open[i.id])
        ? (view, c, a, b) => { snippet(localTpl(i.tpl!))(view, c, a, b); open[i.id]?.(); }
        : (view, _c, a, b) => { view.dispatch({ changes: { from: a, to: b, insert: "" } }); open[i.id]?.(); },
    }));
    return options.length ? { from, options, filter: false } : null;
  };
}
