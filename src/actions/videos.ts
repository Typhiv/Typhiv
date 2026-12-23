// Vidéos d'une présentation : accords (gardés sur cet ordinateur), vidéo retrouvée, copie dans le projet, ajout au document.
// Règles : src/lib/videos.ts ; contrôle des fichiers : crates/typhive-core/src/video.rs ; lecteur : components/VideoLayer.tsx.
import { openUrl } from "@tauri-apps/plugin-opener";
import { convertFileSrc } from "@tauri-apps/api/core";
import { api, errMsg, type VideoPicked, type VideoStatus } from "../api";
import { t } from "../i18n";
import { editors } from "../lib/bridge";
import { open } from "../lib/dialog";
import { isReadOnly, rootKey } from "../lib/readonly";
import { projectSource, typstString, videoCalls, videoCode, videoImport, type Site, type SiteAnswers, type VideoOptions } from "../lib/videos";
import { getProject, toast } from "../store";
import { guard } from "./base";
import { writeRange } from "./files";
import { refreshTree } from "./projects";

/** Adresse interne d'une vidéo ouverte par le moteur (`video_open`). */
export const streamUrl = (id: string) => convertFileSrc(id, "typhiv-video");

// ───────────────────────── accord pour YouTube et Vimeo, par projet, sur cet ordinateur ─────────────────────────

const SITES = "typhiv-videos-sites";
const readSites = (): Record<string, SiteAnswers> => {
  try { const v = JSON.parse(localStorage.getItem(SITES) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
};
export const siteAnswers = (root: string): SiteAnswers => readSites()[rootKey(root)] ?? {};
export function answerSite(root: string, site: Site, ok: boolean) {
  const all = readSites();
  all[rootKey(root)] = { ...all[rootKey(root)], [site]: ok };
  try { localStorage.setItem(SITES, JSON.stringify(all)); } catch { /* stockage indisponible : la question sera reposée */ }
}

export const openInBrowser = (url: string) => { if (/^https?:\/\//i.test(url)) void guard(() => openUrl(url)); };

// ───────────────────────── fichiers ─────────────────────────

const FILTERS = () => [{ name: t("Vidéos"), extensions: ["mp4", "m4v", "webm"] }];
export const pickVideo = (title: string) => open({ title, filters: FILTERS() });

/** « Retrouver la vidéo… » : le fichier choisi est retenu sur cet ordinateur ; le document n'est pas modifié. */
export async function findVideo(root: string, s: VideoStatus): Promise<VideoStatus | undefined> {
  const path = await pickVideo(t("Retrouver la vidéo « {name} »", { name: s.name }));
  return path ? guard(() => api.videoLink(root, s.source, path)) : undefined;
}

const textOf = async (root: string, file: string) => {
  const p = getProject(root), h = editors[root];
  return p?.active === file && h ? h.getText() : (p?.buffers[file] ?? (await api.readText(root, file)));
};

/** Remplace `video("ancien")` par `video("nouveau")` dans tous les fichiers du projet. Renvoie le nombre de remplacements. */
export async function replaceVideoSource(root: string, old: string, rel: string): Promise<number> {
  let n = 0;
  for (const e of getProject(root)?.tree.filter((x) => !x.is_dir && /\.typ$/i.test(x.path)) ?? []) {
    let text = await textOf(root, e.path).catch(() => null);
    if (text === null) continue;
    // De la fin vers le début : les places d'avant restent justes.
    for (const c of videoCalls(text).filter((x) => x.source === old).reverse()) {
      const insert = typstString(projectSource(rel, e.path));
      await writeRange(root, e.path, text, { from: c.from, to: c.to, insert });
      text = text.slice(0, c.from) + insert + text.slice(c.to);
      n++;
    }
  }
  return n;
}

/** « Copier dans le projet » : la vidéo suit le projet, et le document désigne la copie. */
export async function copyVideo(root: string, s: VideoStatus): Promise<boolean> {
  if (!s.path || isReadOnly(root)) return false;
  const path = s.path;
  const rel = await guard(() => api.videoCopy(root, path));
  if (!rel) return false;
  await replaceVideoSource(root, s.source, rel);
  void refreshTree(root, true);
  toast("success", t("Vidéo copiée dans le projet : {file}", { file: rel }));
  return true;
}

/** « Rendre disponible hors connexion » : OneDrive la télécharge ensuite, l'état est relu régulièrement. */
export const keepOffline = (root: string, s: VideoStatus) => guard(async () => { await api.videoKeepOffline(root, s.source); return true; });

// ───────────────────────── ajout au document ─────────────────────────

/** `JPEG` de l'image affichée par le lecteur (1920 points de large au plus), en base64 ; null : image illisible. */
export function grabFrame(v: HTMLVideoElement): string | null {
  if (!v.videoWidth) return null;
  const k = Math.min(1, 1920 / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k);
  c.height = Math.round(v.videoHeight * k);
  try {
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.88).split(",")[1] ?? null;
  } catch { return null; }
}

/** Nom de l'image d'aperçu : celui de la vidéo, sans signe interdit dans un nom de fichier. */
export const posterName = (video: string) => `videos/${video.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|#%]+/g, "-").trim() || "video"}.jpg`;

/** Ajoute `video.typ` au projet et son import en haut du fichier. */
export async function ensureVideo(root: string, file: string) {
  try {
    if (await api.videoHelper(root)) void refreshTree(root, true);
    if (!getProject(root)) return;
    const text = await textOf(root, file);
    const ins = videoImport(text, file);
    if (ins) await writeRange(root, file, text, { from: ins.at, to: ins.at, insert: ins.insert });
  } catch (e) {
    toast("error", t("Impossible d'ajouter video.typ : {err}", { err: errMsg(e) }));
  }
}

/**
 * Insère la vidéo au curseur. `copy` : le fichier est copié dans le projet ; sinon il reste où il est (« Lier »), et l'accord
 * de le lire est retenu puisque c'est l'utilisateur qui l'a choisi. `frame` : image d'aperçu à enregistrer (JPEG en base64).
 */
export async function addVideo(root: string, v: VideoPicked, o: VideoOptions & { copy: boolean; frame: string | null }): Promise<boolean> {
  const file = getProject(root)?.active;
  const h = editors[root];
  if (!file || !h || isReadOnly(root)) return false;
  try {
    let source = v.inside ? projectSource(v.source, file) : v.source;
    if (!v.web && !v.inside && v.path) {
      if (o.copy) source = projectSource(await api.videoCopy(root, v.path), file);
      else await api.videoLink(root, source, v.path);
    }
    const apercu = o.frame ? projectSource(await api.savePastedImage(root, posterName(v.name), o.frame), file) : null;
    const cur = h.cursor();
    const before = (h.getText().split("\n")[cur.line - 1] ?? "").slice(0, Math.max(0, cur.column - 1));
    h.insert((before.trim() ? "\n\n" : "") + videoCode(source, { ...o, apercu }) + "\n");
    await ensureVideo(root, file);
    void refreshTree(root, true);
    return true;
  } catch (e) {
    toast("error", errMsg(e));
    return false;
  }
}
