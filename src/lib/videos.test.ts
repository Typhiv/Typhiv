// Videos of a presentation: links recognised, fake sites refused, player kept from one step to the next, orders and
// messages.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VideoMark, VideoStatus, WebExport } from "../api";
import { dropPlayer, playerOp, setPlayer, usePlayers } from "./players";
import { slidesOf } from "./slides";
import { allSources, embedUrl, linkSeconds, needsAttention, parseEmbed, placedVideos, projectSource, readyText, resumeAt, siteNews, siteOrder, siteSet, adrift, stateOf, stateText, videoCalls, videoCode, videoImport } from "./videos";
import { webPlanText } from "./web-plan";

const ID = "dQw4w9WgXcQ";
const mark = (source: string, o: Partial<VideoMark> = {}): VideoMark => ({ source, x: 0, y: 0, width: 160, height: 90, autoplay: false, looped: false, muted: false, start: 0, end: null, ...o });
const status = (o: Partial<VideoStatus>): VideoStatus => ({ source: "a.mp4", state: "ready", path: "C:/p/a.mp4", name: "a.mp4", size: 1000, inside: true, online: false, share: false, choices: [], message: null, ...o });

const REST = { volume: 1, rate: 1, source: "a.mp4", start: 0, box: { x: 0, y: 0, width: 100, height: 50 }, started: false };

describe("liens internet", () => {
  it("YouTube sous toutes ses formes, avec l'instant de départ", () => {
    for (const u of [`https://www.youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}`, `https://youtube.com/shorts/${ID}`, `https://m.youtube.com/watch?list=x&v=${ID}`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`, `http://youtu.be/${ID}?si=abc`])
      expect(parseEmbed(u), u).toEqual({ site: "youtube", id: ID, start: 0 });
    expect(parseEmbed(`https://youtu.be/${ID}?t=1m30s`)?.start).toBe(90);
    expect(parseEmbed(`https://www.youtube.com/watch?v=${ID}&t=95`)?.start).toBe(95);
    expect([linkSeconds("1h2m3s"), linkSeconds("12s"), linkSeconds("abc"), linkSeconds(null)]).toEqual([3723, 12, 0, 0]);
  });
  it("Vimeo, y compris une vidéo non répertoriée", () => {
    expect(parseEmbed("https://vimeo.com/76979871")).toEqual({ site: "vimeo", id: "76979871", start: 0 });
    expect(parseEmbed("https://vimeo.com/76979871/8272103f6e#t=10s")).toEqual({ site: "vimeo", id: "76979871", key: "8272103f6e", start: 10 });
    expect(parseEmbed("https://player.vimeo.com/video/76979871?h=8272103f6e")?.key).toBe("8272103f6e");
  });
  it("faux sites et adresses piégées : jamais de lecteur intégré", () => {
    for (const u of [`https://youtube.com.exemple.net/watch?v=${ID}`, `https://fauxyoutube.com/watch?v=${ID}`, `https://exemple.net/youtube.com/watch?v=${ID}`, `https://youtube.com@exemple.net/watch?v=${ID}`, `https://youtube.com:8443/watch?v=${ID}`,
      `javascript:alert(1)//youtube.com/watch?v=${ID}`, `file:///youtube.com/watch?v=${ID}`, "https://youtu.be/../../x", 'https://youtu.be/"><script>', "https://www.youtube.com/@chaine", "https://vimeo.com/channels/x", "https://exemple.net/film.mp4", "a.mp4", ""])
      expect(parseEmbed(u), u).toBeNull();
  });
  it("adresse du lecteur : sans cookies, avec les options de la vidéo", () => {
    const u = new URL(embedUrl(parseEmbed(`https://youtu.be/${ID}?t=5`)!, { start: 0, end: 20.2, looped: true, muted: true }, "http://tauri.localhost"));
    expect(u.origin + u.pathname).toBe(`https://www.youtube-nocookie.com/embed/${ID}`);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ start: "5", end: "21", loop: "1", playlist: ID, mute: "1", enablejsapi: "1", origin: "http://tauri.localhost" });
    const v = new URL(embedUrl(parseEmbed("https://vimeo.com/76979871/8272103f6e")!, { start: 3, end: null, looped: false, muted: false }, "x"));
    expect([v.searchParams.get("dnt"), v.searchParams.get("h"), v.hash]).toEqual(["1", "8272103f6e", "#t=3s"]);
  });
  it("messages du lecteur : temps, pause, son, lecture refusée", () => {
    expect(siteNews("youtube", JSON.stringify({ event: "infoDelivery", info: { currentTime: 4, duration: 60, playerState: 1, muted: false } }))).toEqual({ t: 4, d: 60, paused: false, muted: false });
    expect(siteNews("youtube", JSON.stringify({ event: "infoDelivery", info: { playerState: 2 } }))).toEqual({ paused: true });
    expect(siteNews("youtube", JSON.stringify({ event: "onError", info: 153 }))).toEqual({ error: "153" });
    expect(siteNews("vimeo", { event: "timeupdate", data: { seconds: 2, duration: 9 } })).toEqual({ t: 2, d: 9 });
    expect(siteNews("vimeo", { event: "error", data: { name: "PrivacyError" } })).toEqual({ error: "PrivacyError" });
    for (const x of ["pas du json", null, 3, "null"]) expect(siteNews("youtube", x)).toBeNull();
    expect(JSON.parse(siteOrder("youtube", "pause")[0]!)).toMatchObject({ event: "command", func: "pauseVideo" });
    expect(JSON.parse(siteOrder("vimeo", "mute")[0]!)).toEqual({ method: "setMuted", value: true });
  });
});

