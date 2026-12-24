// Deuxième fenêtre (aperçu seul, écran du présentateur) vue de la fenêtre principale : l'ouvrir, lui annoncer les pages
// après chaque compilation et la page présentée. Voir src/lib/second-window.ts et components/SecondWindow.tsx.
import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { t } from "../i18n";
import { EV, pageInfos, WINDOW_LABEL, windowUrl, type PresentMsg, type WindowKind } from "../lib/second-window";
import { getProject, toast, useStore } from "../store";

let used = false; // aucune deuxième fenêtre ouverte depuis le démarrage : rien à annoncer
let present: PresentMsg | null = null;
/** Projet montré par chaque deuxième fenêtre ouverte (clé : libellé de la fenêtre). */
const shown = new Map<string, string>();

/** Projet dont l'écran du présentateur est ouvert (null : aucun) : les boutons y sont, le public ne voit que la diapositive. */
export const usePresenter = create<{ root: string | null }>(() => ({ root: null }));
const forget = (label: string) => { shown.delete(label); if (label === WINDOW_LABEL.presenter) usePresenter.setState({ root: null }); };

const destroy = async (label: string) => {
  const w = await WebviewWindow.getByLabel(label).catch(() => null);
  await w?.destroy().catch(() => {});
};

/** Projet fermé : sa deuxième fenêtre n'a plus rien à montrer, elle se ferme avec lui. */
function closeOrphans(panes: string[]) {
  for (const [label, root] of [...shown]) {
    if (panes.includes(root)) continue;
    forget(label);
    void destroy(label);
  }
}

/** Typhiv se ferme : les deuxièmes fenêtres d'abord. Ne retient jamais la fermeture plus d'une seconde. */
export async function closeSecondWindows() {
  if (!isTauri()) return;
  shown.clear();
  await Promise.race([Promise.all(Object.values(WINDOW_LABEL).map(destroy)), new Promise((r) => setTimeout(r, 1000))]);
}

const announcePages = (root: string) => {
  const p = getProject(root);
  if (p) void emit(EV.pages, { root, pages: pageInfos(p.compile.pages) }).catch(() => {});
};

/** Ouvre (ou rouvre pour ce projet) la fenêtre d'aperçu seul ou l'écran du présentateur. */
export async function openSecondWindow(kind: WindowKind, root: string) {
  if (!isTauri()) return;
  used = true;
  const label = WINDOW_LABEL[kind];
  const old = await WebviewWindow.getByLabel(label).catch(() => null);
  if (old) await old.destroy().catch(() => {});
  if (!useStore.getState().panes.includes(root)) return; // projet fermé entre-temps
  shown.set(label, root);
  if (kind === "presenter") usePresenter.setState({ root });
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  const w = new WebviewWindow(label, {
    url: windowUrl(kind, root),
    title: kind === "preview" ? `${t("Aperçu")} — ${name}` : `${t("Écran du présentateur")} — ${name}`,
    width: kind === "preview" ? 760 : 1100, height: kind === "preview" ? 980 : 720, minWidth: 360, minHeight: 300,
    backgroundColor: "#12151c", zoomHotkeysEnabled: true, dragDropEnabled: false,
  });
  // Projet fermé pendant que la fenêtre s'ouvrait : elle n'existait pas encore, on la ferme maintenant.
  void w.once("tauri://created", () => { if (!shown.has(label)) void destroy(label); });
  // Fermée à la main (✕) : les boutons reviennent dans la présentation. Vérifié un peu après : elle a pu être rouverte aussitôt.
  void w.once("tauri://destroyed", () => setTimeout(() => void WebviewWindow.getByLabel(label).then((x) => { if (!x) forget(label); }).catch(() => {}), 300));
  void w.once("tauri://error", (e) => { forget(label); toast("error", t("Impossible d'ouvrir la fenêtre : {0}").replace("{0}", String(e.payload))); });
}

/** Présentation quittée : l'écran du présentateur se ferme avec elle (l'aperçu seul reste). Les notes tapées sont déjà dans la fenêtre principale. */
function closePresenter(root: string) {
  if (shown.get(WINDOW_LABEL.presenter) !== root) return;
  forget(WINDOW_LABEL.presenter);
  void destroy(WINDOW_LABEL.presenter);
}

/** La présentation annonce la page montrée (et sa fin) à l'écran du présentateur. */
export function announcePresent(msg: PresentMsg) {
  present = msg.on ? msg : null;
  if (!used) return;
  void emit(EV.present, msg).catch(() => {});
  if (!msg.on) closePresenter(msg.root);
}

/** Fenêtre principale : à appeler une fois au démarrage. */
export function watchSecondWindows() {
  if (!isTauri()) return;
  const last = new Map<string, string>();
  useStore.subscribe((s, before) => {
    if (!used) return;
    if (s.panes !== before.panes) closeOrphans(s.panes);
    for (const [root, p] of Object.entries(s.projects)) {
      const key = p.compile.pages.map((g) => `${g.hash}:${g.group ?? ""}:${g.notes ?? ""}:${g.noteAt ? JSON.stringify(g.noteAt) : ""}:${g.videos?.length ?? 0}`).join("\n");
      if (last.get(root) === key) continue;
      last.set(root, key);
      announcePages(root);
    }
  });
  // Une deuxième fenêtre vient de s'ouvrir (ou de se recharger) : elle demande l'état actuel.
  void listen<{ root: string }>(EV.hello, (e) => {
    used = true;
    announcePages(e.payload.root);
    if (present?.root === e.payload.root) void emit(EV.present, present).catch(() => {});
    else closePresenter(e.payload.root); // présentation quittée pendant que la fenêtre s'ouvrait
  }).catch(() => {});
}
