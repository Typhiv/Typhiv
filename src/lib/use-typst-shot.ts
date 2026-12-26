// Live preview of a small piece of Typst ("Table" and "Formula" windows): compiled by Typst, nothing is written.
import { useEffect, useRef, useState } from "react";
import { api, errMsg } from "../api";

export interface TypstShot { /** Last successful image: kept during an error or new typing. */ url: string | null; error: string | null }

/** Language of the text added by Typst ("Tableau 1", "Table 1", "Tabelle 1"). */
export const inLang = (code: string, lang: string) => `#set text(lang: "${lang}")\n${code}`;

/** `code` empty: nothing to show. Compiles after `delay` ms without typing; an outdated answer is ignored. */
export function useTypstShot(root: string, code: string, lang: string, delay = 200): TypstShot {
  const [s, setS] = useState<TypstShot>({ url: null, error: null });
  const last = useRef<string | null>(null);
  const show = (url: string | null, error: string | null) => {
    if (url !== last.current) { if (last.current) URL.revokeObjectURL(last.current); last.current = url; }
    setS({ url, error });
  };
  useEffect(() => {
    if (!code.trim()) return show(null, null);
    let live = true;
    const id = setTimeout(() => void api.annotationPreview(root, inLang(code, lang)).then(
      (r) => { if (live) show(URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })), null); },
      (e) => { if (live) show(last.current, errMsg(e)); },
    ), delay);
    return () => { live = false; clearTimeout(id); };
  }, [root, code, lang, delay]);
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); last.current = null; }, []);
  return s;
}
