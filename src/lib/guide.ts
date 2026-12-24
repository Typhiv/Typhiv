// Langues du guide complet (docs/guide) : les trois de l'interface.
import type { UiLang } from "../i18n";

export type GuideLang = UiLang;
export const GUIDES: { lang: GuideLang; label: string; file: string }[] = [
  { lang: "fr", label: "Français", file: "guide-typhiv.pdf" },
  { lang: "en", label: "English", file: "typhiv-guide-en.pdf" },
  { lang: "de", label: "Deutsch", file: "typhiv-handbuch-de.pdf" },
];
/** Vidéo de présentation (5 min) : trop lourde pour être dans le programme, elle reste sur GitHub (page de la version 0.5.3). */
export const VIDEO_URL = "https://github.com/Typhiv/Typhiv/releases/download/v0.6.0/typhiv-demo-8min.mp4";