describe("dans le texte du document", () => {
  it("trouve les vidéos, pas celles des commentaires, des chaînes ou du code montré", () => {
    const text = '#import "video.typ": video\n// #video("non.mp4")\n#video("a.mp4")\n/* #video("non.mp4") */\n`#video("non.mp4")`\n#grid(video( "C:/Mes vidéos/été \\"1\\".mp4"), ma-video("non.mp4"))\nVoir https://exemple.net #video("https://youtu.be/x")';
    const all = videoCalls(text);
    expect(all.map((v) => [v.source, v.line])).toEqual([["a.mp4", 3], ['C:/Mes vidéos/été "1".mp4', 6], ["https://youtu.be/x", 7]]);
    expect(text.slice(all[0]!.from, all[0]!.to)).toBe('"a.mp4"');
  });
  it("code inséré : une seule importation, chemin depuis la racine dans un sous-dossier, rien d'automatique", () => {
    expect(videoCode("a.mp4")).toBe('#video("a.mp4")');
    expect(videoCode('C:\\x "y".mp4', { apercu: "videos/a.jpg", looped: true, muted: true, autoplay: true })).toBe('#video("C:\\\\x \\"y\\".mp4", apercu: "videos/a.jpg", automatique: true, boucle: true, muet: true)');
    expect(videoCalls(videoCode('C:\\x "y".mp4'))[0]!.source).toBe('C:\\x "y".mp4');
    expect(videoImport("= Titre")).toEqual({ at: 0, insert: '#import "video.typ": video\n' });
    expect(videoImport("= Titre", "chapitres/un.typ")!.insert).toContain('"/video.typ"');
    expect(videoImport('#import "video.typ": video\n')).toBeNull();
    expect([projectSource("videos/a.mp4", "main.typ"), projectSource("videos/a.mp4", "ch/un.typ")]).toEqual(["videos/a.mp4", "/videos/a.mp4"]);
  });
});

