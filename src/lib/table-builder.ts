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

export interface TableOptions { header: boolean; caption?: string; label?: string; align?: "left" | "center" }

/** Code Typst du tableau : dans une figure (légende et étiquette) si on en donne une, sinon le tableau seul. */
export function tableTypst(rows: string[][], o: TableOptions): string {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const full = (rows.length ? rows : [[""]]).map((r) => [...r, ...Array(width - r.length).fill("")]);
  const cells = (r: string[], bold: boolean) => r.map((c) => { const t = cellText(c); return bold && t ? `[*${t}*]` : `[${t}]`; }).join(", ");
  const table = [
    "table(",
    `  columns: ${width},`,
    ...(o.align === "center" ? ["  align: center,"] : []),
    ...full.map((r, i) => (i === 0 && o.header ? `  table.header(${cells(r, true)}),` : `  ${cells(r, false)},`)),
    ")",
  ];
  const label = o.label?.trim().replace(/^<|>$/g, "");
  if (!o.caption?.trim() && !label) return "#" + table.join("\n");
  return ["#figure(", ...table.map((l, i) => "  " + l + (i === table.length - 1 ? "," : "")), `  caption: [${cellText(o.caption ?? "")}],`, `)${label ? ` <${label}>` : ""}`].join("\n");
}
