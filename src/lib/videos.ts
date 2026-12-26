// Videos of a presentation (`#video("…")`): recognise YouTube and Vimeo links, find the videos written in the
// text, keep the same player from one step to the next, say what is wrong. Rules without side effects, tested alone.
// Files (permissions, network, real MP4…) are checked by the engine: crates/typhive-core/src/video.rs.
import type { VideoMark, VideoStatus } from "../api";
import { t } from "../i18n";
import { slideAt, type Slide } from "./slides";

// ───────────────────────── internet links ─────────────────────────

export type Site = "youtube" | "vimeo";
export const SITE_NAMES: Record<Site, string> = { youtube: "YouTube", vimeo: "Vimeo" };
export interface Embed { site: Site; id: string; /** key of an unlisted Vimeo video */ key?: string; /** start written in the link, in seconds */ start: number }

/** "90", "90s", "1m30s", "1h2m3s" → seconds. */
export function linkSeconds(s: string | null): number {
  if (!s) return 0;
  if (/^\d+s?$/.test(s)) return parseInt(s, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(s);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** YouTube or Vimeo video designated by the link; null: another site (it opens in the browser). The site name is compared in full. */
export function parseEmbed(url: string): Embed | null {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const path = u.pathname.split("/").filter(Boolean);
  const start = linkSeconds(u.searchParams.get("t") ?? u.searchParams.get("start") ?? new URLSearchParams(u.hash.slice(1)).get("t"));
  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? path[0]
      : path[0] === "watch" ? u.searchParams.get("v")
      : ["shorts", "embed", "live", "v"].includes(path[0] ?? "") ? path[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? { site: "youtube", id, start } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = path.findIndex((x) => /^\d{5,12}$/.test(x));
    if (at < 0 || (host === "player.vimeo.com" && path[0] !== "video")) return null;
    const key = u.searchParams.get("h") ?? path[at + 1];
    return { site: "vimeo", id: path[at]!, start, ...(key && /^[0-9a-f]{6,20}$/i.test(key) ? { key } : {}) };
  }
  return null;
}

/** Address of the site's player. It starts on opening: it is only loaded when the video is started. */
export function embedUrl(e: Embed, v: Pick<VideoMark, "start" | "end" | "looped" | "muted">, origin: string): string {
  const start = Math.floor(v.start || e.start);
  if (e.site === "youtube") {
    const p = new URLSearchParams({ autoplay: "1", enablejsapi: "1", playsinline: "1", rel: "0", fs: "0", disablekb: "1", iv_load_policy: "3" });
    if (/^https?:/.test(origin)) p.set("origin", origin);
    if (start) p.set("start", String(start));
    if (v.end) p.set("end", String(Math.ceil(v.end)));
    if (v.muted) p.set("mute", "1");
    if (v.looped) { p.set("loop", "1"); p.set("playlist", e.id); }
    return `https://www.youtube-nocookie.com/embed/${e.id}?${p}`;
  }
  const p = new URLSearchParams({ autoplay: "1", dnt: "1", keyboard: "0", pip: "0" });
  if (e.key) p.set("h", e.key);
  if (v.muted) p.set("muted", "1");
  if (v.looped) p.set("loop", "1");
  return `https://player.vimeo.com/video/${e.id}?${p}${start ? `#t=${start}s` : ""}`;
}

export const EMBED_ORIGIN: Record<Site, string> = { youtube: "https://www.youtube-nocookie.com", vimeo: "https://player.vimeo.com" };

/** What the site's player announces, in a single format (`error`: playback refused). */
export interface SiteNews { t?: number; d?: number; paused?: boolean; muted?: boolean; volume?: number; rate?: number; error?: string }
export function siteNews(site: Site, data: unknown): SiteNews | null {
  let m: Record<string, unknown>;
  try { m = typeof data === "string" ? JSON.parse(data) : (data as Record<string, unknown>); } catch { return null; }
  if (!m || typeof m !== "object") return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const out: SiteNews = {};
  if (site === "youtube") {
    if (m["event"] === "onError") return { error: String(m["info"] ?? "?") };
    const i = m["info"];
    if ((m["event"] !== "infoDelivery" && m["event"] !== "initialDelivery") || !i || typeof i !== "object") return m["event"] ? {} : null;
    const info = i as Record<string, unknown>;
    out.t = num(info["currentTime"]);
    out.d = num(info["duration"]);
    const st = num(info["playerState"]);
    if (st === 1) out.paused = false; else if (st === 0 || st === 2) out.paused = true;
    if (typeof info["muted"] === "boolean") out.muted = info["muted"];
    const vol = num(info["volume"]);
    if (vol !== undefined) out.volume = vol / 100;
    out.rate = num(info["playbackRate"]);
  } else {
    const ev = m["event"], d = (m["data"] ?? {}) as Record<string, unknown>;
    if (ev === "error") return { error: String(d["name"] ?? "?") };
    if (ev === "timeupdate") { out.t = num(d["seconds"]); out.d = num(d["duration"]); }
    else if (ev === "play" || ev === "playing") out.paused = false;
    else if (ev === "pause" || ev === "ended" || ev === "finish") out.paused = true;
    else if (ev === "volumechange") { out.volume = num(d["volume"]); out.muted = out.volume === 0 || d["muted"] === true; }
    else if (ev === "playbackratechange") out.rate = num(d["playbackRate"]);
    else if (!ev && !m["method"]) return null;
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** Orders sent to the site's player. */
export function siteOrder(site: Site, order: "hello" | "play" | "pause" | "mute" | "unmute" | "restart", start = 0): string[] {
  if (site === "youtube") {
    const f = (func: string, ...args: unknown[]) => JSON.stringify({ event: "command", func, args });
    if (order === "hello") return [JSON.stringify({ event: "listening", id: "typhiv", channel: "widget" })];
    return [order === "play" ? f("playVideo") : order === "pause" ? f("pauseVideo") : order === "mute" ? f("mute") : order === "unmute" ? f("unMute") : f("seekTo", start, true)];
  }
  const f = (method: string, value?: unknown) => JSON.stringify(value === undefined ? { method } : { method, value });
  if (order === "hello") return ["play", "pause", "ended", "timeupdate", "volumechange", "playbackratechange", "error"].map((e) => f("addEventListener", e));
  return [order === "play" ? f("play") : order === "pause" ? f("pause") : order === "mute" ? f("setMuted", true) : order === "unmute" ? f("setMuted", false) : f("setCurrentTime", start)];
}

/** Volume (0 to 1), speed or time (seconds) requested from the site's player. Vimeo only accepts the speed if the author allowed it. */
export function siteSet(site: Site, what: "volume" | "rate" | "seek", value: number): string {
  if (site === "youtube") {
    const [func, args] = what === "volume" ? ["setVolume", [Math.round(value * 100)]] : what === "rate" ? ["setPlaybackRate", [value]] : ["seekTo", [value, true]];
    return JSON.stringify({ event: "command", func, args });
  }
  return JSON.stringify({ method: what === "volume" ? "setVolume" : what === "rate" ? "setPlaybackRate" : "setCurrentTime", value });
}

/** Presenter's picture: must it be realigned with the audience's? (`loose`: a site's player, less precise) */
export const adrift = (mine: number, theirs: number, paused: boolean, loose = false) => Math.abs(mine - theirs) > (paused ? 0.05 : loose ? 1.5 : 0.4);

// ───────────────────────── videos written in the text ─────────────────────────

export interface VideoCall { source: string; line: number; /** place of the string, quotes included */ from: number; to: number }

const unescape = (s: string) => s.replace(/\\(u\{([0-9a-fA-F]+)\}|.)/g, (_, c: string, hex?: string) => (hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : c === "n" ? "\n" : c === "t" ? "\t" : c === "r" ? "\r" : c));
export const typstString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Each `video("…")` of the file (not in a comment, a string or a code block). */
export function videoCalls(text: string): VideoCall[] {
  const out: VideoCall[] = [];
  // What does not count is swallowed first (in text order): code, comments (except the "//" of an address), strings.
  const re = /(`{3,})[\s\S]*?\1|`[^`\n]*`|\/\*[\s\S]*?\*\/|(?<!:)\/\/[^\n]*|(?<![\w-])video\(\s*("(?:[^"\\]|\\[\s\S])*")|\(\s*"(?:[^"\\]|\\[\s\S])*"/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!m[2]) continue;
    const from = m.index + m[0].length - m[2].length;
    out.push({ source: unescape(m[2].slice(1, -1)), line: text.slice(0, from).split("\n").length, from, to: from + m[2].length });
  }
  return out;
}

/** `#import "video.typ": video` to add at the top of the file (null: already there). */
export function videoImport(text: string, file = "main.typ"): { at: number; insert: string } | null {
  if (/^\s*#import\s+"[^"\n]*\bvideo\.typ"/m.test(text)) return null;
  const imports = /^(?:\/\/[^\n]*\n)*(?:#import[^\n]*\n)*/.exec(text);
  return { at: imports ? imports[0].length : 0, insert: `#import "${/[\\/]/.test(file) ? "/" : ""}video.typ": video\n` };
}

/** Path of a project file in `#video`: from the root, with a leading "/" if the `.typ` file is in a subfolder. */
export const projectSource = (rel: string, file: string) => (/[\\/]/.test(file) ? "/" : "") + rel.replace(/^\/+/, "");

export interface VideoOptions { apercu?: string | null; width?: number; autoplay?: boolean; looped?: boolean; muted?: boolean }
export function videoCode(source: string, o: VideoOptions = {}): string {
  const args = [typstString(source)];
  if (o.apercu) args.push(`apercu: ${typstString(o.apercu)}`);
  if (o.width && o.width !== 100) args.push(`width: ${o.width}%`);
  if (o.autoplay) args.push("automatique: true");
  if (o.looped) args.push("boucle: true");
  if (o.muted) args.push("muet: true");
  return `#video(${args.join(", ")})`;
}

// ───────────────────────── during the presentation ─────────────────────────

export interface Placed { key: string; mark: VideoMark }

/**
 * Videos of page `i`, each with a name that stays the same from one step of the slide to the next: the player is
 * kept, the video goes on without starting again. The same video on another slide is another player.
 */
export function placedVideos(pages: { videos?: VideoMark[] }[], slides: Slide[], i: number): Placed[] {
  const slide = slides[slideAt(slides, i)]?.first ?? i;
  const seen = new Map<string, number>();
  return (pages[i]?.videos ?? []).map((mark) => {
    const n = seen.get(mark.source) ?? 0;
    seen.set(mark.source, n + 1);
    return { key: `${slide}:${n}:${mark.source}`, mark };
  });
}

/** All the videos of the document, without duplicates, in order. */
export const allSources = (pages: { videos?: VideoMark[] }[]) => [...new Set(pages.flatMap((p) => (p.videos ?? []).map((v) => v.source)))];

/** Time to resume from when starting again: the start of the passage if at the end (or outside the passage), otherwise where we are. */
export function resumeAt(t: number, d: number, start: number, end: number | null): number {
  const stop = end ?? d;
  return t < start - 0.05 || (stop > 0 && t >= stop - 0.15) ? start : t;
}

// ───────────────────────── what is wrong ─────────────────────────

export type SiteAnswers = Partial<Record<Site, boolean>>;
/** State seen by the interface: the engine's, or, for a site, the consent given to this project. */
export type VideoState = VideoStatus["state"] | "site" | "site-ask" | "site-denied";
export function stateOf(s: VideoStatus, sites: SiteAnswers): VideoState {
  const e = s.state === "web" ? parseEmbed(s.source) : null;
  return !e ? s.state : sites[e.site] === true ? "site" : sites[e.site] === false ? "site-denied" : "site-ask";
}

/** To be settled before starting (the rest is playable, or already decided). */
export const needsAttention = (st: VideoState) => ["ask", "choose", "missing", "online", "refused", "site-ask"].includes(st);

/** Sentence shown under the picture, or in the list before the presentation (null: nothing to say). */
export function stateText(s: VideoStatus, st: VideoState): string | null {
  const site = parseEmbed(s.source)?.site;
  switch (st) {
    case "ready": case "site": return null;
    case "ask": return t("Autoriser ce document à lire ce fichier ?");
    case "denied": return t("Vous n'avez pas autorisé cette vidéo.");
    case "choose": return t("Ce fichier existe dans plusieurs OneDrive : lequel faut-il lire ?");
    case "missing": return t("Vidéo introuvable : elle a été déplacée, ou elle est sur un autre ordinateur.");
    case "online": return t("Cette vidéo est « en ligne seulement » dans OneDrive : elle n'est pas encore sur cet ordinateur.");
    case "refused": return s.message ? t(s.message) : t("Cette vidéo ne peut pas être lue.");
    case "site-ask": return t("Autoriser ce document à lire des vidéos de {site} ? Le site verra votre adresse internet.", { site: site ? SITE_NAMES[site] : "" });
    case "site-denied": return t("Vous n'avez pas autorisé les vidéos de {site}.", { site: site ? SITE_NAMES[site] : "" });
    case "web": return s.share
      ? t("Ce lien OneDrive ouvre une page, pas une vidéo. Le plus sûr : utilisez le fichier synchronisé sur l'ordinateur.")
      : t("Ce lien s'ouvre dans votre navigateur.");
  }
}

export const GITHUB_MAX = 100 * 1024 * 1024;
export const megabytes = (n: number) => t("{n} Mo", { n: n >= 10_485_760 ? Math.round(n / 1_048_576) : Math.max(0.1, Math.round(n / 104_857.6) / 10) });

/** "✓ Ready?": what must be said about a video (null: nothing). */
export function readyText(s: VideoStatus): string | null {
  const web = s.state === "web";
  if (web) return parseEmbed(s.source) ? t("a besoin d'internet pendant la présentation") : t("s'ouvre dans le navigateur, pas dans la diapositive (besoin d'internet)");
  if (s.state === "missing") return t("vidéo introuvable");
  if (s.state === "choose") return t("existe dans plusieurs OneDrive : à choisir");
  if (s.state === "refused") return s.message ? t(s.message) : t("Cette vidéo ne peut pas être lue.");
  if (s.online) return t("en ligne seulement (OneDrive) : à télécharger avant de présenter");
  if (!s.inside) return t("hors du projet : vos collègues ne l'auront pas");
  if (s.size > GITHUB_MAX) return t("{size} : GitHub refuse les fichiers de plus de 100 Mo, vos collègues ne l'auront pas", { size: megabytes(s.size) });
  return null;
}
