// Next edits suggested by the AI (`nextEditAi` preference, off by default: it sends a passage without being asked).
import { api, type AiRequest } from "../api";
import { currentLang } from "../i18n";
import { aiConfig, pickedFiles, pickModel, scopeOf } from "../lib/ai";
import { isReadOnly } from "../lib/readonly";
import { useStore } from "../store";

/** Service down or quota reached: stay quiet for a while instead of asking again at every pause. */
const REST = 5 * 60_000;
/** Minimum gap between two requests: free plans count calls. */
const GAP = 4_000;
let restUntil = 0, lastAsk = 0, no = 0;
export const forgetNextEdit = () => { restUntil = 0; lastAsk = 0; };

/** May the AI see this file to continue an edit? Same rules as in its panel. */
export function nextEditAi(root: string, file: string): ((question: string, signal: AbortSignal) => Promise<string>) | null {
  const st = useStore.getState(), prefs = st.settings.prefs, p = st.projects[root];
  if (prefs["nextEdit"] === false || prefs["nextEditAi"] !== true || !p || isReadOnly(root) || Date.now() < restUntil) return null;
  const cfg = aiConfig(prefs, root), scope = scopeOf(prefs), kind = cfg.preset.kind;
  if (!cfg.enabled || kind === "web" || (cfg.preset.group !== "local" && !st.online) || scope === "none") return null;
  if (scope === "picked" && !pickedFiles(prefs, root, [file]).includes(file)) return null;
  return async (question, signal) => {
    if (Date.now() - lastAsk < GAP) return "";
    lastAsk = Date.now();
    const requestId = `suite-${Date.now()}-${++no}`;
    // Nothing from the project is attached: the question already contains the last edits and the passage around.
    const req: AiRequest = {
      provider: cfg.preset.id, kind, base: cfg.base || null, model: pickModel(cfg, "", { auto: false, files: 0, quick: true }), lang: currentLang(),
      scope: "none", rootPath: null, main: null, active: null, line: null, problems: null, unsaved: {}, quick: true, requestId,
      messages: [{ role: "user", content: question }],
    };
    const cut = () => void api.aiStop(requestId).catch(() => false);
    signal.addEventListener("abort", cut, { once: true });
    try { return await api.aiChat(req); } catch (e) {
      if (!signal.aborted) { restUntil = Date.now() + REST; void api.logEvent("ERREUR", `Suite des modifications (IA) : ${String((e as Error)?.message ?? e).split("\n")[0]}`); }
      return "";
    } finally { signal.removeEventListener("abort", cut); }
  };
}
