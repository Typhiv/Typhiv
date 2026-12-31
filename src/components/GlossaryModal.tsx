// "Glossary" window: acronyms, abbreviations and words to explain, in the project's own lists.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errMsg, type GlossList, type GlossWord, type Glossary } from "../api";
import { goTo, mainAsker, placeWord, readGlossary, readSources, saveWord } from "../actions";
import { t } from "../i18n";
import { refsCache } from "../lib/bridge";
import { KIND_NAME, emptyWord, keyFor, matches, tabsOf } from "../lib/glossary";
import { isReadOnly } from "../lib/readonly";
import { Dialog, closeModal } from "./Dialog";
import { SourcesTab } from "./SourcesTab";
import { Armed, Btn, cx } from "./ui";

type List = Pick<GlossList, "kind" | "name" | "file"> & { words: GlossList["words"] };

/** Long explanation of the list: two lines, then all of it on a click. */
export function Explanation({ text, open: start = false }: { text: string; open?: boolean }) {
  const [open, setOpen] = useState(start);
  const long = text.length > 110;
  return (
    <div className="text-[12px] text-dim">
      <div className={cx("[overflow-wrap:anywhere]", long && !open && "line-clamp-2")} data-no-i18n>{text}</div>
      {long && <button type="button" aria-expanded={open} className="text-[11px] text-acc hover:underline" onClick={() => setOpen(!open)}>{open ? t("▴ Réduire") : t("▾ Tout lire")}</button>}
    </div>
  );
}

