// Tableaux visuels : une grille à remplir (ou collée depuis Excel, LibreOffice, Google Sheets, Word) devient un tableau Typst.
// Règles sans effet de bord, testées seules ; chaque tableau produit est compilé par un test.

/** Cellules d'un texte copié depuis un tableur : colonnes séparées par des tabulations, cellules « entre guillemets »
 *  quand elles contiennent un retour à la ligne, une tabulation ou un guillemet (doublé). */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  // Lignes vides en fin (le tableur en ajoute souvent une) : retirées ; lignes plus courtes : complétées.
  while (rows.length && rows[rows.length - 1]!.every((x) => x.trim() === "")) rows.pop();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array(width - r.length).fill("")]);
}

/** Le texte collé ressemble-t-il à un tableau (au moins 2 colonnes et 2 lignes, ou une ligne venue d'un tableau HTML) ? */
export function looksLikeTable(text: string, html = ""): boolean {
  if (!text.includes("\t")) return false;
  const rows = parseTsv(text);
  const cols = rows[0]?.length ?? 0;
  if (cols < 2) return false;
  return rows.length >= 2 || /<table[\s>]/i.test(html);
}

/** Texte d'une cellule rendu sûr pour Typst : les caractères spéciaux du texte sont protégés, les retours à la ligne gardés. */
export function cellText(s: string): string {
  return s.trim().replace(/[\\#*_$@<>[\]`~]/g, (c) => "\\" + c).replace(/^(=|-|\+|\/)/, "\\$1").replace(/\n/g, " \\\n");
}

/** Traits du tableau : quadrillage (celui de Typst), lignes horizontales, titre et bords (style des livres), contour seul, aucun. */
export type Borders = "all" | "rows" | "book" | "outer" | "none";
export const BORDERS: [Borders, string][] = [["all", "Toutes les cases"], ["rows", "Lignes horizontales"], ["book", "Titre et bords"], ["outer", "Contour seulement"], ["none", "Aucune"]];
/** Couleurs proposées pour le fond des cases : assez claires pour rester lisibles une fois imprimées. */
export const CELL_COLORS = ["#dbeafe", "#d1fae5", "#fef3c7", "#fee2e2", "#ede9fe", "#e5e7eb", "#1f5f8b"] as const;

export interface TableOptions {
  header: boolean; caption?: string; label?: string; align?: "left" | "center";
  borders?: Borders;
  /** Une ligne sur deux grisée. */
  zebra?: boolean;
  /** Fond de chaque case (« #rrggbb »), même forme que les lignes ; vide : pas de couleur. */
  fills?: (string | undefined)[][];
}

const isColor = (c: string | undefined): c is string => /^#[0-9a-f]{6}$/i.test(c ?? "");
/** Sur ce fond, un texte blanc se lit-il mieux que le noir ? (contraste WCAG) */
export function needsWhite(color: string): boolean {
  if (!isColor(color)) return false;
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179;
}

/** Colorie une case, sa ligne ou sa colonne (`null` : enlève la couleur) ; la grille reçue n'est pas modifiée. */
export function paintCells(fills: (string | undefined)[][], size: { rows: number; cols: number }, at: { r: number; c: number }, what: "cell" | "row" | "col", color: string | null): (string | undefined)[][] {
  return Array.from({ length: size.rows }, (_, r) => Array.from({ length: size.cols }, (_, c) =>
    (what === "row" ? r === at.r : what === "col" ? c === at.c : r === at.r && c === at.c) ? color ?? undefined : fills[r]?.[c]));
}

/** Traits : ce qui va dans `stroke:` (rien pour le quadrillage habituel). */
function strokeOf(b: Borders, rows: number, cols: number): string[] {
  if (b === "rows") return ["  stroke: (x: none, y: 0.5pt),"];
  if (b === "outer") return [`  stroke: (x, y) => (left: if x == 0 { 0.7pt }, right: if x == ${cols - 1} { 0.7pt }, top: if y == 0 { 0.7pt }, bottom: if y == ${rows - 1} { 0.7pt }),`];
  return b === "none" || b === "book" ? ["  stroke: none,"] : [];
}

/** Code Typst du tableau : dans une figure (légende et étiquette) si on en donne une, sinon le tableau seul. */
export function tableTypst(rows: string[][], o: TableOptions): string {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const full = (rows.length ? rows : [[""]]).map((r) => [...r, ...Array(width - r.length).fill("")]);
  const borders = o.borders ?? "all", book = borders === "book";
  const cell = (c: string, r: number, k: number, bold: boolean) => {
    const text = cellText(c), fill = o.fills?.[r]?.[k];
    let body = bold && text ? `*${text}*` : text;
    if (!isColor(fill)) return `[${body}]`;
    if (body && needsWhite(fill)) body = `#text(fill: white)[${body}]`;
    return `table.cell(fill: rgb("${fill.toLowerCase()}"))[${body}]`;
  };
  const cells = (r: string[], i: number, bold: boolean) => r.map((c, k) => cell(c, i, k, bold)).join(", ");
  const table = [
    "table(",
    `  columns: ${width},`,
    ...(o.align === "center" ? ["  align: center,"] : []),
    ...strokeOf(borders, full.length, width),
    ...(o.zebra ? [o.header ? "  fill: (_, y) => if y > 0 and calc.even(y) { luma(240) }," : "  fill: (_, y) => if calc.odd(y) { luma(240) },"] : []),
    ...(book ? ["  table.hline(stroke: 1pt),"] : []),
    ...full.flatMap((r, i) => (i === 0 && o.header
      ? [`  table.header(${cells(r, i, true)}),`, ...(book ? ["  table.hline(stroke: 0.5pt),"] : [])]
      : [`  ${cells(r, i, false)},`])),
    ...(book ? ["  table.hline(stroke: 1pt),"] : []),
    ")",
  ];
  const label = o.label?.trim().replace(/^<|>$/g, "");
  if (!o.caption?.trim() && !label) return "#" + table.join("\n");
  return ["#figure(", ...table.map((l, i) => "  " + l + (i === table.length - 1 ? "," : "")), `  caption: [${cellText(o.caption ?? "")}],`, `)${label ? ` <${label}>` : ""}`].join("\n");
}
