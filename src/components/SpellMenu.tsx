// Small menu on an underlined word.
import { useEffect, useState } from "react";
import { editors } from "../lib/bridge";
import { suggest } from "../lib/spell";
import { addWord, ignoreGrammarRule } from "../spell-actions";
import { useStore } from "../store";

/** Closes the small menu (✕ button, Esc, click beside it). */
export const closeSpellMenu = () => useStore.setState({ spellMenu: null });

/** Must the click (or key) close the menu? Click outside the menu or Esc key. */
export function shouldCloseSpellMenu(e: { type: string; key?: string; target?: unknown }): boolean {
  if (e.type === "keydown") return e.key === "Escape";
  const t = e.target as { closest?: (s: string) => unknown } | null | undefined;
  return !t?.closest?.("[data-spellmenu]");
}

/**
 * Closes the menu on Esc or a click beside it, whichever it is (spelling or grammar: before, the grammar remark
 * never closed). Returns the function that removes the listener.
 */
export function watchSpellMenuClose(target: Pick<EventTarget, "addEventListener" | "removeEventListener">): () => void {
  const onEvent = (e: Event) => { if (shouldCloseSpellMenu(e as KeyboardEvent)) closeSpellMenu(); };
  target.addEventListener("mousedown", onEvent);
  target.addEventListener("keydown", onEvent);
  return () => { target.removeEventListener("mousedown", onEvent); target.removeEventListener("keydown", onEvent); };
}

/** ✕ button at the top right of the menu. */
function CloseButton() {
  return (
    <button title="Fermer (Échap)" aria-label="Fermer" className="ml-auto shrink-0 rounded px-1.5 leading-5 text-dim hover:bg-line hover:text-fg" onClick={closeSpellMenu}>✕</button>
  );
}

/** Small floating menu on an underlined word: suggestions, adding to the dictionary, grammar remark. */
export function SpellMenu() {
  const m = useStore((s) => s.spellMenu);
  const [list, setList] = useState<string[] | null>(null);
  // Closing with Esc or a click beside it: for spelling AND grammar.
  useEffect(() => (m ? watchSpellMenuClose(window) : undefined), [m]);
  // Spelling suggestions
  useEffect(() => {
    setList(null);
    if (!m || m.grammar) return;
    let live = true;
    void suggest(m.lang, m.word).then((l) => live && setList(l)).catch(() => live && setList([]));
    return () => { live = false; };
  }, [m?.root, m?.path, m?.from, m?.to, m?.word]);
  if (!m) return null;
  const done = closeSpellMenu;
  const item = "block w-full rounded px-2 py-1 text-left text-[12px] hover:bg-line";
  if (m.grammar) {
    const g = m.grammar;
    return (
      <div data-spellmenu className="fixed z-[70] w-72 rounded border border-line bg-raise p-1 shadow-xl" style={{ left: Math.min(m.x, window.innerWidth - 300), top: Math.min(m.y + 14, window.innerHeight - 260) }}>
        <div className="flex items-start gap-1">
          <div className="px-2 py-1 text-[12px]" data-no-i18n>{g.message}</div>
          <CloseButton />
        </div>
        {g.replacements.map((r) => (
          <button key={r} className={item + " font-medium text-acc"} data-no-i18n onClick={() => { editors[m.root]?.replaceRange(m.from, m.to, r, m.word); done(); }}>{r}</button>
        ))}
        <div className="my-1 border-t border-line" />
        <button className={item} onClick={() => { void ignoreGrammarRule(g.rule); done(); }}>Ne plus signaler ce type de remarque</button>
      </div>
    );
  }
  return (
    <div data-spellmenu className="fixed z-[70] w-56 rounded border border-line bg-raise p-1 shadow-xl" style={{ left: Math.min(m.x, window.innerWidth - 240), top: Math.min(m.y + 14, window.innerHeight - 260) }}>
      <div className="flex items-start gap-1">
        <div className="px-2 py-1 text-[11px] text-dim">« {m.word} » · langue : {m.lang.toUpperCase()}</div>
        <CloseButton />
      </div>
      {list === null && <div className="px-2 py-1 text-[12px] text-dim">Recherche…</div>}
      {list?.length === 0 && <div className="px-2 py-1 text-[12px] text-dim">Aucune suggestion</div>}
      {list?.map((s) => (
        <button key={s} className={item + " font-medium text-acc"} onClick={() => { editors[m.root]?.replaceRange(m.from, m.to, s, m.word); done(); }}>{s}</button>
      ))}
      <div className="my-1 border-t border-line" />
      <button className={item} onClick={() => { void addWord(m.root, m.lang, m.word, "app"); done(); }}>Ajouter au dictionnaire (tous mes projets)</button>
      <button className={item} onClick={() => { void addWord(m.root, m.lang, m.word, "project"); done(); }}>Ajouter au dictionnaire de ce projet</button>
    </div>
  );
}
