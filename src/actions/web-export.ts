// "Web presentation" export: a folder that opens with a double-click in a browser (crates/typhive-core/src/web_export.rs).
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { currentLang, t } from "../i18n";
import { open } from "../lib/dialog";
import { transitionsOf } from "../lib/transitions";
import { basename } from "../lib/tree";
import { megabytes } from "../lib/videos";
import { webPlanText } from "../lib/web-plan";
import { askConfirm, getProject, toast, useStore } from "../store";
import { guard } from "./base";
import { compileTarget, overlayOf } from "./compile";
import { saveAll } from "./files";
import { refreshTree } from "./projects";

const texts = () => ({
  // Not sentences: the two effects chosen (transitions.ts).
  slideEffect: transitionsOf(useStore.getState().settings.prefs).slide, stepEffect: transitionsOf(useStore.getState().settings.prefs).step,
  play: t("Lancer la vidéo (K)"), open: t("Ouvrir dans le navigateur"), enlarge: t("Agrandir la vidéo à tout l'écran"),
  prev: t("Précédente"), next: t("Suivante"), full: t("Plein écran (F)"),
  help: t("Flèches ou espace : avancer · F : plein écran · B : écran noir · K : lancer ou arrêter la vidéo · M : son"),
  web: t("Cette vidéo se regarde sur son site (il faut internet)."),
  missing: t("Cette vidéo n'était pas disponible au moment de l'export."),
  codec: t("Ce navigateur ne sait pas lire cette vidéo. Le plus sûr : MP4 avec le codage H.264."),
});

export async function exportWeb(root: string) {
  const project = getProject(root);
  if (!project) return;
  const main = compileTarget(project);
  if (!main) return toast("error", "Aucun fichier .typ à compiler.");
  await saveAll(root);
  const name = basename(main).replace(/\.typ$/i, "") + t("-presentation-web");
  const run = (into: string | null) => {
    const p = getProject(root);
    return guard(() => api.exportWeb({ root, main, overlay: p ? overlayOf(p) : {} }, into, name, currentLang(), texts()));
  };
  const plan = await run(null);
  if (!plan) return useStore.setState({ problemsOpen: true });
  if (!(await askConfirm({ title: t("Présentation web : {size}", { size: megabytes(plan.bytes) }), message: webPlanText(plan), confirm: t("Choisir le dossier…") }))) return;
  const into = await open({ directory: true, title: t("Où créer le dossier de la présentation ?") });
  if (!into) return;
  const done = await run(into);
  if (!done?.file) return;
  const file = done.file;
  void refreshTree(root, true);
  toast("success", t("Présentation web enregistrée ({size}) : double-cliquez sur presentation.html", { size: megabytes(done.bytes) }), { label: t("Afficher"), run: () => void revealItemInDir(file) });
}
