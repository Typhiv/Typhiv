// "Citation style" window: the list on the left, what it looks like with the project's own references on the right.
import { useEffect, useMemo, useState } from "react";
import { api, errMsg, type CiteState, type CiteStyle } from "../api";
import { readCiteState, setCiteStyle } from "../actions";
import { currentLang, t } from "../i18n";
import { isReadOnly } from "../lib/readonly";
import { basename } from "../lib/tree";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const KIND: Record<CiteStyle["kind"], string> = { number: "[1]", author: "(Curie, 1910)", note: "note¹", label: "[Cur10]", other: "" };

export function CiteStyleModal({ root }: { root: string }) {
  const [styles, setStyles] = useState<CiteStyle[]>([]);
  const [state, setState] = useState<CiteState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [shot, setShot] = useState<{ url?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const readOnly = isReadOnly(root);

  useEffect(() => {
    let live = true;
    Promise.all([api.citeStyles(), readCiteState(root)]).then(([list, s]) => {
      if (!live) return;
      setStyles(list); setState(s); setChosen(s.style ?? "ieee");
    }).catch((e) => { if (live) setError(errMsg(e)); });
    return () => { live = false; };
  }, [root]);

  useEffect(() => {
    if (!chosen) return;
    let live = true, url: string | undefined;
    const id = setTimeout(() => void api.citePreview(root, chosen, currentLang())
      .then((r) => { if (live) { url = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })); setShot({ url }); } })
      .catch((e) => { if (live) setShot({ error: errMsg(e) }); }), 60);
    return () => { live = false; clearTimeout(id); if (url) URL.revokeObjectURL(url); };
  }, [root, chosen]);

  const shown = useMemo(() => {
    const all: CiteStyle[] = [...(state?.own ?? []).map((f): CiteStyle => ({ id: f, name: basename(f), kind: "other", common: true })), ...styles];
    const query = q.trim().toLowerCase();
    return query ? all.filter((s) => `${s.name} ${s.id}`.toLowerCase().includes(query)) : all;
  }, [styles, state, q]);
  const current = state?.style?.replace(/^\//, "") ?? null;
  const use = async () => {
    setBusy(true);
    try { if (chosen && (await setCiteStyle(root, chosen))) closeModal(); } finally { setBusy(false); }
  };
  const row = (s: CiteStyle) => (
    <button key={s.id} role="option" aria-selected={s.id === chosen} data-testid={`cite-${s.id}`} onClick={() => setChosen(s.id)}
      className={cx("flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-[12px]", s.id === chosen ? "bg-acc/20" : "hover:bg-raise")}>
      <span className="min-w-0 flex-1" data-no-i18n>{s.name}</span>
      {s.id === current && <span className="shrink-0 text-ok" title="Style utilisé par le document">✓</span>}
      <span className="shrink-0 text-[11px] text-dim" data-no-i18n>{KIND[s.kind]}</span>
    </button>
  );
  const group = (title: string, list: CiteStyle[]) => list.length > 0 && <div><div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-dim">{title}</div>{list.map(row)}</div>;
  const nothing = state && !state.sources.length;

  return (
    <Dialog title="Style des citations" wide="full">
      <div className="space-y-3 text-[13px]" data-testid="cite-style">
        <p className="text-dim">La façon d'écrire les sources dans le texte et dans la bibliographie. Votre école ou votre éditeur dit souvent lequel utiliser.</p>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <div className="grid grid-cols-[300px_1fr] gap-4">
          <div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un style…" aria-label={t("Chercher un style…")} autoFocus className="w-full px-2 py-1.5" />
            <div role="listbox" aria-label={t("Style des citations")} className="mt-1 h-[46vh] overflow-auto rounded border border-line p-1">
              {group(t("Les plus demandés"), shown.filter((s) => s.common))}
              {group(t("Tous les autres"), shown.filter((s) => !s.common))}
              {styles.length > 0 && !shown.length && <p className="p-2 text-dim">Aucun résultat.</p>}
            </div>
          </div>
          <div className="min-w-0">
            <div className="grid h-[calc(46vh+34px)] place-items-center overflow-auto rounded border border-line bg-white p-2">
              {shot.error ? <p role="alert" className="p-4 text-[#b31b1b]" data-no-i18n>{shot.error}</p> : shot.url && <img src={shot.url} alt={t("Aperçu du style")} className="w-full" data-testid="cite-shot" />}
            </div>
          </div>
        </div>
        {nothing ? <p className="text-dim">Aucune source dans ce projet : l'aperçu montre des exemples. Un dossier « references » sera créé pour vos sources et votre glossaire.</p>
          : state && !state.placed && <p className="text-dim">Votre document n'a pas encore de bibliographie : elle sera ajoutée à la fin, avec ce style.</p>}
        {state?.style === null && <p className="text-warn">Le style est choisi par le code de votre modèle : il se change à cet endroit.</p>}
        <p className="text-[11px] text-dim">Un style propre à votre école ? Mettez son fichier .csl dans le projet : il apparaît dans la liste.</p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={closeModal}>Fermer</Btn>
        {!readOnly && <Btn kind="primary" disabled={busy || !chosen || !state || state.style === null || (state.placed && chosen === current)} onClick={() => void use()} data-testid="cite-use">Utiliser ce style</Btn>}
      </div>
    </Dialog>
  );
}
