// Readable durations.
import { currentLang } from "../i18n";

/** Readable duration: "47 ms", "6,4 s", "1 min 05 s". */
export function duration(ms: number, lang: string = currentLang()): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 59_950) return `${(ms / 1000).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
