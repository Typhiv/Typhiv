// "Sources" tab of the glossary window: the references of the project's .bib files, to read, change, delete, add, and place in the text.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errMsg, type BibSource, type ListedSource } from "../api";
import { goTo, placeSource, readCiteState, readSources, renameSource, saveSource } from "../actions";
import { t } from "../i18n";
import { bibFiles } from "../lib/bib-files";
import { refsCache } from "../lib/bridge";
import { isReadOnly } from "../lib/readonly";
import { FIELD_NAME, SOURCE_KINDS, authorLine, authorsOf, joinAuthors, nameIn, otherFields, shownFields, sourceKey, sourceMatches, titleOf, valueOf, withField, yearOf } from "../lib/sources";
import { useStore } from "../store";
import { closeModal } from "./Dialog";
import { Armed, Btn, cx } from "./ui";

/** `was`: word after "@" before the change. */
interface Form { was: string; source: BibSource; authors: string; file: string; isNew: boolean; own: boolean }
const blank = (file: string): Form => ({ was: "", source: { key: "", kind: "book", fields: [] }, authors: "", file, isNew: true, own: false });
const formOf = (source: BibSource, file: string, isNew: boolean): Form => ({ was: source.key, source, authors: authorsOf(valueOf(source, "author")).join("\n"), file, isNew, own: !isNew });