describe("pendant la présentation", () => {
  const pages = [
    { group: 1, videos: [mark("a.mp4")] }, { group: 1, videos: [mark("a.mp4"), mark("a.mp4", { x: 200 })] },
    { videos: [mark("a.mp4")] }, { videos: [] }, {},
  ];
  it("même lecteur d'une étape à l'autre, un autre sur la diapositive suivante, aucun sur une page sans vidéo", () => {
    const slides = slidesOf(pages as never);
    const keys = pages.map((_, i) => placedVideos(pages, slides, i).map((v) => v.key));
    expect(keys[0]![0]).toBe(keys[1]![0]);
    expect(new Set(keys[1]).size).toBe(2);
    expect(keys[2]![0]).not.toBe(keys[0]![0]);
    expect([keys[3], keys[4]]).toEqual([[], []]);
    expect(allSources(pages)).toEqual(["a.mp4"]);
  });
  it("relancer : reprend où on en est, repart du début du passage une fois finie", () => {
    expect([resumeAt(5, 60, 0, null), resumeAt(60, 60, 0, null), resumeAt(0, 60, 10, 20), resumeAt(20, 60, 10, 20), resumeAt(12, 60, 10, 20)]).toEqual([5, 0, 10, 10, 12]);
  });
  it("volume, vitesse, avancement : ordres et nouvelles des sites ; image du présentateur recalée seulement si elle s'écarte", () => {
    expect(JSON.parse(siteSet("youtube", "volume", 0.35))).toEqual({ event: "command", func: "setVolume", args: [35] });
    expect(JSON.parse(siteSet("youtube", "seek", 12))).toEqual({ event: "command", func: "seekTo", args: [12, true] });
    expect(JSON.parse(siteSet("vimeo", "rate", 1.5))).toEqual({ method: "setPlaybackRate", value: 1.5 });
    expect(siteNews("youtube", JSON.stringify({ event: "infoDelivery", info: { volume: 40, playbackRate: 2 } }))).toEqual({ volume: 0.4, rate: 2 });
    expect(siteNews("vimeo", { event: "volumechange", data: { volume: 0.5 } })).toEqual({ volume: 0.5, muted: false });
    expect([adrift(10, 10.3, false), adrift(10, 10.6, false), adrift(10, 10.3, true), adrift(10, 11, false, true), adrift(10, 12, false, true)]).toEqual([false, true, true, false, true]);
  });
  it("K et M : la vidéo qui joue, sinon la première ; une vidéo pas prête n'est pas commandée", () => {
    const got: string[] = [];
    const add = (key: string, paused: boolean, ready = true) => setPlayer({ key, name: key, ready, paused, muted: false, t: 0, d: 10, ...REST }, (op) => got.push(`${key}:${op}`));
    expect(playerOp("toggle")).toBe(false);
    add("z", true, false); add("a", true); add("b", true);
    playerOp("toggle"); add("b", false); playerOp("mute"); playerOp("restart", "a");
    expect(got).toEqual(["a:toggle", "b:mute", "a:restart"]);
    expect(playerOp("toggle", "parti")).toBe(false);
    for (const k of ["z", "a", "b"]) dropPlayer(k);
    expect(usePlayers.getState().list).toEqual([]);
  });
});

describe("ce qui ne va pas", () => {
  it("YouTube : la question une fois, puis la réponse du projet ; un autre site reste un bouton", () => {
    const y = status({ source: `https://youtu.be/${ID}`, state: "web", path: null, inside: false });
    expect([stateOf(y, {}), stateOf(y, { youtube: true }), stateOf(y, { youtube: false }), stateOf(y, { vimeo: true })]).toEqual(["site-ask", "site", "site-denied", "site-ask"]);
    expect(stateOf({ ...y, source: "https://exemple.net/film.mp4" }, { youtube: true })).toBe("web");
    expect(stateText(y, "site")).toBeNull();
    expect(stateText(y, "site-ask")).toContain("YouTube");
  });
  it("liste d'avant la présentation : seulement ce qui se règle", () => {
    expect((["ready", "ask", "denied", "choose", "missing", "online", "refused", "web", "site", "site-ask", "site-denied"] as const).filter(needsAttention)).toEqual(["ask", "choose", "missing", "online", "refused", "site-ask"]);
  });
  it("« Prêt ? » : hors du projet, introuvable, trop lourde, en ligne seulement, internet", () => {
    expect(readyText(status({}))).toBeNull();
    expect(readyText(status({ inside: false }))).toContain("collègues");
    expect(readyText(status({ state: "missing", path: null }))).toBe("vidéo introuvable");
    expect(readyText(status({ state: "online", online: true }))).toContain("OneDrive");
    expect(readyText(status({ size: 150 * 1024 * 1024 }))).toContain("150 Mo");
    expect(readyText(status({ state: "web", source: `https://youtu.be/${ID}` }))).toContain("internet");
  });
  it("présentation web : taille, vidéos copiées et absentes annoncées avant", () => {
    const p: WebExport = { pages: 3, bytes: 94_371_840, file: null, videos: [{ source: "a.mp4", name: "a.mp4", size: 89_522_427, state: "ready" }, { source: "https://youtu.be/x", name: "", size: 0, state: "web" }, { source: "b.mp4", name: "b.mp4", size: 0, state: "missing" }] };
    const s = webPlanText(p);
    for (const x of ["90 Mo", "a.mp4 (85 Mo)", "https://youtu.be/x", "⚠", "b.mp4"]) expect(s).toContain(x);
    expect(webPlanText({ ...p, videos: [] })).not.toContain("⚠");
  });
});

