// "Accessible PDF" window (PDF/UA): what Typst requires, with a field to answer beside each image.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg, type AccessIssue, type AccessReport } from "../api";
import { exportDoc, goTo, requestOf, writeAccess } from "../actions";
import { t } from "../i18n";
import { isReadOnly } from "../lib/readonly";
import { Dialog, closeModal } from "./Dialog";
import { Btn } from "./ui";

function Picture({ root, path }: { root: string; path: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    void api.readBlob(root, path).then((b) => { if (live) setSrc(`data:${b.mime};base64,${b.data}`); }).catch(() => {});
    return () => { live = false; };
  }, [root, path]);
  return <span className="grid h-20 w-24 shrink-0 place-items-center overflow-hidden rounded border border-line bg-white p-1">{src && <img src={src} alt="" className="max-h-full max-w-full object-contain" />}</span>;
}

export function AccessModal({ root }: { root: string }) {
  const [rep, setRep] = useState<AccessReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  const readOnly = isReadOnly(root);

  const check = useCallback(async () => {
    const mine = ++turn.current, req = requestOf(root);
    setError(null);
    if (!req) return setError(t("Aucun fichier .typ à compiler."));
    try {
      const r = await api.accessCheck(req);
      if (turn.current !== mine) return;
      setRep(r);
      setAnswers(Object.fromEntries(r.issues.flatMap((i, k) => (i.kind === "title" && r.title ? [[k, r.title.replace(/«[^»]*»/g, "").replace(/\s+/g, " ").trim()]] : []))));
    } catch (e) { if (turn.current === mine) { setRep(null); setError(errMsg(e)); } }
  }, [root]);
  useEffect(() => { void check(); return () => { turn.current++; }; }, [check]);

  const write = async () => {
    if (!rep) return;
    setBusy(true);
    try { await writeAccess(root, rep.issues.map((issue, k) => ({ issue, text: answers[k] ?? "" }))); await check(); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };
  const go = (i: AccessIssue) => { closeModal(); void goTo(root, i.file!, i.line, i.column); };
  const given = rep?.issues.some((i, k) => i.fix && answers[k]?.trim());
  const field = (k: number, label: string) => (
    <input value={answers[k] ?? ""} aria-label={label} placeholder={label} disabled={readOnly || busy} data-writing data-testid={`access-${k}`} className="w-full px-2 py-1.5"
      onChange={(e) => setAnswers({ ...answers, [k]: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && given) void write(); }} />
  );
  const what = (i: AccessIssue, k: number) => {
    if (i.kind === "title") return <><b>Titre du document</b>{field(k, t("Titre du document"))}</>;
    if (i.kind === "alt" && i.fix) return <><b>{i.image ? "Que montre cette image ?" : "Que montre ce dessin ?"}</b>{field(k, t("Une phrase courte, par exemple : carte de l'Europe en 1914"))}</>;
    if (i.kind === "alt") return <b>Élément sans description, à compléter dans le code avec « alt: "…" »</b>;
    if (i.kind === "heading") return <><b>Un niveau de titre est sauté</b><p className="text-dim">Après un titre « = », le suivant doit être « = » ou « == », pas « === ». Le premier titre du document commence par un seul « = ».</p></>;
    return <><b>À corriger dans le code</b><p className="text-dim" data-no-i18n>{i.message}</p></>;
  };

  return (
    <Dialog title="PDF accessible (PDF/UA)" wide>
      <div className="space-y-3 text-[13px]" data-testid="access">
        <p className="text-dim">Un PDF qu'une personne aveugle peut écouter avec un lecteur d'écran. Des écoles et des administrations le demandent.</p>
        {!rep && !error && <p>Vérification du document…</p>}
        {error && <p role="alert" className="text-bad">{error}</p>}
        {rep?.ok && <p className="rounded border border-ok/50 bg-ok/10 p-3 font-medium" data-testid="access-ok">✓ Tout y est : le PDF accessible peut être enregistré.</p>}
        {rep && !rep.ok && <p className="font-medium">{rep.issues.length === 1 ? t("Il manque une information.") : t("Il manque {n} informations.", { n: rep.issues.length })}</p>}
        <ul className="space-y-2">
          {rep?.issues.map((i, k) => (
            <li key={k} className="flex gap-3 rounded border border-line p-2">
              {i.image && <Picture root={root} path={i.image} />}
              <div className="min-w-0 flex-1 space-y-1">
                {what(i, k)}
                {i.kind !== "title" && i.code && <code className="block truncate text-[11px] text-dim" data-no-i18n>{i.code}</code>}
              </div>
              {i.file && !i.file.startsWith("@") && i.kind !== "title" && <Btn className="self-start" onClick={() => go(i)}>Aller voir</Btn>}
            </li>
          ))}
        </ul>
        {rep && rep.formulas > 0 && <p className="text-[12px] text-dim">{rep.formulas === 1 ? t("Votre formule reçoit une description toute seule : son écriture dans le code (« x^2 »). Elle n'est ajoutée que dans le PDF.") : t("Vos {n} formules reçoivent une description toutes seules : leur écriture dans le code (« x^2 »). Elle n'est ajoutée que dans le PDF.", { n: rep.formulas })}</p>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={closeModal}>Fermer</Btn>
        {rep && !rep.ok && !readOnly && <Btn kind="primary" disabled={!given || busy} onClick={() => void write()} data-testid="access-write">Ajouter au document</Btn>}
        {rep?.ok && <Btn kind="primary" onClick={() => { closeModal(); void exportDoc(root, "pdfua", "ask"); }} data-testid="access-save">Enregistrer le PDF accessible…</Btn>}
      </div>
    </Dialog>
  );
}
