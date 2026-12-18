// Deuxième fenêtre (aperçu seul, écran du présentateur) vue de la fenêtre principale : l'ouvrir, lui annoncer les pages
// après chaque compilation et la page présentée. Voir src/lib/second-window.ts et components/SecondWindow.tsx.
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { t } from "../i18n";
import { EV, pageInfos, WINDOW_LABEL, windowUrl, type PresentMsg, type WindowKind } from "../lib/second-window";
import { getProject, toast, useStore } from "../store";

let used = false; // aucune deuxième fenêtre ouverte depuis le démarrage : rien à annoncer
let present: PresentMsg | null = null;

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
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  const w = new WebviewWindow(label, {
    url: windowUrl(kind, root),
    title: kind === "preview" ? `${t("Aperçu")} — ${name}` : `${t("Écran du présentateur")} — ${name}`,
    width: kind === "preview" ? 760 : 1100, height: kind === "preview" ? 980 : 720, minWidth: 360, minHeight: 300,
    backgroundColor: "#12151c", zoomHotkeysEnabled: true, dragDropEnabled: false,
  });
  void w.once("tauri://error", (e) => toast("error", t("Impossible d'ouvrir la fenêtre : {0}").replace("{0}", String(e.payload))));
}

/** La présentation annonce la page montrée (et sa fin) à l'écran du présentateur. */
export function announcePresent(msg: PresentMsg) {
  present = msg.on ? msg : null;
  if (used) void emit(EV.present, msg).catch(() => {});
}

/** Fenêtre principale : à appeler une fois au démarrage. */
export function watchSecondWindows() {
  if (!isTauri()) return;
  const last = new Map<string, string>();
  useStore.subscribe((s) => {
    if (!used) return;
    for (const [root, p] of Object.entries(s.projects)) {
      const key = p.compile.pages.map((g) => g.hash).join();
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
  }).catch(() => {});
}
