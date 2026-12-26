// Remembers, for each folder, what was open (tabs, active file, display mode…)
// to find it again on reopening. The folders themselves always open all closed (requested by the user). Stored on the computer, never in the project (hence never shared).

export interface Session {
  tabs: string[];
  active: string | null;
  compileMode: "main" | "current";
  view: "both" | "code" | "preview";
}

const KEY = "typhive-sessions";
const MAX_PROJECTS = 30;

type Store = Record<string, Session & { t: number }>;

function readAll(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function loadSession(root: string): Session | null {
  const s = readAll()[root];
  if (!s || !Array.isArray(s.tabs)) return null;
  return {
    tabs: s.tabs.filter((t) => typeof t === "string"),
    active: typeof s.active === "string" ? s.active : null,
    compileMode: s.compileMode === "current" ? "current" : "main",
    view: s.view === "code" || s.view === "preview" ? s.view : "both",
  };
}

export function saveSession(root: string, s: Session) {
  try {
    const all = readAll();
    all[root] = { ...s, t: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > MAX_PROJECTS) {
      keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - MAX_PROJECTS).forEach((k) => delete all[k]);
    }
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: only the memory of the tabs is lost */
  }
}

/** Keeps only the tabs whose file still exists. */
export function restorable(s: Session, existing: Set<string>): Session {
  const tabs = s.tabs.filter((t) => existing.has(t));
  return {
    ...s,
    tabs,
    active: s.active && tabs.includes(s.active) ? s.active : tabs[tabs.length - 1] ?? null,
  };
}
