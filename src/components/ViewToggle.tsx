// "Covers / List" buttons of a section of the home page.
import { setPref } from "../actions";
import { useStore } from "../store";
import { cx, Icon } from "./ui";

const GRID = "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z";
const LIST = "M4 6h16M4 12h16M4 18h16";

export function ViewToggle({ prefKey }: { prefKey: string }) {
  const asList = useStore((s) => s.settings.prefs[prefKey] === "list");
  const view = (list: boolean, label: string, d: string) => (
    <button aria-label={label} title={label} aria-pressed={asList === list} onClick={() => void setPref(prefKey, list ? "list" : "covers")} className={cx("rounded p-1.5", asList === list ? "bg-raise text-fg" : "text-dim hover:text-fg")}><Icon d={d} size={16} /></button>
  );
  return <div className="flex items-center">{view(false, "Couvertures", GRID)}{view(true, "Liste", LIST)}</div>;
}
