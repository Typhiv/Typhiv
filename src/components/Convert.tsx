// Conversion windows: import a document (Word, PowerPoint, Excel, PDF, LaTeX) and export to Office.
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { guard, openProjectAt, setPref } from "../actions";
import { exportOffice } from "../actions/convert";
import { api } from "../api";
import { currentLang, t } from "../i18n";
import { nameFrom, noteLines, WORD_MODEL_PREF, wordModel, type ImportReport, type OfficeExport, type OfficeKind } from "../lib/convert";
import { open } from "../lib/dialog";
import { looksLikeSlides } from "../lib/export-memory";
import { chosenName } from "../lib/tree";
import { megabytes } from "../lib/videos";
import { getProject, useStore } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, Field, cx } from "./ui";

function Choice({ on, title, text, onClick }: { on: boolean; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cx("flex-1 rounded-lg border p-3 text-left", on ? "border-acc bg-acc/10" : "border-line hover:bg-raise")}>
      <div className="text-[13px] font-medium">{title}</div>
      <div className="mt-0.5 text-[12px] text-dim">{text}</div>
    </button>
  );
}

function Notes({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div className="rounded border border-line bg-raise p-3">
      <div className="mb-1 text-[12px] font-medium">À vérifier</div>
      <ul className="max-h-52 list-disc space-y-1 overflow-y-auto pl-5 text-[12px] text-dim" data-no-i18n data-testid="convert-notes">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

export function ImportDocModal({ file }: { file: string }) {
  const kind = file.split(".").pop()?.toLowerCase() ?? "";
  const [name, setName] = useState(nameFrom(file));
  const [parent, setParent] = useState("");
  // A PDF or Excel file laid out "like the original" is often less pretty than the clean layout; the choice is left open.
  const [clean, setClean] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  useEffect(() => { void api.defaultProjectsDir().then(setParent).catch(() => {}); }, []);
  const pick = async () => { const d = await open({ directory: true, title: t("Dossier parent") }); if (d) setParent(d); };
  const go = async () => {
    setBusy(true);
    const r = await guard(() => api.convertImport(file, parent, name.trim(), clean, currentLang()));
    setBusy(false);
    if (r) setReport(r);
  };
  if (report) {
    const lines = noteLines(report.notes);
    return (
      <Dialog title="Document converti">
        <div className="space-y-3" data-testid="import-report">
          <p>{report.ok ? t("Le projet est prêt : {n} page(s), et il compile.", { n: report.pages }) : t("Le projet est créé, mais il reste une erreur à corriger : {e}", { e: report.error ?? "" })}</p>
          <p className="break-all text-[12px] text-dim" data-no-i18n>{report.root}</p>
          <Notes lines={lines} />
          <p className="text-[12px] text-dim">Le texte est dans main.typ, la mise en page dans style.typ. Votre fichier d'origine n'a pas été touché.</p>
          <div className="flex justify-end gap-2">
            <Btn kind="ghost" onClick={closeModal}>Fermer</Btn>
            <Btn kind="primary" autoFocus onClick={() => { closeModal(); void openProjectAt(report.root); }}>Ouvrir le projet</Btn>
          </div>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Importer un document" onClose={() => !busy && closeModal()}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (name.trim() && parent && !busy) void go(); }}>
        <p className="truncate text-[12px] text-dim" title={file} data-no-i18n>{chosenName(file)}</p>
        <div className="flex gap-2" role="radiogroup" aria-label="Mise en page">
          <Choice on={!clean} title="Comme l'original" text="Mêmes polices, couleurs, marges et titres, autant que possible." onClick={() => setClean(false)} />
          <Choice on={clean} title="Mise en page propre" text="Le contenu, avec une mise en page simple et soignée, facile à changer." onClick={() => setClean(true)} />
        </div>
        {kind === "pdf" && <p className="text-[12px] text-warn">Un PDF ne contient pas la structure du texte. Si vous avez le fichier Word, PowerPoint ou LaTeX d'origine, le résultat sera meilleur.</p>}
        {(kind === "docm" || kind === "xlsm" || kind === "pptm") && <p className="text-[12px] text-dim">Les macros ne sont ni lues ni lancées.</p>}
        <Field label="Nom du projet"><input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-2 py-1.5" /></Field>
        <Field label="Dossier parent"><div className="flex gap-2"><input value={parent} readOnly className="min-w-0 flex-1 px-2 py-1.5" /><Btn type="button" onClick={() => void pick()}>Choisir…</Btn></div></Field>
        <p className="text-[12px] text-dim">Un nouveau projet est créé ; rien n'est remplacé. Tout se fait sur cet ordinateur, sans internet.</p>
        <div className="flex justify-end gap-2">
          <Btn type="button" kind="ghost" disabled={busy} onClick={closeModal}>Annuler</Btn>
          <Btn type="submit" kind="primary" disabled={busy || !name.trim() || !parent}>{busy ? "Conversion…" : "Convertir"}</Btn>
        </div>
      </form>
    </Dialog>
  );
}

export function ExportOfficeModal({ root }: { root: string }) {
  const project = getProject(root);
  const slidesDoc = looksLikeSlides(project?.compile.pages ?? []);
  const [kind, setKind] = useState<OfficeKind>(slidesDoc ? "pptx" : "docx");
  const [slides, setSlides] = useState<"exact" | "editable">("editable");
  const [notes, setNotes] = useState(true);
  // Read outside the selector: a new object at each read would re-render endlessly.
  const model = wordModel(useStore((s) => s.settings.prefs));
  const keep = (file: string, on: boolean) => void setPref(WORD_MODEL_PREF, { file, on });
  const pickModel = async () => {
    const f = await open({ title: t("Choisir le modèle Word"), filters: [{ name: t("Modèle Word"), extensions: ["docx", "dotx", "docm", "dotm"] }] });
    if (f) keep(f, true);
  };
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<OfficeExport | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await exportOffice(root, { kind, slides, notes, model: model.on ? model.file : null });
    setBusy(false);
    if (!r) return;
    if (noteLines(r.notes).length) setDone(r); else closeModal();
  };
  if (done) return (
    <Dialog title="Fichier enregistré">
      <div className="space-y-3" data-testid="export-report">
        <p className="break-all" data-no-i18n>{done.file} ({megabytes(done.bytes)})</p>
        <Notes lines={noteLines(done.notes)} />
        <div className="flex justify-end gap-2">
          <Btn onClick={() => void revealItemInDir(done.file)}>Afficher</Btn>
          <Btn kind="primary" autoFocus onClick={closeModal}>Fermer</Btn>
        </div>
      </div>
    </Dialog>
  );
  return (
    <Dialog title="Exporter vers Office" onClose={() => !busy && closeModal()}>
      <div className="space-y-3">
        <div className="flex gap-2" role="radiogroup" aria-label="Format">
          <Choice on={kind === "pptx"} title="PowerPoint" text="Une diapositive par page." onClick={() => setKind("pptx")} />
          <Choice on={kind === "docx"} title="Word" text="Le texte et ses styles, à modifier." onClick={() => setKind("docx")} />
          <Choice on={kind === "xlsx"} title="Excel" text="Les tableaux, un par feuille." onClick={() => setKind("xlsx")} />
        </div>
        {kind === "pptx" && <>
          <div className="flex gap-2" role="radiogroup" aria-label="Diapositives">
            <Choice on={slides === "editable"} title="Textes modifiables" text="Textes, photos, tableaux et formes simples deviennent des objets PowerPoint ; formules et dessins compliqués restent en image." onClick={() => setSlides("editable")} />
            <Choice on={slides === "exact"} title="Identique au PDF" text="Chaque diapositive est une image : rien ne bouge, rien ne se modifie." onClick={() => setSlides("exact")} />
          </div>
          <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} />Avec les notes du présentateur</label>
          <p className="text-[12px] text-dim">Les vidéos MP4 du projet sont mises dans le fichier. Une diapositive dont les points arrivent un par un est mise une seule fois, complète.</p>
        </>}
        {kind === "docx" && <>
          <div className="flex gap-2" role="radiogroup" aria-label="Allure">
            <Choice on={!model.on} title="Simple et propre" text="La mise en page de Typhiv, avec les couleurs de votre document." onClick={() => keep(model.file, false)} />
            <Choice on={model.on} title="Comme mon modèle Word" text="Polices, couleurs, titres, marges, logo et en-têtes d'un fichier Word de votre école ou de votre entreprise." onClick={() => model.file ? keep(model.file, true) : void pickModel()} />
          </div>
          {model.on && <div className="flex items-center gap-2" data-testid="word-model"><span className="min-w-0 flex-1 truncate text-[12px]" title={model.file} data-no-i18n>{chosenName(model.file)}</span><Btn onClick={() => void pickModel()}>Changer…</Btn></div>}
          {model.on && <p className="text-[12px] text-dim">Le texte de votre modèle n'est pas repris, et ce fichier n'est jamais modifié.</p>}
          <p className="text-[12px] text-dim">Titres, listes, tableaux, notes, liens et formules restent modifiables dans Word. Les schémas deviennent des images.</p>
        </>}
        {kind === "xlsx" && <p className="text-[12px] text-dim">Chaque tableau du document va dans sa feuille, avec de vrais nombres. Le reste du texte n'y est pas.</p>}
        <div className="flex justify-end gap-2">
          <Btn kind="ghost" disabled={busy} onClick={closeModal}>Annuler</Btn>
          <Btn kind="primary" disabled={busy} onClick={() => void go()}>{busy ? "Conversion…" : "Enregistrer sous…"}</Btn>
        </div>
      </div>
    </Dialog>
  );
}
