// Langues du guide complet (docs/guide). Pas de guide en allemand : l'anglais est proposé.
import type { UiLang } from "../i18n";

export type GuideLang = "fr" | "en";
export const GUIDES: { lang: GuideLang; label: string; file: string }[] = [
  { lang: "fr", label: "Français", file: "guide-typhiv.pdf" },
  { lang: "en", label: "English", file: "typhiv-guide-en.pdf" },
];
/** Vidéo de présentation (5 min) : trop lourde pour être dans le programme, elle reste sur GitHub (page de la version 0.5.3). */
export const VIDEO_URL = "https://github.com/Typhiv/Typhiv/releases/download/v0.5.3/typhiv-demo-5min.mp4";
export const guideFor = (ui: UiLang): GuideLang => (ui === "fr" ? "fr" : "en");
