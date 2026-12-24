// Vidéo de la diapositive dans l'écran du présentateur : la même image, sans son et recalée sur celle du public, et ses
// commandes (lecture, volume, vitesse, avancement). Le vrai son sort une seule fois, de la présentation.
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { streamUrl } from "../actions/videos";
import { t } from "../i18n";
import { clock, RATES, type PageInfo, type PlayerOp, type PlayerState } from "../lib/second-window";
import { adrift, EMBED_ORIGIN, embedUrl, parseEmbed, siteNews, siteOrder, siteSet, type Embed } from "../lib/videos";

const FULL = "absolute inset-0 h-full w-full bg-black";

function FileMirror({ root, v }: { root: string; v: PlayerState }) {
  const [url, setUrl] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let live = true, opened: string | null = null;
    api.videoOpen(root, v.source, null).then((x) => {
      if (!live) return void api.videoClose(x).catch(() => {});
      opened = x; setUrl(streamUrl(x));
    }).catch(() => live && setBad(true));
    return () => { live = false; if (opened) void api.videoClose(opened).catch(() => {}); };
  }, [root, v.source]);
  useEffect(() => { const x = el.current; return () => { if (x) { x.pause(); x.removeAttribute("src"); x.load(); } }; }, []);
  const follow = () => {
    const x = el.current;
    if (!x || x.readyState < 1) return;
    if (x.playbackRate !== v.rate) x.playbackRate = v.rate;
    if (!x.seeking && adrift(x.currentTime, v.start + v.t, v.paused)) x.currentTime = v.start + v.t;
    if (v.paused && !x.paused) x.pause();
    else if (!v.paused && x.paused) void x.play().catch(() => {});
  };
  useEffect(follow); // à chaque nouvelle du lecteur du public
  if (bad) return null; // l'image de la diapositive reste ; les commandes marchent quand même
  return <video ref={el} src={url ?? undefined} muted playsInline preload="auto" disablePictureInPicture className={FULL + " object-contain"} data-testid="presenter-video-image" onLoadedMetadata={follow} onError={() => url && setBad(true)} />;
}

function SiteMirror({ v, embed }: { v: PlayerState; embed: Embed }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => embedUrl(embed, { start: v.t, end: null, looped: false, muted: true }, location.origin));
  const [heard, setHeard] = useState(false);
  const mine = useRef({ t: 0, paused: true, rate: 1, asked: 0 });
  const post = (m: string) => frame.current?.contentWindow?.postMessage(m, EMBED_ORIGIN[embed.site]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== EMBED_ORIGIN[embed.site] || e.source !== frame.current?.contentWindow) return;
      const n = siteNews(embed.site, e.data);
      if (!n || n.error !== undefined) return;
      setHeard(true);
      if (n.muted === false) for (const m of siteOrder(embed.site, "mute")) post(m); // jamais le son en double
      Object.assign(mine.current, n);
    };
    window.addEventListener("message", on);
    const hello = setInterval(() => { for (const m of siteOrder(embed.site, "hello")) post(m); }, 400);
    return () => { window.removeEventListener("message", on); clearInterval(hello); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = mine.current, now = Date.now();
    if (!heard || now - m.asked < 1500) return; // laisser au site le temps d'obéir
    const orders: string[] = [];
    if (m.paused !== v.paused) orders.push(...siteOrder(embed.site, v.paused ? "pause" : "play"));
    if (m.rate !== v.rate) orders.push(siteSet(embed.site, "rate", v.rate));
    if (adrift(m.t, v.t, false, true)) orders.push(siteSet(embed.site, "seek", v.t));
    if (orders.length) { m.asked = now; orders.forEach(post); }
  });
  return <iframe ref={frame} src={src} title={v.name} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" className={FULL + " border-0"} style={{ opacity: heard ? 1 : 0 }} data-testid="presenter-video-site" />;
}

