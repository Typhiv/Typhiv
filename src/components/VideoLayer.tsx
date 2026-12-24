// Vrais lecteurs vidéo posés sur la diapositive, exactement à la place du cadre de `#video("…")` (place donnée par Typst).
// Rien ne démarre tout seul (sauf `automatique: true`) : bouton ▶, touche K, ou l'écran du présentateur. Le lecteur disparaît
// avec la diapositive (lecture et son arrêtés) et reste le même d'une étape à l'autre.
import { useEffect, useRef, useState } from "react";
import { api, errMsg, type VideoMark, type VideoStatus } from "../api";
import { openInBrowser, streamUrl } from "../actions";
import { t } from "../i18n";
import { dropPlayer, setPlayer, usePlayers } from "../lib/players";
import type { PlayerOp, PlayerState } from "../lib/second-window";
import { EMBED_ORIGIN, embedUrl, parseEmbed, resumeAt, SITE_NAMES, siteNews, siteOrder, siteSet, stateOf, stateText, type Embed, type Placed, type SiteAnswers } from "../lib/videos";
import { VideoActions } from "./VideoState";

interface Common { id: string; mark: VideoMark; name: string; /** écran noir ou blanc : la vidéo se met en pause */ hidden: boolean; /** l'écran du présentateur est ouvert : les commandes y sont, le public ne voit que la vidéo */ bare: boolean }

const about = (mark: VideoMark, start: number): Pick<PlayerState, "source" | "start" | "box"> => ({ source: mark.source, start, box: { x: mark.x, y: mark.y, width: mark.width, height: mark.height } });

