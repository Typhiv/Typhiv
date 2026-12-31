// Videos of a presentation: consents (kept on this computer), video found again, copy into the project, adding to the
// document. Rules: src/lib/videos.ts; file checks: crates/typhive-core/src/video.rs; player: components/VideoLayer.tsx.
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
import { settleCursor } from "./insert";
import { writeRange } from "./files";
import { refreshTree } from "./projects";

/** Internal address of a video opened by the engine (`video_open`). */
export const streamUrl = (id: string) => convertFileSrc(id, "typhiv-video");

// ───────────────────────── consent for YouTube and Vimeo, by project, on this computer ─────────────────────────

const SITES = "typhiv-videos-sites";
const readSites = (): Record<string, SiteAnswers> => {
  try { const v = JSON.parse(localStorage.getItem(SITES) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
};
export const siteAnswers = (root: string): SiteAnswers => readSites()[rootKey(root)] ?? {};
export function answerSite(root: string, site: Site, ok: boolean) {
  const all = readSites();
  all[rootKey(root)] = { ...all[rootKey(root)], [site]: ok };
  try { localStorage.setItem(SITES, JSON.stringify(all)); } catch { /* storage unavailable: the question will be asked again */ }
}

export const openInBrowser = (url: string) => { if (/^https?:\/\//i.test(url)) void guard(() => openUrl(url)); };

// ───────────────────────── files ─────────────────────────

const FILTERS = () => [{ name: t("Vidéos"), extensions: ["mp4", "m4v", "webm"] }];
export const pickVideo = (title: string) => open({ title, filters: FILTERS() });

/** "Find the video…": the chosen file is remembered on this computer; the document is not modified. */
export async function findVideo(root: string, s: VideoStatus): Promise<VideoStatus | undefined> {
  const path = await pickVideo(t("Retrouver la vidéo « {name} »", { name: s.name }));
  return path ? guard(() => api.videoLink(root, s.source, path)) : undefined;
}

const textOf = async (root: string, file: string) => {
  const p = getProject(root), h = editors[root];
  return p?.active === file && h ? h.getText() : (p?.buffers[file] ?? (await api.readText(root, file)));
};

/** Replaces `video("old")` with `video("new")` in all the project files. Returns the number of replacements. */
export async function replaceVideoSource(root: string, old: string, rel: string): Promise<number> {
  let n = 0;
  for (const e of getProject(root)?.tree.filter((x) => !x.is_dir && /\.typ$/i.test(x.path)) ?? []) {
    let text = await textOf(root, e.path).catch(() => null);
    if (text === null) continue;
    // From the end to the start: earlier positions stay right.
    for (const c of videoCalls(text).filter((x) => x.source === old).reverse()) {
      const insert = typstString(projectSource(rel, e.path));
      await writeRange(root, e.path, text, { from: c.from, to: c.to, insert });
      text = text.slice(0, c.from) + insert + text.slice(c.to);
      n++;
    }
  }
  return n;
}

/** "Copy into the project": the video follows the project, and the document designates the copy. */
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

/** "Make available offline": OneDrive then downloads it, the state is read again regularly. */
export const keepOffline = (root: string, s: VideoStatus) => guard(async () => { await api.videoKeepOffline(root, s.source); return true; });

// ───────────────────────── adding to the document ─────────────────────────

/** `JPEG` of the image displayed by the player (1920 points wide at most), in base64; null: unreadable image. */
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

/** Name of the preview image: that of the video, without characters forbidden in a file name. */
export const posterName = (video: string) => `videos/${video.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|#%]+/g, "-").trim() || "video"}.jpg`;

/** Adds `video.typ` to the project and its import at the top of the file. */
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
 * Inserts the video at the cursor. `copy`: the file is copied into the project; otherwise it stays where it is ("Link"), and
 * the consent to read it is remembered since the user chose it. `frame`: preview image to save (JPEG in base64).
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
    settleCursor(root);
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