/** Everything to refer to in one window (asked by the user, 31 Dec 2026): acronyms, abbreviations, glossary and sources. */
export function GlossaryModal({ root, start, find }: { root: string; start?: "sources"; find?: string }) {
  const [sources, setSources] = useState(start === "sources");
  const [count, setCount] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const [question, setQuestion] = useState<{ files: string[]; file: string; answer: (file: string | null) => void } | null>(null);
  const pending = useRef<((file: string | null) => void) | null>(null);
  useEffect(() => {
    mainAsker.current = (files) => new Promise((resolve) => {
      const answer = (file: string | null) => { pending.current = null; setQuestion(null); resolve(file); };
      pending.current = answer;
      setQuestion({ files, file: files[0]!, answer });
    });
    return () => { mainAsker.current = null; pending.current?.(null); };
  }, []);
  useEffect(() => { void readSources(root).then((s) => setCount(s.length), () => {}); }, [root]);
  const [g, setG] = useState<Glossary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ word: GlossWord; isNew: boolean; own: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const readOnly = isReadOnly(root);

  const load = useCallback(async () => { try { setG(await readGlossary(root)); } catch (e) { setError(errMsg(e)); } }, [root]);
  useEffect(() => { void load(); }, [load]);
  const lists: List[] = useMemo(() => tabsOf(g?.lists ?? []), [g]);
  const made = !!g?.lists.some((l) => l.file === lists[Math.min(at, lists.length - 1)]!.file);
  const list = lists[Math.min(at, lists.length - 1)]!;
  const taken = (key: string) => lists.some((l) => l.words.some((w) => w.key === key)) || !!refsCache[root]?.entries.some((e) => e.key === key) || !!refsCache[root]?.labels.some((l) => l[0] === key);
  const shown = list.words.filter((w) => matches(w, q));

  const run = async (action: "add" | "change" | "delete", word: GlossWord) => {
    setBusy(true);
    setError(null);
    const bad = await saveWord(root, list, action, word);
    if (bad) setError(bad);
    else { if (action !== "delete") setForm(action === "add" ? { word: emptyWord(), isNew: true, own: false } : null); await load(); }
    setBusy(false);
  };
  const edit = (patch: Partial<GlossWord>) => setForm((f) => {
    if (!f) return f;
    const word = { ...f.word, ...patch }, own = f.own || patch.key !== undefined;
    if (f.isNew && !own && patch.short !== undefined) word.key = keyFor(patch.short, taken);
    return { ...f, word, own };
  });
  const place = async (key: string) => { setBusy(true); const bad = await placeWord(root, key); setBusy(false); setError(bad); if (!bad) closeModal(); };
  const ready = !!form?.word.short.trim() && !!form.word.key && !busy;
  const save = () => { if (form && ready) void run(form.isNew ? "add" : "change", form.word); };
  const field = (name: keyof GlossWord, label: string, sample: string, more?: ReactNode) => (
    <label className="block text-[12px]"><span className="text-dim">{label}</span>
      <input value={form!.word[name]} placeholder={sample} data-writing data-testid={`gloss-${name}`} disabled={busy || (name === "key" && !form!.isNew)} spellCheck={name !== "key"}
        onChange={(e) => edit({ [name]: name === "key" ? e.target.value.replace(/[^\p{L}\p{N}_-]/gu, "") : e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") save(); }} className={cx("mt-0.5 w-full px-2 py-1.5", name === "key" && "font-mono")} />
      {more}
    </label>
  );
  const term = list.kind === "terms";

  return (
    <Dialog title="Glossaire, abréviations et sources" wide onClose={() => { if (!busy && !writing) closeModal(); }}>
      <div className="space-y-3 text-[13px]" data-testid="glossary">
        {question && (
          <div className="space-y-2 rounded border border-acc p-3" role="alertdialog" data-testid="main-question">
            <b className="block">Quel est votre document principal ?</b>
            <p className="text-[12px] text-dim">C'est là que Typhiv ajoute l'import et les listes. Votre réponse est retenue pour ce projet.</p>
            <div className="flex gap-2">
              <select autoFocus value={question.file} aria-label="Quel est votre document principal ?" onChange={(e) => setQuestion({ ...question, file: e.target.value })} className="min-w-0 flex-1 px-2 py-1.5 font-mono text-[12px]" data-testid="main-file">
                {question.files.map((f) => <option key={f} value={f} data-no-i18n>{f}</option>)}
              </select>
              <Btn onClick={() => question.answer(null)}>Annuler</Btn>
              <Btn kind="primary" onClick={() => question.answer(question.file)} data-testid="main-ok">Utiliser ce fichier</Btn>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1" role="tablist">
          {lists.map((l, i) => (
            <button key={l.file + l.name} role="tab" aria-selected={!sources && l === list} data-testid={`gloss-tab-${l.kind}`} onClick={() => { setSources(false); setAt(i); setForm(null); setError(null); void load(); }}
              className={cx("rounded border px-2.5 py-1 text-[12px]", !sources && l === list ? "border-acc bg-acc/15" : "border-line hover:bg-raise")}>{t(KIND_NAME[l.kind])} ({l.words.length})</button>
          ))}
          <button role="tab" aria-selected={sources} data-testid="gloss-tab-sources" onClick={() => { setSources(true); setForm(null); setError(null); }}
            className={cx("rounded border px-2.5 py-1 text-[12px]", sources ? "border-acc bg-acc/15" : "border-line hover:bg-raise")}>{t("Sources")}{count !== null && ` (${count})`}</button>
          {!sources && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un mot…" aria-label={t("Chercher un mot…")} className="ml-auto w-44 px-2 py-1 text-[12px]" />}
        </div>
        {!sources && <p className="text-dim">{t("Écrivez @hei dans le texte : la première fois, le lecteur voit « Haute École d'Ingénierie (HEI) », ensuite « HEI ». Les listes n'apparaissent dans le document qu'avec les mots vraiment utilisés.")}</p>}
        {sources && <SourcesTab root={root} find={find} onCount={setCount} onBusy={setWriting} />}

        {!sources && !readOnly && !form && <Btn kind="primary" data-testid="gloss-new" onClick={() => { setError(null); setForm({ word: emptyWord(), isNew: true, own: false }); }}>＋ Ajouter un mot</Btn>}
        {form && (
          <div className="space-y-2 rounded border border-line p-3" data-testid="gloss-form">
            <div className="grid grid-cols-[1fr_2fr] gap-3">
              {field("short", term ? t("Mot") : t("Forme courte"), term ? t("couple") : t("HEI"))}
              {field("long", term ? t("Forme longue (facultatif)") : t("Forme longue"), term ? "" : "Haute École d'Ingénierie")}
              {field("key", t("À écrire après @"), "hei")}
            </div>
            <label className="block text-[12px]"><span className="text-dim">{term ? t("Explication") : t("Explication (facultatif)")}</span>
              {/* Grows with the text, and its corner can be pulled; the list keeps one paragraph, so a line break becomes a space. */}
              <textarea rows={3} value={form.word.description} placeholder={t("Une phrase, affichée dans la liste")} data-writing data-testid="gloss-description" disabled={busy}
                onChange={(e) => edit({ description: e.target.value.replace(/\s*[\r\n]+\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }}
                className="mt-0.5 block max-h-[34vh] min-h-16 w-full resize-y px-2 py-1.5 [field-sizing:content]" />
            </label>
            <details><summary className="cursor-pointer text-[12px] text-dim">Pluriel (facultatif)</summary>
              <div className="mt-1 grid grid-cols-[1fr_2fr] gap-3">{field("plural", t("Forme courte au pluriel"), "")}{field("longplural", t("Forme longue au pluriel"), "")}</div>
              <p className="mt-1 text-[11px] text-dim">{t("Dans le texte : @{key}:pl", { key: form.word.key || "hei" })}</p>
            </details>
            <div className="flex justify-end gap-2">
              <Btn disabled={busy} onClick={() => { setForm(null); setError(null); }}>Annuler</Btn>
              <Btn kind="primary" disabled={!ready} onClick={save} data-testid="gloss-save">{form.isNew ? "Ajouter" : "Enregistrer"}</Btn>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}

        {!sources && <ul className="max-h-[38vh] divide-y divide-line overflow-auto">
          {shown.map((w) => (
            <li key={w.key} className="group flex items-center gap-3 py-1.5" data-testid={`gloss-word-${w.key}`}>
              <button className="w-28 shrink-0 truncate text-left font-mono text-[12px] text-acc" title={t("Ouvrir le fichier {file}", { file: list.file })} onClick={() => { closeModal(); void goTo(root, list.file, w.line); }} data-no-i18n>@{w.key}</button>
              <div className="min-w-0 flex-1" data-no-i18n><b>{w.short}</b>{w.long && <> · {w.long}</>}{w.description && <Explanation text={w.description} />}</div>
              <span className="shrink-0 text-[11px] text-dim">{w.uses === 0 ? t("pas utilisé") : w.uses === 1 ? t("1 fois") : t("{n} fois", { n: w.uses })}</span>
              {!readOnly && <Btn disabled={busy} title="Met le mot là où est le curseur" onClick={() => void place(w.key)} data-testid={`gloss-place-${w.key}`}>Placer</Btn>}
              {!readOnly && <Btn disabled={busy} onClick={() => { const { line: _l, uses: _u, ...word } = w; setError(null); setForm({ word, isNew: false, own: true }); }}>Modifier</Btn>}
              {!readOnly && <Armed label="Supprimer" armedLabel={w.uses ? t("Utilisé dans le texte : supprimer ?") : t("Vraiment ?")} danger disabled={busy} onRun={() => run("delete", w)} />}
            </li>
          ))}
        </ul>}
        {!sources && g && !shown.length && !form && <p className="text-dim">{q ? "Aucun résultat." : "Cette liste est vide."}</p>}
      </div>
      <div className="mt-4 flex items-center gap-2">
        {!sources && made && <button className="text-[12px] text-dim underline hover:text-fg" onClick={() => { closeModal(); void goTo(root, list.file, 1); }}>{t("Ouvrir le fichier {file}", { file: list.file })}</button>}
        <Btn className="ml-auto" onClick={closeModal}>Fermer</Btn>
      </div>
    </Dialog>
  );
}
