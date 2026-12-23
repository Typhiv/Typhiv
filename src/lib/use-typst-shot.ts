// Aperçu en direct d'un petit morceau de Typst (fenêtres « Tableau » et « Formule ») : compilé par Typst, rien n'est écrit.
import { useEffect, useRef, useState } from "react";
import { api, errMsg } from "../api";

export interface TypstShot { /** Dernière image réussie : gardée pendant une erreur ou une nouvelle frappe. */ url: string | null; error: string | null }

/** Langue du texte ajouté par Typst (« Tableau 1 », « Table 1 », « Tabelle 1 »). */
export const inLang = (code: string, lang: string) => `#set text(lang: "${lang}")\n${code}`;

/** `code` vide : rien à montrer. Compile après `delay` ms sans frappe ; une réponse dépassée est ignorée. */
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
