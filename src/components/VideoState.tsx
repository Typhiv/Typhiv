// Ce qui ne va pas avec une vidéo, et les boutons pour le régler : les mêmes sous l'image pendant la présentation, dans la
// liste d'avant la présentation et dans « ✓ Prêt ? ».
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type VideoStatus } from "../api";
import { answerSite, findVideo, guard, keepOffline, openInBrowser, siteAnswers } from "../actions";
import { t } from "../i18n";
import { parseEmbed, SITE_NAMES, stateOf, stateText, type SiteAnswers, type VideoState } from "../lib/videos";
import { cx } from "./ui";

/** États des vidéos `sources`, relus toutes les 3 s tant qu'OneDrive en télécharge une. */
export function useVideoStatus(root: string | undefined, sources: string[], on: boolean) {
  const [list, setList] = useState<Record<string, VideoStatus> | null>(null);
  const [sites, setSites] = useState<SiteAnswers>({});
  const seq = useRef(0);
  const key = sources.join("\n");
  const reload = useCallback(async () => {
    if (!root) return;
    const n = ++seq.current;
    setSites(siteAnswers(root));
    const all = sources.length ? await guard(() => api.videoStatus(root, sources)) : [];
    if (n === seq.current && Array.isArray(all)) setList(Object.fromEntries(all.map((s) => [s.source, s])));
  }, [root, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (on) void reload(); else { seq.current++; setList(null); } }, [on, reload]);
  const waiting = on && Object.values(list ?? {}).some((s) => s.state === "online");
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void reload(), 3000);
    return () => clearInterval(id);
  }, [waiting, reload]);
  return { list, sites, reload };
}

export function VideoActions({ root, s, st, reload, big }: { root: string; s: VideoStatus; st: VideoState; reload: () => Promise<void> | void; big?: boolean }) {
  const [asked, setAsked] = useState(false);
  const site = parseEmbed(s.source)?.site;
  const run = (f: () => unknown) => (e: React.MouseEvent) => { e.stopPropagation(); void (async () => { await f(); await reload(); })(); };
  const b = (label: string, f: () => unknown, main = false, title?: string) => (
    <button key={label} title={title} onClick={run(f)} className={cx("rounded font-medium", big ? "px-3 py-1.5 text-[14px]" : "px-2 py-1 text-[12px]", main ? "bg-sky-500 text-white hover:bg-sky-400" : "bg-neutral-700 text-neutral-100 hover:bg-neutral-600")}>{label}</button>
  );
  const allow = (ok: boolean) => guard(() => api.videoDecide(root, s.source, s.path ?? "", ok));
  const web = b(t("Ouvrir dans le navigateur"), () => openInBrowser(s.source), st === "web");
  return (
    <span className="flex flex-wrap items-center gap-2">
      {st === "ask" && [b(t("Autoriser"), () => allow(true), true), b(t("Refuser"), () => allow(false))]}
      {st === "denied" && b(t("Autoriser"), () => allow(true), false, s.path ?? undefined)}
      {st === "choose" && s.choices.map((c) => b(c, () => guard(() => api.videoLink(root, s.source, c))))}
      {st === "missing" && b(t("Retrouver la vidéo…"), () => findVideo(root, s), true)}
      {st === "online" && (asked ? <span className="text-amber-300">{t("OneDrive la télécharge…")}</span>
        : b(t("Rendre disponible hors connexion"), async () => { if (await keepOffline(root, s)) setAsked(true); }, true))}
      {st === "site-ask" && site && [b(t("Autoriser {site}", { site: SITE_NAMES[site] }), () => answerSite(root, site, true), true), b(t("Refuser"), () => answerSite(root, site, false)), web]}
      {st === "site-denied" && site && [b(t("Autoriser {site}", { site: SITE_NAMES[site] }), () => answerSite(root, site, true)), web]}
      {st === "web" && web}
    </span>
  );
}

/** Avant de commencer : les vidéos à régler (à autoriser, introuvables, en ligne seulement…). */
export function VideoCheck({ root, list, sites, reload, onStart, onQuit }: { root: string; list: VideoStatus[]; sites: SiteAnswers; reload: () => Promise<void>; onStart: () => void; onQuit: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "F5" && !(e.key === "Enter" && !(e.target instanceof HTMLButtonElement))) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") onQuit(); else onStart();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onStart, onQuit]);
  const left = list.filter((s) => stateText(s, stateOf(s, sites)));
  return (
    <div className="absolute inset-0 z-30 grid cursor-default place-items-center overflow-auto bg-neutral-950/95 p-6 text-neutral-100" data-testid="video-check" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <div className="w-[min(820px,94vw)]" role="dialog" aria-label={t("Vidéos de cette présentation")}>
        <h2 className="mb-1 text-xl font-semibold">Vidéos de cette présentation</h2>
        <p className="mb-4 text-[13px] text-neutral-400">{left.length ? t("À régler avant de commencer. Une vidéo qui n'est pas prête est remplacée par son image.") : t("Tout est prêt.")}</p>
        <ul className="space-y-3">
          {list.map((s) => {
            const st = stateOf(s, sites), text = stateText(s, st);
            return (
              <li key={s.source} className="rounded-lg bg-neutral-800 p-3" data-state={st}>
                <div className="flex items-center gap-2 text-[15px]"><span aria-hidden>{text ? "⚠" : "✔"}</span><span className="break-all font-medium" data-no-i18n>{s.name || s.source}</span></div>
                {text && <p className="mt-1 text-[13px] text-neutral-300">{text}</p>}
                {text && s.path && <p className="mt-1 select-text break-all font-mono text-[12px] text-neutral-400" data-no-i18n>{s.path}</p>}
                {text && <div className="mt-2"><VideoActions root={root} s={s} st={st} reload={reload} big /></div>}
              </li>
            );
          })}
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <button className="rounded px-3 py-2 text-neutral-300 hover:bg-neutral-800" onClick={onQuit}>Quitter (Échap)</button>
          <button autoFocus className="rounded bg-white px-4 py-2 font-semibold text-black hover:bg-neutral-200" onClick={onStart} data-testid="video-check-start">Commencer la présentation</button>
        </div>
      </div>
    </div>
  );
}