/** L'image de la vidéo, à sa place sur la diapositive du présentateur (les clics et le stylo passent au travers). */
export function VideoMirror({ root, v, page }: { root: string; v: PlayerState; page: Pick<PageInfo, "width" | "height"> }) {
  const embed = parseEmbed(v.source);
  const pc = (x: number, of: number) => `${(x / of) * 100}%`;
  return (
    <div className="pointer-events-none absolute overflow-hidden" data-testid="presenter-video-mirror"
      style={{ left: pc(v.box.x, page.width), top: pc(v.box.y, page.height), width: pc(v.box.width, page.width), height: pc(v.box.height, page.height) }}>
      {embed ? <SiteMirror v={v} embed={embed} /> : <FileMirror root={root} v={v} />}
    </div>
  );
}

/** Curseur qui suit la vidéo, sauf pendant qu'on le tire. */
function Slide({ value, max, step, onSet, label, testid, className }: { value: number; max: number; step: number; onSet: (x: number) => void; label: string; testid: string; className: string }) {
  const [own, setOwn] = useState<number | null>(null);
  // La vidéo met un instant à obéir : le curseur garde sa place d'ici là, au lieu de revenir en arrière.
  useEffect(() => { if (own === null) return; const id = setTimeout(() => setOwn(null), 700); return () => clearTimeout(id); }, [own]);
  return <input type="range" min={0} max={max} step={step} value={own ?? Math.min(value, max)} aria-label={label} title={label} data-testid={testid} className={"accent-sky-500 " + className}
    onChange={(e) => { const x = Number(e.target.value); setOwn(x); onSet(x); }} onPointerUp={(e) => e.currentTarget.blur()} />;
}

/** Commandes de la vidéo ; elles agissent sur celle que voit le public. */
export function VideoBar({ v, run }: { v: PlayerState; run: (op: PlayerOp) => void }) {
  const b = "min-h-10 rounded bg-neutral-700 px-3 py-1.5 text-[15px] hover:bg-neutral-600 disabled:opacity-40";
  const rates = RATES.includes(v.rate) ? RATES : [...RATES, v.rate].sort((x, y) => x - y);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-neutral-900 px-3 py-2" data-testid="presenter-video" data-paused={v.paused} data-muted={v.muted}>
      <button className={b} disabled={!v.ready} onClick={() => run("toggle")} title={t("Lancer ou arrêter la vidéo (K)")} data-testid="presenter-video-toggle">{v.paused ? t("▶ Lancer la vidéo") : t("⏸ Arrêter la vidéo")}</button>
      <button className={b} disabled={!v.ready} onClick={() => run("restart")} title={t("Recommencer la vidéo depuis le début")} aria-label={t("Recommencer la vidéo depuis le début")}>↺</button>
      <button className={b} disabled={!v.ready} onClick={() => run("mute")} title={t("Couper ou remettre le son (M)")} data-testid="presenter-video-mute">{v.muted ? t("🔇 Remettre le son") : t("🔊 Couper le son")}</button>
      {v.started && <>
        <Slide value={v.muted ? 0 : v.volume} max={1} step={0.05} onSet={(volume) => run({ volume })} label={t("Volume du son entendu par le public")} testid="presenter-video-volume" className="w-24" />
        <label className="flex items-center gap-1 text-[13px] text-neutral-400">{t("Vitesse")}
          <select className="rounded bg-neutral-700 px-1.5 py-1.5 text-neutral-100" value={v.rate} onChange={(e) => { run({ rate: Number(e.target.value) }); e.currentTarget.blur(); }} data-testid="presenter-video-rate" data-no-i18n>
            {rates.map((r) => <option key={r} value={r}>× {r}</option>)}
          </select>
        </label>
      </>}
      {v.started && v.d > 0 ? <Slide value={v.t} max={v.d} step={0.1} onSet={(seek) => run({ seek })} label={t("Avancement de la vidéo")} testid="presenter-video-seek" className="min-w-32 flex-1" />
        : <span className="min-w-0 flex-1 truncate text-[13px] text-neutral-400" data-no-i18n>{v.name}</span>}
      {v.d > 0 && <span className="tabular-nums" data-testid="presenter-video-time">{clock(v.t * 1000)} / {clock(v.d * 1000)} · {t("reste {d}", { d: clock(Math.max(0, v.d - v.t) * 1000) })}</span>}
    </div>
  );
}