/** `onCount`: number shown on the tab. `onBusy`: the window stays open while something is being written. */
export function SourcesTab({ root, find = "", onCount, onBusy }: { root: string; find?: string; onCount: (n: number) => void; onBusy: (busy: boolean) => void }) {
  const online = useStore((s) => s.online);
  const [list, setList] = useState<ListedSource[] | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState(find);
  const [form, setForm] = useState<Form | null>(null);
  const [doi, setDoi] = useState("");
  const [busy, setBusy] = useState(false);
  const readOnly = isReadOnly(root);

  const load = useCallback(async () => {
    try {
      const [all, state] = await Promise.all([readSources(root), readCiteState(root)]);
      setList(all);
      setFiles(bibFiles({ used_bibs: refsCache[root]?.used_bibs ?? [], entries: [] }, state.sources));
    } catch (e) { setError(errMsg(e)); }
  }, [root]);
  useEffect(() => { void load(); }, [load]);
  const taken = useMemo(() => (key: string) => !!list?.some((s) => s.key === key) || !!refsCache[root]?.labels?.some((l) => l[0] === key) || !!refsCache[root]?.words?.some((w) => w[0] === key), [list, root]);
  useEffect(() => { if (list) onCount(list.length); }, [list, onCount]);
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  const shown = (list ?? []).filter((s) => sourceMatches(s, q));

  const edit = (change: (f: Form) => Form) => setForm((f) => {
    if (!f) return f;
    const next = change(f);
    return next.isNew && !next.own ? { ...next, source: { ...next.source, key: sourceKey(withField(next.source, "author", joinAuthors(next.authors)), taken) } } : next;
  });
  const run = async (work: () => Promise<string | null>, done: () => void) => {
    setBusy(true);
    setError(null);
    const bad = await work();
    if (bad) setError(bad); else { done(); await load(); }
    setBusy(false);
  };
  const ready = !!form && !busy && !!form.source.key && !!valueOf(form.source, "title").trim();
  const save = () => {
    if (!form || !ready) return;
    const source = withField(form.source, "author", joinAuthors(form.authors));
    const renamed = !form.isNew && source.key !== form.was;
    if ((form.isNew || renamed) && taken(source.key)) { setError(t("« @{key} » existe déjà dans ce projet : choisissez un autre mot.", { key: source.key })); return; }
    void run(() => (renamed ? renameSource(root, form.file, form.was, source.key, source) : saveSource(root, form.file, form.isNew ? "add" : "change", source)), () => { setForm(null); setDoi(""); });
  };
  const place = (s: ListedSource) => void run(() => placeSource(root, s), closeModal);
  /** DOI (internet) or pasted BibTeX entry: fills the form in; nothing is written yet. */
  const fill = async () => {
    setBusy(true);
    setError(null);
    try {
      const source = await api.sourcesParse(doi.trim().startsWith("@") ? doi : await api.bibDoi(doi));
      // The key given by doi.org ("Curie_1910") is replaced by ours, shorter; one written by the user stays.
      const next = formOf(source, form!.file, true), own = doi.trim().startsWith("@") && !taken(source.key);
      setForm({ ...next, own, source: { ...source, key: own ? source.key : sourceKey(source, taken) } });
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  };

  const input = (name: string) => {
    const real = nameIn(form!.source, name);
    return (
      <label key={name} className="block text-[12px]"><span className="text-dim">{t(FIELD_NAME[name]!)}</span>
        <input value={valueOf(form!.source, real)} disabled={busy} data-writing data-testid={`source-${name}`} onChange={(e) => edit((f) => ({ ...f, source: withField(f.source, real, e.target.value) }))}
          onKeyDown={(e) => { if (e.key === "Enter") save(); }} className="mt-0.5 w-full px-2 py-1.5" />
      </label>
    );
  };
  const kinds = form && !SOURCE_KINDS.some((k) => k.id === form.source.kind) ? [{ id: form.source.kind, label: form.source.kind }, ...SOURCE_KINDS] : SOURCE_KINDS;
  const others = form ? otherFields(form.source) : [];

  return (
      <div className="space-y-3" data-testid="sources">
        <p className="text-dim">{t("Toutes les sources des fichiers .bib du projet, Zotero compris. « Placer » met la citation là où est le curseur, et ajoute la bibliographie au document si elle manque.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && !form && <Btn kind="primary" data-testid="source-new" onClick={() => { setError(null); setForm(blank(files[0] ?? "")); }}>＋ Ajouter une source</Btn>}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une source…" aria-label="Chercher une source…" className="ml-auto w-52 px-2 py-1 text-[12px]" />
        </div>
        {form && (
          <div className="space-y-2 rounded border border-line p-3" data-testid="source-form">
            {form.isNew && (
              <div className="rounded bg-raise p-2 text-[12px]">
                <div className="flex gap-1">
                  <input value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="Numéro DOI (10.1000/xyz) ou entrée BibTeX" aria-label="Numéro DOI (10.1000/xyz) ou entrée BibTeX" className="min-w-0 flex-1 px-2 py-1" data-testid="source-doi" />
                  <Btn disabled={busy || !doi.trim() || (!online && !doi.trim().startsWith("@"))} onClick={() => void fill()} data-testid="source-fill">{busy ? "…" : "Remplir"}</Btn>
                </div>
                <p className="mt-1 text-[11px] text-dim">Le DOI est le numéro d'un article, écrit sur sa première page : Typhiv trouve l'auteur, le titre et l'année sur internet. Sinon, remplissez les cases à la main.</p>
              </div>
            )}
            <div className="grid grid-cols-[1fr_2fr] gap-3">
              <label className="block text-[12px]"><span className="text-dim">Type</span>
                <select value={form.source.kind} disabled={busy} onChange={(e) => edit((f) => ({ ...f, source: { ...f.source, kind: e.target.value } }))} className="mt-0.5 w-full px-2 py-1.5" data-testid="source-kind">
                  {kinds.map((k) => <option key={k.id} value={k.id}>{t(k.label)}</option>)}
                </select>
              </label>
              {input("title")}
              <label className="block text-[12px]"><span className="text-dim">{t("À écrire après @")}</span>
                <input value={form.source.key} disabled={busy} spellCheck={false} data-testid="source-key" onChange={(e) => edit((f) => ({ ...f, own: true, source: { ...f.source, key: e.target.value.replace(/[^\p{L}\p{N}_:.-]/gu, "") } }))} className="mt-0.5 w-full px-2 py-1.5 font-mono" />
                {!form.isNew && form.source.key !== form.was && <span className="mt-1 block text-[11px] text-warn">{t("@{key} sera changé dans tout le texte.", { key: form.was })}</span>}
                <span className="mt-2 block text-dim">{t("Année")}</span>
                <input value={valueOf(form.source, nameIn(form.source, "year"))} disabled={busy} data-testid="source-year" onChange={(e) => edit((f) => ({ ...f, source: withField(f.source, nameIn(f.source, "year"), e.target.value) }))} className="mt-0.5 w-full px-2 py-1.5" />
              </label>
              <label className="block text-[12px]"><span className="text-dim">{t("Auteurs : un par ligne, « Nom, Prénom »")}</span>
                <textarea rows={4} value={form.authors} disabled={busy} data-writing spellCheck={false} data-testid="source-author" onChange={(e) => edit((f) => ({ ...f, authors: e.target.value }))} className="mt-0.5 block max-h-[24vh] w-full resize-y px-2 py-1.5 [field-sizing:content] min-h-24" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">{shownFields(form.source).map(input)}</div>
            {others.length > 0 && <p className="text-[11px] text-dim">{t("Gardés tels quels dans le fichier : {names}", { names: others.join(", ") })}</p>}
            <div className="flex items-center justify-end gap-2">
              {form.isNew && files.length > 1 && (
                <select value={form.file} aria-label="Ajouter à ce fichier .bib" title="Ajouter à ce fichier .bib" onChange={(e) => setForm({ ...form, file: e.target.value })} className="mr-auto px-2 py-1 font-mono text-[12px]" data-testid="source-file">
                  {files.map((f) => <option key={f} value={f} data-no-i18n>{f}</option>)}
                </select>
              )}
              <Btn disabled={busy} onClick={() => { setForm(null); setError(null); }}>Annuler</Btn>
              <Btn kind="primary" disabled={!ready} onClick={save} data-testid="source-save">{form.isNew ? "Ajouter" : "Enregistrer"}</Btn>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}

        <ul className="max-h-[46vh] divide-y divide-line overflow-auto">
          {shown.map((s) => (
            <li key={s.file + s.line} className="flex items-center gap-3 py-1.5" data-testid={`source-item-${s.key}`}>
              <button className="w-32 shrink-0 truncate text-left font-mono text-[12px] text-acc" title={t("Ouvrir le fichier {file}", { file: s.file })} onClick={() => { closeModal(); void goTo(root, s.file, s.line); }} data-no-i18n>@{s.key}</button>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b data-no-i18n>{titleOf(s)}</b>{!titleOf(s) && <i className="text-dim">(sans titre)</i>}<div className="text-[12px] text-dim" data-no-i18n>{[authorLine(s), yearOf(s)].filter(Boolean).join(" · ")}</div></div>
              <span className={cx("shrink-0 text-[11px] text-dim")}>{s.uses === 0 ? t("pas utilisé") : s.uses === 1 ? t("1 fois") : t("{n} fois", { n: s.uses })}</span>
              {!readOnly && <Btn disabled={busy} onClick={() => place(s)} title="Met la citation là où est le curseur" data-testid={`source-place-${s.key}`}>Placer</Btn>}
              {!readOnly && s.editable && <Btn disabled={busy} onClick={() => { const { key, kind, fields } = s; setError(null); setForm(formOf({ key, kind, fields }, s.file, false)); }}>Modifier</Btn>}
              {!readOnly && s.editable && <Armed label="Supprimer" armedLabel={t("Vraiment ?")} danger disabled={busy} onRun={() => run(() => saveSource(root, s.file, "delete", s, s.uses), () => {})} />}
            </li>
          ))}
        </ul>
        {list && !shown.length && !form && <p className="text-dim">{q ? "Aucun résultat." : "Aucune source pour l'instant : ajoutez la première, Typhiv prépare le fichier."}</p>}
      </div>
  );
}