/** Bouton posé sur l'image tant que la vidéo n'a pas été lancée (l'image de la diapositive montre déjà ▶). */
const Cover = ({ name, run, wait }: { name: string; run: () => void; wait?: boolean }) => (
  <button className="absolute inset-0 cursor-pointer bg-transparent hover:bg-white/5" aria-label={t("Lancer la vidéo {name}", { name })} title={t("Lancer la vidéo (K)")} data-testid="video-start" onClick={run}>
    {wait && <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[12px] text-white">{t("Chargement…")}</span>}
  </button>
);

/** Message sous l'image : jamais d'écran noir. */
const Notice = ({ text, children }: { text: string; children?: React.ReactNode }) => (
  <div className="absolute inset-x-0 bottom-0 max-h-full overflow-auto bg-black/80 p-2 text-[13px] leading-snug text-white" data-testid="video-notice">
    <p className="mb-1.5">{text}</p>{children}
  </div>
);

/** Fichier de l'ordinateur, lu en continu par le moteur. */
function FilePlayer({ root, id, mark, name, hidden, bare }: Common & { root: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const el = useRef<HTMLVideoElement>(null);
  const resume = useRef(false);
  const { start, end, looped, autoplay, muted } = mark;
  useEffect(() => {
    let live = true, opened: string | null = null;
    api.videoOpen(root, mark.source, null).then((x) => {
      if (!live) return void api.videoClose(x).catch(() => {});
      opened = x; setUrl(streamUrl(x));
    }).catch((e) => live && setError(errMsg(e)));
    return () => { live = false; if (opened) void api.videoClose(opened).catch(() => {}); };
  }, [root, mark.source]);
  // Le lecteur s'en va : il libère le fichier tout de suite (sinon le navigateur intégré garde la vidéo en mémoire un moment).
  useEffect(() => { const v = el.current; return () => { if (v) { v.pause(); v.removeAttribute("src"); v.load(); } }; }, []);

  const play = () => {
    const v = el.current;
    if (!v) return;
    const at = resumeAt(v.currentTime, v.duration || 0, start, end);
    if (at !== v.currentTime) v.currentTime = at;
    v.play().then(() => setStarted(true)).catch((e: DOMException) => { if (e.name !== "AbortError" && e.name !== "NotAllowedError") setError(t("Cette vidéo ne peut pas être lue ici (codage non pris en charge). Le plus sûr : MP4 avec le codage H.264.")); });
  };
  const run = useRef<(op: PlayerOp) => void>(() => {});
  run.current = (op) => {
    const v = el.current;
    if (!v) return;
    if (op === "toggle") { if (v.paused) play(); else v.pause(); }
    else if (op === "mute") v.muted = !v.muted;
    else if (op === "restart") { v.currentTime = start; play(); }
    else if ("volume" in op) { v.volume = Math.min(1, Math.max(0, op.volume)); v.muted = v.volume === 0; }
    else if ("rate" in op) v.playbackRate = v.defaultPlaybackRate = op.rate;
    else { v.currentTime = Math.min(start + Math.max(0, op.seek), (end ?? (v.duration || 0)) || start); setStarted(true); }
    tell();
  };
  const tell = () => {
    const v = el.current;
    if (v) setPlayer({ key: id, name, ready: !error && !!url, paused: v.paused, muted: v.muted || v.volume === 0, t: Math.max(0, v.currentTime - start), d: Math.max(0, (end ?? (v.duration || 0)) - start), volume: v.volume, rate: v.playbackRate, started, ...about(mark, start) }, (op) => run.current(op));
  };
  useEffect(() => { tell(); }); // chaque affichage : lecteur prêt, erreur…
  useEffect(() => () => dropPlayer(id), [id]);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (hidden) { resume.current = !v.paused; v.pause(); } else if (resume.current) { resume.current = false; play(); }
  }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  const time = () => {
    const v = el.current;
    if (v && end !== null && !v.paused && v.currentTime >= end) { if (looped) v.currentTime = start; else v.pause(); }
    tell();
  };
  return (
    <>
      <video ref={el} src={url ?? undefined} preload="auto" playsInline controls={started && !bare} controlsList="nodownload nofullscreen noremoteplayback" disablePictureInPicture
        loop={looped && end === null && start === 0} className="absolute inset-0 h-full w-full bg-black object-contain" style={{ opacity: started && !error ? 1 : 0, pointerEvents: started && !error ? "auto" : "none" }}
        data-testid="video" aria-label={name}
        onLoadedMetadata={(e) => { const v = e.currentTarget; v.muted = muted; if (start) v.currentTime = start; if (autoplay && !hidden) play(); tell(); }}
        onError={() => url && setError(t("Cette vidéo ne peut pas être lue ici (codage non pris en charge). Le plus sûr : MP4 avec le codage H.264."))}
        onPlay={tell} onPause={tell} onVolumeChange={tell} onRateChange={tell} onTimeUpdate={time} onSeeked={tell}
        onEnded={() => { if (looped) { el.current!.currentTime = start; play(); } tell(); }} />
      {error ? <Notice text={error} /> : !started && <Cover name={name} run={() => run.current("toggle")} />}
    </>
  );
}

/** YouTube refuse la lecture hors de son site (vidéo privée, retirée, interdite ailleurs…). */
const REFUSED = new Set(["2", "5", "100", "101", "150", "152", "153"]);

/** YouTube ou Vimeo : leur page n'est chargée qu'au lancement de la vidéo, jamais avant. */
function SitePlayer({ id, mark, name, hidden, bare, embed }: Common & { embed: Embed }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heard, setHeard] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const st = useRef({ t: 0, d: 0, paused: true, muted: mark.muted, volume: 1, rate: 1 });
  const resume = useRef(false);
  const site = SITE_NAMES[embed.site];
  const send = (...a: Parameters<typeof siteOrder> extends [unknown, ...infer R] ? R : never) => {
    for (const m of siteOrder(embed.site, ...a)) frame.current?.contentWindow?.postMessage(m, EMBED_ORIGIN[embed.site]);
  };
  const begin = () => {
    if (!navigator.onLine) return setError(t("Pas d'internet : cette vidéo de {site} ne peut pas être lue.", { site }));
    setError(null);
    st.current.paused = false;
    setSrc(embedUrl(embed, mark, location.origin));
  };
  const run = useRef<(op: PlayerOp) => void>(() => {});
  run.current = (op) => {
    if (!src || error) { if (op === "toggle" || op === "restart") begin(); return; } // pas encore chargé : rien à régler
    if (op === "toggle") send(st.current.paused ? "play" : "pause");
    else if (op === "mute") { st.current.muted = !st.current.muted; send(st.current.muted ? "mute" : "unmute"); tell(); }
    else if (op === "restart") { send("restart", mark.start || embed.start); send("play"); }
    else {
      const [what, value] = "volume" in op ? ["volume", op.volume] as const : "rate" in op ? ["rate", op.rate] as const : ["seek", op.seek] as const;
      frame.current?.contentWindow?.postMessage(siteSet(embed.site, what, value), EMBED_ORIGIN[embed.site]);
      if (what === "volume" && value > 0 && st.current.muted) { st.current.muted = false; send("unmute"); }
      // Le site annonce lui-même la vitesse (il peut la refuser) ; le reste est montré tout de suite.
      if (what === "volume") st.current.volume = value; else if (what === "seek") st.current.t = value;
      tell();
    }
  };
  const tell = () => setPlayer({ key: id, name, ready: true, ...st.current, started: !!src && heard && !error, ...about(mark, 0) }, (op) => run.current(op));
  useEffect(() => { tell(); });
  useEffect(() => () => dropPlayer(id), [id]);
  useEffect(() => { if (mark.autoplay && !hidden) begin(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!src) return;
    setHeard(false);
    const on = (e: MessageEvent) => {
      if (e.origin !== EMBED_ORIGIN[embed.site] || e.source !== frame.current?.contentWindow) return;
      const n = siteNews(embed.site, e.data);
      if (!n) return;
      if (n.error !== undefined) {
        setSrc(null);
        st.current.paused = true;
        return setError(REFUSED.has(n.error) || embed.site === "vimeo" ? t("{site} n'autorise pas la lecture de cette vidéo en dehors de son site.", { site }) : t("{site} n'a pas pu lire cette vidéo.", { site }));
      }
      setHeard(true);
      Object.assign(st.current, n);
      tell();
    };
    window.addEventListener("message", on);
    // Le lecteur du site ne parle qu'après un premier message ; on insiste le temps qu'il se charge.
    const hello = setInterval(() => send("hello"), 400);
    return () => { window.removeEventListener("message", on); clearInterval(hello); };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  // Aucune nouvelle du site : pas de cadre noir, l'image revient.
  useEffect(() => {
    if (!src || heard) return;
    const id = setTimeout(() => { setSrc(null); st.current.paused = true; setError(t("{site} ne répond pas : vérifiez la connexion internet.", { site })); }, 12_000);
    return () => clearTimeout(id);
  }, [src, heard]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!src) return;
    if (hidden) { resume.current = !st.current.paused; send("pause"); } else if (resume.current) { resume.current = false; send("play"); }
  }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un clic dans le lecteur du site prend le clavier : on le rend aussitôt à la présentation (flèches, Échap, K, M).
  useEffect(() => {
    if (!src) return;
    const back = setInterval(() => { if (document.activeElement === frame.current) { frame.current?.blur(); window.focus(); } }, 250);
    return () => clearInterval(back);
  }, [src]);
  return (
    <>
      {src && <iframe ref={frame} src={src} title={name} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" className="absolute inset-0 h-full w-full border-0 bg-black" style={{ opacity: heard ? 1 : 0, pointerEvents: bare ? "none" : "auto" }} data-testid="video-site" />}
      {error ? <Notice text={error}><span className="flex gap-2">
        <button className="rounded bg-sky-500 px-2 py-1 text-[12px] font-medium" onClick={() => openInBrowser(mark.source)}>{t("Ouvrir dans le navigateur")}</button>
        <button className="rounded bg-neutral-700 px-2 py-1 text-[12px]" onClick={begin}>{t("Réessayer")}</button>
      </span></Notice> : !heard && <Cover name={name} run={() => { if (!src) begin(); }} wait={!!src} />}
    </>
  );
}

export function VideoLayer({ root, placed, k, area, page, status, sites, reload, hidden, bare }: {
  root: string; placed: Placed[]; /** pixels par point */ k: number; area: { w: number; h: number }; page: { w: number; h: number };
  status: Record<string, VideoStatus> | null; sites: SiteAnswers; reload: () => Promise<void>; hidden: boolean; bare: boolean;
}) {
  const [big, setBig] = useState<string | null>(null);
  const keys = placed.map((p) => p.key).join("\n");
  useEffect(() => { if (big && !keys.split("\n").includes(big)) setBig(null); }, [keys, big]);
  useEffect(() => { usePlayers.setState({ shrink: big ? () => setBig(null) : null }); return () => usePlayers.setState({ shrink: null }); }, [big]);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <>
      {placed.map(({ key, mark }) => {
        const s = status?.[mark.source];
        if (!s) return null;
        const state = stateOf(s, sites), embed = state === "site" ? parseEmbed(mark.source) : null;
        const text = stateText(s, state);
        const full = big === key;
        const place = full ? { left: -(area.w - page.w) / 2, top: -(area.h - page.h) / 2, width: area.w, height: area.h, zIndex: 1 }
          : { left: mark.x * k, top: mark.y * k, width: mark.width * k, height: mark.height * k };
        const playable = state === "ready" || !!embed;
        return (
          <div key={key} className="group pointer-events-auto absolute cursor-default overflow-hidden" style={place} data-testid="video-box" data-state={state}
            onClick={stop} onDoubleClick={stop} onPointerDown={stop} onPointerUp={stop} onPointerMove={stop}>
            {state === "ready" ? <FilePlayer id={key} root={root} mark={mark} name={s.name} hidden={hidden} bare={bare} />
              : embed ? <SitePlayer id={key} mark={mark} name={SITE_NAMES[embed.site]} hidden={hidden} bare={bare} embed={embed} />
              : text && <Notice text={text}><VideoActions root={root} s={s} st={state} reload={reload} /></Notice>}
            {playable && !bare && <button className="absolute left-2 top-2 rounded bg-black/60 px-2 py-1 text-[13px] text-white opacity-0 hover:bg-black focus-visible:opacity-100 group-hover:opacity-100" data-testid="video-big"
              title={full ? t("Remettre la vidéo à sa place") : t("Agrandir la vidéo à tout l'écran")} aria-label={full ? t("Remettre la vidéo à sa place") : t("Agrandir la vidéo à tout l'écran")} onClick={() => setBig(full ? null : key)}>{full ? "⤡" : "⛶"}</button>}
          </div>
        );
      })}
    </>
  );
}
