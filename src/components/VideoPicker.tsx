// Menu « / » → « Vidéo » : choisir un fichier ou coller un chemin ou un lien, le lier ou le copier, choisir l'image d'aperçu.
import { useEffect, useRef, useState } from "react";
import { api, errMsg, type VideoPicked } from "../api";
import { addVideo, grabFrame, pickVideo, streamUrl } from "../actions";
import { t } from "../i18n";
import { editors } from "../lib/bridge";
import { GITHUB_MAX, megabytes, parseEmbed, SITE_NAMES } from "../lib/videos";
import { closeModal, Dialog } from "./Dialog";
import { Btn, Field } from "./ui";

export function VideoPicker({ root }: { root: string }) {
  const [text, setText] = useState("");
  const [v, setV] = useState<VideoPicked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copy, setCopy] = useState(false);
  const [poster, setPoster] = useState(true);
  const [auto, setAuto] = useState(false);
  const [loop, setLoop] = useState(false);
  const [muted, setMuted] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const seq = useRef(0);

  const look = async (raw: string) => {
    const n = ++seq.current;
    setError(null); setV(null);
    if (!raw.trim()) return;
    try {
      const got = await api.videoDescribe(root, raw);
      if (n === seq.current) setV(got);
    } catch (e) { if (n === seq.current) setError(errMsg(e)); }
  };
  useEffect(() => { const id = setTimeout(() => void look(text), 350); return () => clearTimeout(id); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = v?.path ?? null, online = v?.online;
  useEffect(() => {
    setUrl(null); setUnread(false);
    if (!path || online) return;
    let live = true, id: string | null = null;
    api.videoOpen(root, null, path).then((x) => { if (live) { id = x; setUrl(streamUrl(x)); } else void api.videoClose(x).catch(() => {}); }).catch((e) => live && setError(errMsg(e)));
    return () => { live = false; if (id) void api.videoClose(id).catch(() => {}); };
  }, [root, path, online]);

  const embed = v?.web ? parseEmbed(v.source) : null;
  const canPoster = !!url && !unread;
  const insert = async () => {
    if (!v) return;
    setBusy(true);
    const frame = poster && canPoster && player.current ? grabFrame(player.current) : null;
    const ok = await addVideo(root, v, { copy: copy && !v.inside && !v.web, frame, autoplay: auto, looped: loop, muted });
    setBusy(false);
    if (ok) { closeModal(); setTimeout(() => editors[root]?.focus(), 0); }
  };
  const check = (label: string, on: boolean, set: (b: boolean) => void, id: string) => (
    <label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} data-testid={id} />{label}</label>
  );
  return (
    <Dialog title={t("Ajouter une vidéo")} wide>
      <div className="space-y-3" data-testid="video-picker">
        <div className="flex items-end gap-2">
          <div className="flex-1"><Field label={t("Chemin du fichier, ou lien (YouTube, Vimeo…)")}>
            <input autoFocus value={text} onChange={(e) => setText(e.target.value)} className="w-full px-2 py-1.5" data-testid="video-text" spellCheck={false} />
          </Field></div>
          <Btn className="py-1.5" data-testid="video-choose" onClick={() => void (async () => { const p = await pickVideo(t("Choisir une vidéo")); if (p) setText(p); })()}>{t("Choisir un fichier…")}</Btn>
        </div>
        {error && <p className="text-[13px] text-bad" data-testid="video-error">{t(error)}</p>}
        {!v && !error && <p className="text-[12px] text-dim">{t("MP4 ou WebM, dans le projet ou ailleurs sur l'ordinateur (Bureau, OneDrive…). La vidéo est lue pendant la présentation (F5) ; le PDF montre une image.")}</p>}
        {v?.web && (
          <p className="text-[13px]" data-testid="video-web">
            {embed ? t("Vidéo {site} : elle sera lue dans la diapositive. Il faut internet pendant la présentation.", { site: SITE_NAMES[embed.site] })
              : v.share ? t("Ce lien OneDrive ouvre une page, pas une vidéo : un bouton l'ouvrira dans le navigateur. Le plus sûr est de choisir le fichier synchronisé dans votre dossier OneDrive.")
              : t("Ce site n'a pas de lecteur intégré dans Typhiv : un bouton ouvrira le lien dans le navigateur.")}
          </p>
        )}
        {v && !v.web && (
          <div className="space-y-2">
            <p className="break-all text-[12px] text-dim"><span className="font-medium text-fg" data-no-i18n>{v.name}</span> · {megabytes(v.size)} · <span data-no-i18n>{v.path}</span></p>
            {v.online && <p className="text-[13px] text-warn">{t("Cette vidéo est « en ligne seulement » dans OneDrive : elle n'est pas encore sur cet ordinateur.")}</p>}
            {url && !unread && <video ref={player} src={url} crossOrigin="anonymous" controls muted playsInline preload="auto" controlsList="nodownload nofullscreen" className="max-h-[38vh] w-full rounded bg-black" data-testid="video-preview"
              onLoadedMetadata={(e) => { e.currentTarget.currentTime = Math.min(1, (e.currentTarget.duration || 0) / 2); }} onError={() => setUnread(true)} />}
            {unread && <p className="text-[13px] text-warn">{t("Cette vidéo ne peut pas être lue ici (codage non pris en charge). Le plus sûr : MP4 avec le codage H.264.")}</p>}
            {canPoster && check(t("Enregistrer l'image affichée ci-dessus dans le projet : c'est elle que montrent le document et le PDF"), poster, setPoster, "video-poster")}
            {!v.inside && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("Où garder la vidéo")}>
                {([[false, t("Lier"), t("Le fichier reste où il est. Pas de copie, mais vos collègues et vos autres ordinateurs ne l'auront pas forcément.")],
                  [true, t("Copier dans le projet"), t("La vidéo suit le projet partout ({size} de plus).", { size: megabytes(v.size) })]] as const).map(([c, title, hint]) => (
                  <button key={title} role="radio" aria-checked={copy === c} disabled={c && v.online} onClick={() => setCopy(c)} data-testid={c ? "video-copy" : "video-link"}
                    className={"rounded border p-2 text-left disabled:opacity-40 " + (copy === c ? "border-acc bg-acc/10" : "border-line hover:bg-raise")}>
                    <span className="block text-[13px] font-semibold">{title}</span><span className="block text-[11px] leading-snug text-dim">{hint}</span>
                  </button>
                ))}
              </div>
            )}
            {(copy || v.inside) && v.size > GITHUB_MAX && <p className="text-[13px] text-warn" data-testid="video-heavy">{t("Plus de 100 Mo : GitHub refuse ce fichier. Il restera sur votre ordinateur, vos collègues ne le recevront pas.")}</p>}
          </div>
        )}
        {v && (!v.web || embed) && (
          <div className="flex flex-wrap gap-4 border-t border-line pt-2">
            {check(t("Démarre toute seule"), auto, setAuto, "video-auto")}
            {check(t("Recommence à la fin"), loop, setLoop, "video-loop")}
            {check(t("Sans le son au départ"), muted, setMuted, "video-muted")}
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center gap-2">
        <span className="flex-1 text-[11px] text-dim">{t("Ajoute aussi video.typ au projet (le fichier qui dessine le cadre de la vidéo).")}</span>
        <Btn onClick={closeModal}>{t("Annuler")}</Btn>
        <Btn kind="primary" disabled={!v || busy} onClick={() => void insert()} data-testid="video-insert">{busy ? t("Copie…") : t("Insérer la vidéo")}</Btn>
      </div>
    </Dialog>
  );
}
