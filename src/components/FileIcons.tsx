// Petits dessins de la liste des fichiers : dossier jaune, feuille colorée selon le type, et boutons de la barre.
import type { ReactNode } from "react";

const FOLDER = { back: "#e0a12e", front: "#f7c948" };
/** Couleur de la feuille, par type de fichier. */
const SHEET: Record<string, string> = { typst: "#8b7fd6", bib: "#3f9d6b", pdf: "#d6455d", image: "#3d8fd1", text: "#8a93a8", other: "#8a93a8" };

export function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className="shrink-0" aria-hidden="true">
      <path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3.6l1.7 1.8H15a1.5 1.5 0 0 1 1.5 1.5V13.500A1.5 1.5 0 0 1 15 15H3a1.5 1.5 0 0 1-1.5-1.5z" fill={FOLDER.back} />
      {open
        ? <path d="M4.100 7.800h12.300c.6 0 1 .6.800 1.100l-1.700 5.200a1.300 1.300 0 0 1-1.200.9H2.800c-.6 0-1-.6-.8-1.100l1.600-5.200a.8.8 0 0 1 .5-.9z" fill={FOLDER.front} />
        : <path d="M1.500 7.200h15v6.300A1.500 1.500 0 0 1 15 15H3a1.500 1.500 0 0 1-1.500-1.500z" fill={FOLDER.front} />}
    </svg>
  );
}

export function FileIcon({ kind }: { kind: string }) {
  const c = SHEET[kind] ?? SHEET["other"]!;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className="shrink-0" aria-hidden="true">
      <path d="M4 2h6.500L14.500 6v9a1 1 0 0 1-1 1h-9.500a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" fill={c} fillOpacity=".18" stroke={c} strokeWidth="1.100" strokeLinejoin="round" />
      <path d="M10.500 2v4h4" fill="none" stroke={c} strokeWidth="1.100" strokeLinejoin="round" />
      {kind === "image"
        ? <><circle cx="6.600" cy="8.600" r="1.100" fill={c} /><path d="M4.600 13.800l3-3 1.800 1.700 1.700-2.200 2 3.500z" fill={c} /></>
        : kind === "pdf"
          ? <path d="M5.500 9h6.500v4.500H5.500z" fill={c} />
          : <path d="M5.500 8.700h6.500M5.500 11h6.500M5.500 13.300h4" stroke={c} strokeWidth="1.100" strokeLinecap="round" />}
    </svg>
  );
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const glyph = (d: ReactNode) => <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true" {...stroke}>{d}</svg>;

export const NewFileGlyph = () => glyph(<><path d="M9 16H4.500a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1H10l4 4v3" /><path d="M10 2v4h4M13.500 11.500v5M11 14h5" /></>);
export const NewFolderGlyph = () => glyph(<><path d="M9 14.500H3A1.500 1.500 0 0 1 1.500 13V5A1.500 1.500 0 0 1 3 3.500h3.500L8 5.200h7A1.500 1.500 0 0 1 16.500 6.700V9" /><path d="M13.500 11.500v5M11 14h5" /></>);
export const ImportGlyph = () => glyph(<><path d="M9 2v8.500M5.800 7.500 9 10.700l3.200-3.200" /><path d="M2.500 11.500V14A1.500 1.500 0 0 0 4 15.500h10a1.500 1.500 0 0 0 1.500-1.500v-2.500" /></>);
export const ReloadGlyph = () => glyph(<><path d="M15 9a6 6 0 1 1-1.800-4.300" /><path d="M15.300 2v3.300H12" /></>);