describe("affichage du lecteur", { timeout: 30_000 }, () => {
  afterEach(() => vi.unstubAllGlobals());
  it("aucun site contacté avant le clic ; message et boutons sous l'image quand ça ne va pas", async () => {
    vi.doMock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null), convertFileSrc: (x: string) => x }));
    vi.doMock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    (globalThis as { location?: unknown }).location ??= { origin: "http://tauri.localhost" };
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { VideoLayer } = await import("../components/VideoLayer");
    const { VideoBar, VideoMirror } = await import("../components/PresenterVideo");
    const y = `https://youtu.be/${ID}`;
    const show = (s: VideoStatus, sites = {}, bare = false) => renderToStaticMarkup(createElement(VideoLayer, { root: "C:/p", placed: [{ key: "k", mark: mark(s.source, { x: 10, y: 20 }) }], k: 2, area: { w: 800, h: 450 }, page: { w: 800, h: 450 }, status: { [s.source]: s }, sites, reload: async () => {}, hidden: false, bare }));
    const site = show(status({ source: y, state: "web" }), { youtube: true });
    expect(site).toContain('data-testid="video-start"');
    expect(site).not.toContain("<iframe");
    expect(show(status({ source: y, state: "web" }))).toContain("Autoriser YouTube");
    const file = show(status({}));
    expect(file).toContain("left:20px;top:40px;width:320px;height:180px");
    expect(file).not.toMatch(/autoplay/i);
    expect(show(status({ state: "missing" }))).toContain("Retrouver la vidéo…");
    expect(show(status({ state: "online", online: true }))).toContain("Rendre disponible hors connexion");
    const bar = renderToStaticMarkup(createElement(VideoBar, { v: { key: "k", name: "a.mp4", ready: true, paused: false, muted: true, t: 65, d: 125, ...REST, started: true }, run: () => {} }));
    for (const x of ["⏸ Arrêter la vidéo", "🔇 Remettre le son", "1:05 / 2:05", "reste 1:00", 'data-testid="presenter-video-volume"', 'data-testid="presenter-video-seek"', "× 1.5"]) expect(bar).toContain(x);
    // Presenter screen open: the audience no longer sees a button on the video.
    expect(file).toContain('data-testid="video-big"');
    expect(show(status({}), {}, true)).not.toContain('data-testid="video-big"');
    // The same picture for the presenter, in its place, always muted.
    const v = { key: "k", name: "a.mp4", ready: true, paused: false, muted: false, t: 3, d: 60, ...REST, box: { x: 100, y: 50, width: 200, height: 100 }, started: true };
    const mirror = renderToStaticMarkup(createElement(VideoMirror, { root: "C:/p", v, page: { width: 800, height: 400 } }));
    expect(mirror).toContain("left:12.5%;top:12.5%;width:25%;height:25%");
    expect(mirror).toMatch(/<video[^>]* muted/);
    const yt = renderToStaticMarkup(createElement(VideoMirror, { root: "C:/p", v: { ...v, source: y }, page: { width: 800, height: 400 } }));
    expect(yt).toMatch(/<iframe[^>]*mute=1/);
    expect(yt).toContain("start=3");
  });
});
