// All known snippets in one list, to detect shortcut conflicts.
import { useStore } from "../store";

/** All known snippets (application + all open projects) to detect shortcut conflicts. */
export function allSnippetsFlat() {
  const st = useStore.getState();
  return [...st.snippets, ...Object.values(st.projectSnippets).flat()].map((s) => ({ id: s.id, shortcut: s.shortcut, name: s.name }));
}
