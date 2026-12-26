// Import an Office, PDF or LaTeX document; export to PowerPoint, Word or Excel.
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { currentLang, t } from "../i18n";
import { IMPORT_EXTENSIONS, noteLines, type OfficeExport, type OfficeKind } from "../lib/convert";
import { open, save } from "../lib/dialog";
import { basename } from "../lib/tree";
import { getProject, toast, useStore } from "../store";
import { guard } from "./base";
import { compileTarget, overlayOf } from "./compile";
import { saveAll } from "./files";
import { refreshTree } from "./projects";

/** Picks the file, then opens the conversion window. */
export async function importDocument(file?: string) {
  const f = file ?? (await open({ title: t("Choisir le document à convertir"), filters: [{ name: "Word, PowerPoint, Excel, PDF, LaTeX", extensions: IMPORT_EXTENSIONS }] }));
  if (f) useStore.setState({ modal: { type: "import-doc", file: f } });
}

export interface OfficeOptions { kind: OfficeKind; slides: "exact" | "editable"; notes: boolean; /** Word file whose look the export takes. */ model?: string | null }

/** Asks where to save, then writes. `null`: cancelled or refused (the message is already shown). */
export async function exportOffice(root: string, o: OfficeOptions): Promise<OfficeExport | null> {
  const project = getProject(root);
  const main = project && compileTarget(project);
  if (!main) { toast("error", "Aucun fichier .typ à compiler."); return null; }
  const label = { pptx: "PowerPoint", docx: "Word", xlsx: "Excel" }[o.kind];
  const dest = await save({ title: t("Enregistrer en {0}").replace("{0}", label), defaultPath: `${root}/${basename(main).replace(/\.typ$/i, "")}.${o.kind}`, filters: [{ name: label, extensions: [o.kind] }] });
  if (!dest) return null;
  await saveAll(root);
  const now = getProject(root);
  const done = await guard(() => api.convertExport({ root, main, overlay: now ? overlayOf(now) : {} }, dest, o.kind, o.slides, o.notes, currentLang(), o.kind === "docx" ? o.model ?? null : null));
  if (!done) return null;
  void refreshTree(root, true);
  if (!noteLines(done.notes).length) toast("success", t("Fichier {0} enregistré").replace("{0}", label), { label: t("Afficher"), run: () => void revealItemInDir(done.file) });
  return done;
}
