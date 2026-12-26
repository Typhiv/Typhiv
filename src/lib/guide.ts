// Languages of the complete guide (docs/guide): the three of the interface.
import type { UiLang } from "../i18n";

export type GuideLang = UiLang;
export const GUIDES: { lang: GuideLang; label: string; file: string }[] = [
  { lang: "fr", label: "Français", file: "guide-typhiv.pdf" },
  { lang: "en", label: "English", file: "typhiv-guide-en.pdf" },
  { lang: "de", label: "Deutsch", file: "typhiv-handbuch-de.pdf" },
];
/** Introduction video (10 min): too heavy to be in the program, it stays on GitHub. The address keeps the number of ITS version:
    nothing to redo for later versions; new video = new address here, then "npm run video" once the release is created. */
export const VIDEO_URL = "https://github.com/Typhiv/Typhiv/releases/download/v0.6.2/typhiv-demo-10min.mp4";
