// Welcome word and language at launch.
import type { UiLang } from "../i18n";

const HELLO: Record<UiLang, string> = { fr: "Bonjour", en: "Hello", de: "Hallo" };

/** Welcome word displayed at launch, in the interface language. */
export const greeting = (lang: UiLang) => HELLO[lang] ?? HELLO.en;

/** Language really used: the saved preference if supported, otherwise the system's. */
export function launchLang(pref: unknown, detected: UiLang): UiLang {
  return pref === "fr" || pref === "en" || pref === "de" ? pref : detected;
}
