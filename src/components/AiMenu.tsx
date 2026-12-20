// Clic droit sur un passage sélectionné dans le code : « Demander à l'IA » (reformuler, raccourcir, corriger, traduire,
// expliquer). La question part avec le passage, le fichier et les lignes ; les modifications proposées passent ensuite,
// comme toujours, par « Accepter » / « Refuser ».
import { useEffect } from "react";
import { SELECTION_ACTIONS, selectionQuestion, type SelectionAction } from "../lib/ai";
import { openSuggest } from "./Suggestions";
import { useStore } from "../store";
import { t } from "../i18n";

export const closeAiMenu = () => useStore.setState({ aiMenu: null });

export function AiMenu() {
  const m = useStore((s) => s.aiMenu);
  useEffect(() => {
    if (!m) return;
    const onEvent = (e: Event) => {
      if (e.type === "keydown" ? (e as KeyboardEvent).key === "Escape" : !(e.target as HTMLElement | null)?.closest?.("[data-aimenu]")) closeAiMenu();
    };
    window.addEventListener("mousedown", onEvent);
    window.addEventListener("keydown", onEvent);
    return () => { window.removeEventListener("mousedown", onEvent); window.removeEventListener("keydown", onEvent); };
  }, [m]);
  if (!m) return null;
  const run = async (a: SelectionAction) => {
    closeAiMenu();
    const { askAi } = await import("../panels/AiPanel");
    askAi(m.root, selectionQuestion(a, m, t), { send: a !== "other" });
  };
  const item = "block w-full rounded px-2 py-1 text-left text-[12px] hover:bg-line";
  return (
    <div data-aimenu className="fixed z-[70] w-60 rounded border border-line bg-raise p-1 shadow-xl" style={{ left: Math.min(m.x, window.innerWidth - 250), top: Math.min(m.y + 6, window.innerHeight - 310) }}>
      <div className="px-2 py-1 text-[11px] text-dim">{t("✨ Demander à l'IA (lignes {a}–{b})", { a: m.line1, b: m.line2 })}</div>
      {SELECTION_ACTIONS.map(([a, label]) => <button key={a} className={item} onClick={() => void run(a)}>{label}</button>)}
      <div className="my-1 border-t border-line" />
      <button className={item} onClick={() => { closeAiMenu(); openSuggest(m.root); }}>✎ Proposer une correction…</button>
      <button className={item} onClick={() => { void navigator.clipboard.writeText(m.text); closeAiMenu(); }}>Copier</button>
    </div>
  );
}
