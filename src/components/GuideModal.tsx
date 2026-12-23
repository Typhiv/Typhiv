// Guide complet de Typhiv (PDF) : lu dans l'application, sans internet, et téléchargeable. Les PDF sont dans le programme (cmd_app::guide_pdf).
import { useEffect, useState } from "react";
import { saveGuide } from "../actions";
import { api, errMsg } from "../api";
import { currentLang } from "../i18n";
import { GUIDES, guideFor, type GuideLang } from "../lib/guide";
import { useStore } from "../store";
import { Btn, Seg } from "./ui";

export function GuideModal({ onClose }: { onClose: () => void }) {
  const [lang, setLang] = useState<GuideLang>(guideFor(currentLang()));
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Linux : la fenêtre de l'application ne sait pas afficher un PDF.
  const linux = useStore((s) => s.info?.os === "linux");
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  useEffect(() => {
    if (linux) return;
    let alive = true, made: string | null = null;
    setUrl(null);
    setError("");
    api.guidePdf(lang).then((b) => {
      if (!alive) return;
      made = URL.createObjectURL(new Blob([Uint8Array.from(atob(b.data), (c) => c.charCodeAt(0))], { type: b.mime }));
      setUrl(made);
    }).catch((e) => alive && setError(errMsg(e)));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [lang, linux]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex h-[92vh] w-[1100px] max-w-[96vw] flex-col rounded-lg border border-line bg-pane p-4 shadow-2xl" role="dialog" aria-label="Guide complet de Typhiv">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold">Guide complet de Typhiv</h2>
          <span data-no-i18n><Seg value={lang} onChange={(v) => setLang(v as GuideLang)} options={GUIDES.map((g) => [g.lang, g.label])} /></span>
          <Btn kind="primary" className="ml-auto" disabled={busy} onClick={() => { setBusy(true); void saveGuide(lang).finally(() => setBusy(false)); }}>⬇ Télécharger le PDF…</Btn>
          <Btn kind="ghost" onClick={onClose}>Fermer</Btn>
        </div>
        <div className="min-h-0 flex-1">
          {linux ? <p className="p-6 text-dim">Sous Linux, le guide ne peut pas s'afficher ici : téléchargez-le, puis ouvrez-le avec votre lecteur de PDF.</p>
            : error ? <p className="p-6 text-bad">{error}</p>
            : url ? <iframe title="Guide complet de Typhiv" src={url} className="h-full w-full rounded bg-white" />
            : <p className="p-6 text-dim">Chargement…</p>}
        </div>
      </div>
    </div>
  );
}
