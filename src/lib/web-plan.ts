// Ce qu'on annonce avant d'écrire une « Présentation web » : taille totale, vidéos copiées, vidéos qui n'y seront pas.
import type { WebExport } from "../api";
import { t } from "../i18n";
import { megabytes } from "./videos";

export function webPlanText(p: WebExport): string {
  const ready = p.videos.filter((v) => v.state === "ready"), web = p.videos.filter((v) => v.state === "web");
  const out = p.videos.filter((v) => v.state !== "ready" && v.state !== "web");
  const names = (l: typeof ready) => l.map((v) => v.name || v.source).join(", ");
  return [
    t("Taille totale du dossier : {size} ({n} pages).", { size: megabytes(p.bytes), n: p.pages }),
    ready.length ? t("Vidéos copiées : {list}.", { list: ready.map((v) => `${v.name} (${megabytes(v.size)})`).join(", ") }) : "",
    web.length ? t("Vidéos d'internet, remplacées par leur image et un bouton vers le site : {list}.", { list: web.map((v) => v.source).join(", ") }) : "",
    out.length ? t("⚠ Vidéos pas prêtes, remplacées par leur image : {list}.", { list: names(out) }) : "",
    t("Le dossier s'ouvre par double-clic sur presentation.html, sans internet. Il ne contient pas vos notes."),
  ].filter(Boolean).join("\n\n");
}
