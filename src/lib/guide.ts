// Langues du guide complet (docs/guide) : les trois de l'interface.
import type { UiLang } from "../i18n";

export type GuideLang = UiLang;
export const GUIDES: { lang: GuideLang; label: string; file: string }[] = [
  { lang: "fr", label: "Français", file: "guide-typhiv.pdf" },
  { lang: "en", label: "English", file: "typhiv-guide-en.pdf" },
  { lang: "de", label: "Deutsch", file: "typhiv-handbuch-de.pdf" },
];
/** Vidéo de présentation (8 min) : trop lourde pour être dans le programme, elle reste sur GitHub. L’adresse garde le numéro de SA version :
    rien à refaire aux versions suivantes ; nouvelle vidéo = nouvelle adresse ici, puis « npm run video » une fois la version créée. */
export const VIDEO_URL = "https://github.com/Typhiv/Typhiv/releases/download/v0.6.1/typhiv-demo-8min.mp4";
